import { createHash } from "node:crypto";
import { open, realpath } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { INTAKE_DERIVATIVES, MAX_UPLOAD_BYTES, type Deliverable, type IntakeDerivative, type Job, type SignedUrl } from "@mos/schemas";
import type { createApiClient } from "@mos/sync";

type Client = ReturnType<typeof createApiClient>;

async function localBytes(directory: string, file: string) {
  const path = await realpath(resolve(directory, file));
  const suffix = relative(await realpath(directory), path);
  if (!suffix || isAbsolute(suffix) || suffix === ".." || suffix.startsWith(".." + sep)) {
    throw new Error("El archivo queda fuera del espacio de trabajo.");
  }
  const handle = await open(path, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile() || !info.size || info.size > MAX_UPLOAD_BYTES) return;
    // Bound the read even if another process replaces or grows the local file.
    const bytes = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, { offset, length: bytes.length - offset });
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== info.size) throw new Error("El archivo cambió durante la lectura.");
    return bytes.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function putSigned(uploadUrl: string, bytes: Buffer, mime: string, signal: AbortSignal) {
  const response = await fetch(uploadUrl, {
    method: "PUT", headers: { "Content-Type": mime, "x-upsert": "false" },
    body: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) as Uint8Array<ArrayBuffer>,
    signal, redirect: "error",
  });
  await response.body?.cancel();
  return response;
}

export async function uploadWebsite(client: Client, job: Job, workspaceDir: string, archive: string, sizeBytes: number, signal: AbortSignal) {
  const bytes = await localBytes(workspaceDir, archive);
  if (!bytes || bytes.length !== sizeBytes) throw new Error("El ZIP local no coincide con los metadatos de la compilación.");
  const mime = "application/zip";
  const { uploadUrl } = await client("requestUpload", {
    params: { businessId: job.businessId }, query: { kind: "website", id: job.id },
    headers: { "X-Job-Attempt": String(job.attempts) },
    body: { fileName: basename(archive), sizeBytes, mime }, signal,
  });
  const response = await putSigned(uploadUrl, bytes, mime, AbortSignal.any([signal, AbortSignal.timeout(180_000)]));
  if (!response.ok) throw new Error("Error de subida del ZIP (" + response.status + ").");
}

export async function uploadIntakeDerivative(client: Client, job: Job, workspaceDir: string, assetId: string,
  fileName: IntakeDerivative, path: string, signal: AbortSignal) {
  const bytes = await localBytes(workspaceDir, path);
  if (!bytes) return;
  const mime = INTAKE_DERIVATIVES[fileName];
  const { uploadUrl } = await client("requestUpload", {
    params: { businessId: job.businessId }, query: { kind: "intake-media", id: assetId, jobId: job.id },
    headers: { "X-Job-Attempt": String(job.attempts) },
    body: { fileName, sizeBytes: bytes.length, mime }, signal,
  });
  const response = await putSigned(uploadUrl, bytes, mime, AbortSignal.any([signal, AbortSignal.timeout(180_000)]));
  if (!response.ok && response.status !== 409) throw new Error("No se pudo sincronizar el derivado.");
  return bytes.length;
}

export async function uploadRender(client: Client, input: {
  businessId: string; workspaceDir: string; deliverable: Deliverable; posterPath?: string;
  job?: { id: string; attempts: number }; signal?: AbortSignal;
}): Promise<Deliverable> {
  const { businessId, workspaceDir, deliverable, posterPath, job, signal } = input;
  if (deliverable.objectKey || !deliverable.path || deliverable.sizeBytes > MAX_UPLOAD_BYTES) return deliverable;

  const video = await localBytes(workspaceDir, deliverable.path);
  if (!video || video.length !== deliverable.sizeBytes || sha256(video) !== deliverable.sha256) {
    throw new Error("El vídeo local no coincide con los metadatos del render.");
  }

  const send = async (fileName: string, bytes: Buffer, mime: string, existing?: () => Promise<SignedUrl>) => {
    const { objectKey, uploadUrl } = await client("requestUpload", {
      params: { businessId }, query: { kind: "deliverable", id: deliverable.id, jobId: job?.id },
      headers: job && { "X-Job-Attempt": String(job.attempts) },
      body: { fileName, sizeBytes: bytes.length, mime }, signal,
    });
    const timeout = AbortSignal.timeout(180_000);
    const uploadSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await putSigned(uploadUrl, bytes, mime, uploadSignal);
    if (!response.ok) {
      // A prior sync may have uploaded bytes before it could commit metadata.
      const signed = await existing?.();
      if (signed?.location !== "remote") throw new Error("Error de subida al almacenamiento (" + response.status + ").");
      const stored = await fetch(signed.url, { signal: uploadSignal, redirect: "error" });
      if (!stored.ok || sha256(new Uint8Array(await stored.arrayBuffer())) !== sha256(bytes)) {
        throw new Error("El objeto remoto no coincide con el archivo local.");
      }
    }
    return objectKey;
  };

  if (posterPath && deliverable.kind === "preview") {
    const poster = await localBytes(workspaceDir, posterPath);
    if (poster) {
      await send("poster.jpg", poster, "image/jpeg", job ? undefined : () => client("deliverableUrl", {
        params: { deliverableId: deliverable.id }, query: { staged: "poster" }, signal,
      }));
    }
  }
  const objectKey = await send(deliverable.kind + ".mp4", video, "video/mp4", job ? undefined
    : () => client("deliverableUrl", {
      params: { deliverableId: deliverable.id }, query: { staged: "video" }, signal,
    }));
  return { ...deliverable, objectKey, location: "synced" };
}
