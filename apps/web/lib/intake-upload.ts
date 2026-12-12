import { MAX_PATH_IMPORT_FILES, MAX_UPLOAD_BYTES } from "@mos/schemas";
import { api, ApiClientError, type UploadTicketResult } from "./api.ts";
import { isExpired } from "./signed-media.ts";

export const MEDIA_ACCEPT = ".mov,.mp4,.m4v,.webm,.heic,.heif,.avif,.jpg,.jpeg,.png,.webp,.wav,.m4a,.mp3";
const mediaExtensions = MEDIA_ACCEPT.split(",");
const CHUNK = 6 * 1024 * 1024;
export const intakeError = (error: unknown) => error instanceof Error ? error.message : "La operación no se pudo completar.";

export function fileIssue(file: File) {
  if (!file.size) return "El archivo está vacío.";
  if (file.size > MAX_UPLOAD_BYTES) return "Supera los 50 MB. Usa una carpeta del equipo vinculado.";
  if (!mediaExtensions.includes(file.name.slice(file.name.lastIndexOf(".")).toLowerCase())) return "Formato multimedia no compatible.";
}

export async function droppedMedia(data: DataTransfer): Promise<File[]> {
  const entries = Array.from(data.items ?? []).map((item) => item.webkitGetAsEntry?.()).filter((item) => item !== null && item !== undefined);
  if (!entries.length) return Array.from(data.files);
  const files: File[] = [];
  async function walk(entry: FileSystemEntry) {
    if (files.length > MAX_PATH_IMPORT_FILES) return;
    if (entry.isFile) {
      files.push(await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)));
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const page = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (!page.length) break;
        for (const child of page) {
          await walk(child);
          if (files.length > MAX_PATH_IMPORT_FILES) return;
        }
      }
    }
  }
  for (const entry of entries) {
    await walk(entry);
    if (files.length > MAX_PATH_IMPORT_FILES) break;
  }
  return files;
}

export interface UploadSession {
  ticket?: UploadTicketResult;
  offsetUrl?: string;
  uploaded?: boolean;
}

function checkpointKey(businessId: string, file: File) {
  return "mos-intake-v1:" + JSON.stringify([businessId, file.webkitRelativePath || file.name, file.size, file.lastModified]);
}

export function loadUploadSession(businessId: string, file: File): UploadSession {
  try {
    const raw = sessionStorage.getItem(checkpointKey(businessId, file));
    if (raw) {
      const session = JSON.parse(raw) as UploadSession;
      if (session.ticket && !isExpired(session.ticket.expiresAt)) return session;
    }
  } catch { /* The in-memory queue is still usable in private browsing. */ }
  return {};
}

function checkpoint(businessId: string, file: File, session?: UploadSession) {
  try {
    const key = checkpointKey(businessId, file);
    if (session) sessionStorage.setItem(key, JSON.stringify(session));
    else sessionStorage.removeItem(key);
  } catch { /* Storage is optional for uploads in the current page. */ }
}

async function putFile(file: File, url: string, mime: string, progress: (value: number) => void, signal: AbortSignal) {
  await new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", mime);
    request.timeout = 120_000;
    request.upload.onprogress = (event) => progress(event.loaded / file.size);
    request.onload = () => request.status >= 200 && request.status < 300
      ? resolve() : reject(new Error(`El almacenamiento rechazó la subida (${request.status}).`));
    request.onerror = request.ontimeout = () => reject(new Error("Se interrumpió la conexión con el almacenamiento."));
    request.onabort = () => reject(signal.reason);
    request.onloadend = () => signal.removeEventListener("abort", abort);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) { reject(signal.reason); return; }
    request.send(file);
  });
}

async function resumeFile(file: File, ticket: UploadTicketResult, mime: string, session: UploadSession,
  progress: (value: number) => void, signal: AbortSignal, save: () => void) {
  const { Upload } = await import("tus-js-client");
  const signed = new URL(ticket.uploadUrl);
  const match = /^(.*?)\/object\/upload\/sign\/([^/]+)\//.exec(signed.pathname);
  const signature = signed.searchParams.get("token");
  if (!match || !signature) throw new Error("El almacenamiento no devolvió un permiso de subida reanudable.");
  const endpoint = new URL(match[1] + "/upload/resumable/sign", signed.origin);
  if (/^[a-z0-9]+\.supabase\.co$/.test(endpoint.hostname)) endpoint.hostname = endpoint.hostname.replace(".supabase.co", ".storage.supabase.co");
  await new Promise<void>((resolve, reject) => {
    const finish = (error?: unknown) => {
      session.offsetUrl = upload.url ?? undefined;
      save();
      signal.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve();
    };
    const upload = new Upload(file, {
      endpoint: endpoint.href, uploadUrl: session.offsetUrl, chunkSize: CHUNK, retryDelays: [0, 1000, 3000],
      headers: { "x-signature": signature, "x-upsert": "false" },
      metadata: { bucketName: decodeURIComponent(match[2]!), objectName: ticket.objectKey, contentType: mime },
      storeFingerprintForResuming: false,
      onProgress: (sent, total) => {
        if (upload.url && upload.url !== session.offsetUrl) {
          session.offsetUrl = upload.url;
          save();
        }
        progress(sent / total);
      },
      onSuccess: () => finish(),
      onError: () => finish(new Error("Se interrumpió la subida. Pulsa Reanudar para continuar.")),
    });
    const abort = () => { void upload.abort().finally(() => finish(signal.reason)); };
    if (signal.aborted) { finish(signal.reason); return; }
    signal.addEventListener("abort", abort, { once: true });
    upload.start();
  });
}

/**
 * Sends the file to `ticket` unless it already arrived: one PUT up to 6 MB, a resumable TUS upload
 * above. `save` keeps the session so that a later attempt resumes.
 */
export async function transferFile(file: File, ticket: UploadTicketResult, mime: string, session: UploadSession,
  progress: (value: number) => void, signal: AbortSignal, save: () => void) {
  if (!session.uploaded) {
    if (file.size > CHUNK) await resumeFile(file, ticket, mime, session, progress, signal, save);
    else await putFile(file, ticket.uploadUrl, mime, progress, signal);
    session.uploaded = true;
    save();
  }
  progress(1);
}

/** The demo stores no file: it only shows the progress of an upload. */
export async function demoTransfer(progress: (value: number) => void, signal: AbortSignal) {
  for (const value of [.25, .65, .95]) {
    await new Promise((resolve) => setTimeout(resolve, 85));
    signal.throwIfAborted();
    progress(value);
  }
}

export async function uploadIntakeFile(businessId: string, file: File, session: UploadSession,
  progress: (value: number) => void, signal: AbortSignal) {
  if (api.isMock) {
    await demoTransfer(progress, signal);
    return api.demoIntakeUpload(businessId, file);
  }
  const mime = file.type || "application/octet-stream";
  if (!session.ticket || (!session.uploaded && isExpired(session.ticket.expiresAt))) {
    session.ticket = await api.requestUpload(businessId, { fileName: file.name, sizeBytes: file.size, mime });
    session.offsetUrl = undefined;
  }
  await transferFile(file, session.ticket, mime, session, progress, signal, () => checkpoint(businessId, file, session));
  try {
    const asset = await api.completeAssetUpload(businessId, session.ticket.objectKey);
    checkpoint(businessId, file);
    return asset;
  } catch (error) {
    if (error instanceof ApiClientError && [410, 415, 422].includes(error.status)) {
      Object.assign(session, { ticket: undefined, offsetUrl: undefined, uploaded: false });
      checkpoint(businessId, file);
    }
    throw error;
  }
}
