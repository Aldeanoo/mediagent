import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { INTAKE_DERIVATIVES, MAX_UPLOAD_BYTES, type Deliverable, type IntakeDerivative, type Job, type SignedUrl } from "@mos/schemas";
import type { createApiClient } from "@mos/sync";

type Client = ReturnType<typeof createApiClient>;

async function scopedPath(directory: string, file: string) {
  const path = await realpath(resolve(directory, file));
  const suffix = relative(await realpath(directory), path);
  if (!suffix || isAbsolute(suffix) || suffix === ".." || suffix.startsWith(".." + sep)) {
    throw new Error("El archivo queda fuera del espacio de trabajo.");
  }
  return path;
}

/** A small file (poster, ZIP, derivative) read whole into memory, bounded by `maxBytes`. */
async function localBytes(directory: string, file: string, maxBytes = MAX_UPLOAD_BYTES) {
  const path = await scopedPath(directory, file);
  const handle = await open(path, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile() || !info.size || info.size > maxBytes) return;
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

/** Reads `sizeBytes` of a file as a stream, hashing it; fails if the file ends early. */
async function* hashedChunks(path: string, sizeBytes: number, hash: ReturnType<typeof createHash>) {
  let read = 0;
  for await (const chunk of createReadStream(path, { start: 0, end: sizeBytes - 1, highWaterMark: 1024 ** 2 }) as AsyncIterable<Buffer>) {
    read += chunk.length;
    hash.update(chunk);
    yield new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  if (read !== sizeBytes) throw new Error("El archivo cambió durante la lectura.");
}

/** SHA-256 of a stream, read without holding it in memory. `onChunk` runs on each chunk read. */
async function streamSha256(chunks: AsyncIterable<Uint8Array>, onChunk?: () => void) {
  const hash = createHash("sha256");
  for await (const chunk of chunks) {
    hash.update(chunk);
    onChunk?.();
  }
  return hash.digest("hex");
}

/** A transfer that moves no byte for this long is given up; a slow one that keeps moving never is. */
const UPLOAD_STALL_MS = 120_000;

/** Aborts its signal when `touch` has not been called for `ms`. `stop` ends the watch. */
function stallWatch(ms: number) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(new DOMException("La subida no avanzó en " + Math.ceil(ms / 1000) + " s.", "TimeoutError")), ms);
  };
  touch();
  return { signal: controller.signal, touch, stop: () => clearTimeout(timer) };
}

/** What `send` PUTs: its size and digest are known before the upload starts. `onProgress` runs as its bytes leave. */
interface Payload {
  sizeBytes: number;
  sha256: string;
  put(uploadUrl: string, mime: string, signal: AbortSignal, onProgress?: () => void): Promise<Response>;
}

const bytesPayload = (bytes: Buffer): Payload => ({
  sizeBytes: bytes.length, sha256: sha256(bytes), put: (url, mime, signal) => putSigned(url, bytes, mime, signal),
});

/**
 * A large local file streamed from disk: it is hashed once before (to refuse a file that does not match its
 * metadata before asking for a ticket) and again while it is sent, so bytes changed in between fail the upload.
 * Each `put` opens the file again, so a retry sends it whole.
 */
async function filePayload(directory: string, file: string, maxBytes: number): Promise<Payload | undefined> {
  const path = await scopedPath(directory, file);
  const handle = await open(path, "r");
  const info = await handle.stat().finally(() => handle.close());
  if (!info.isFile() || !info.size || info.size > maxBytes) return;
  const sizeBytes = info.size;
  const digest = createHash("sha256");
  for await (const _ of hashedChunks(path, sizeBytes, digest)) { /* hashing only */ }
  const expected = digest.digest("hex");
  return {
    sizeBytes, sha256: expected,
    async put(uploadUrl, mime, signal, onProgress) {
      const hash = createHash("sha256");
      const chunks = hashedChunks(path, sizeBytes, hash);
      // Read only when the request asks for more, so a chunk read is a chunk the connection took.
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const next = await chunks.next();
          if (next.done) return controller.close();
          onProgress?.();
          controller.enqueue(next.value);
        },
        async cancel() {
          await chunks.return(undefined);
        },
      }, { highWaterMark: 0 });
      const response = await fetch(uploadUrl, {
        method: "PUT", headers: { "Content-Type": mime, "Content-Length": String(sizeBytes), "x-upsert": "false" },
        body, duplex: "half", signal, redirect: "error",
      } as RequestInit);
      await response.body?.cancel();
      if (response.ok && hash.digest("hex") !== expected) throw new Error("El archivo cambió durante la subida.");
      return response;
    },
  };
}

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

/**
 * Uploads a rendered video (and the poster of a preview). Files above `maxBytes` stay local; only the converted file
 * of an uploaded version may reach 500 MB.
 */
export async function uploadRender<D extends Omit<Deliverable, "revisionId">>(client: Client, input: {
  businessId: string; workspaceDir: string; deliverable: D; posterPath?: string;
  job?: { id: string; attempts: number }; signal?: AbortSignal; maxBytes?: number;
  /** time without progress after which a transfer is given up */
  stallMs?: number;
}): Promise<D> {
  const { businessId, workspaceDir, deliverable, posterPath, job, signal, maxBytes = MAX_UPLOAD_BYTES, stallMs = UPLOAD_STALL_MS } = input;
  if (deliverable.objectKey || !deliverable.path || deliverable.sizeBytes > maxBytes) return deliverable;

  // Streamed from disk: a converted upload may reach 500 MB.
  const video = await filePayload(workspaceDir, deliverable.path, maxBytes);
  if (!video || video.sizeBytes !== deliverable.sizeBytes || video.sha256 !== deliverable.sha256) {
    throw new Error("El vídeo local no coincide con los metadatos del render.");
  }

  const send = async (fileName: string, payload: Payload, mime: string, existing?: () => Promise<SignedUrl>) => {
    const { objectKey, uploadUrl } = await client("requestUpload", {
      params: { businessId }, query: { kind: "deliverable", id: deliverable.id, jobId: job?.id },
      headers: job && { "X-Job-Attempt": String(job.attempts) },
      body: { fileName, sizeBytes: payload.sizeBytes, mime }, signal,
    });
    // Bounded by progress, not by size: a slow link that keeps sending a 500 MB file is never cut off.
    const stall = stallWatch(stallMs);
    const uploadSignal = signal ? AbortSignal.any([signal, stall.signal]) : stall.signal;
    try {
      const response = await payload.put(uploadUrl, mime, uploadSignal, stall.touch);
      if (!response.ok) {
        // A prior sync may have uploaded bytes before it could commit metadata.
        const signed = await existing?.();
        if (signed?.location !== "remote") throw new Error("Error de subida al almacenamiento (" + response.status + ").");
        stall.touch();
        const stored = await fetch(signed.url, { signal: uploadSignal, redirect: "error" });
        if (!stored.ok || !stored.body || await streamSha256(stored.body, stall.touch) !== payload.sha256) {
          await stored.body?.cancel();
          throw new Error("El objeto remoto no coincide con el archivo local.");
        }
      }
      return objectKey;
    } finally {
      stall.stop();
    }
  };

  if (posterPath && deliverable.kind === "preview") {
    const poster = await localBytes(workspaceDir, posterPath);
    if (poster) {
      await send("poster.jpg", bytesPayload(poster), "image/jpeg", job ? undefined : () => client("deliverableUrl", {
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
