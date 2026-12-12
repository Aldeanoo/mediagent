import {
  uploadedStyleQa,
  Deliverable, DeliverableId, ImportVersionJobInput, ImportVersionJobResult, MAX_VERSION_UPLOAD_BYTES, Revision, UploadIssue,
  checkUploadedVideo, keptAsUploaded, newId, newVersionBlocker, settledContentStatus, uploadRefusal, uploadSizeBlocker, verifiedRender, versionStorageLimitIssue,
  type CompleteVersionUploadBody, type Job, type RequestVersionUploadBody, type SignedUrl, type UploadTicket, type UploadVersionResult,
} from "@mos/schemas";
import { objectKey, type ObjectStorage } from "@mos/storage";
import { z } from "zod";
import { probeVideo, uploadFormat, withObjectCopy } from "./asset-upload.ts";
import type { Actor } from "./auth.ts";
import { ApiFailure, conflict, invalid, missing } from "./errors.ts";
import { compareAndPut, getRow } from "./operations.ts";
import { enqueue } from "./queue.ts";
import { assertRenderObject, renderAttemptFile } from "./render-result.ts";
import type { Repo, Row, Transaction } from "./repo.ts";
import { assertAllowed, releaseRendering, staleVersion } from "./versions.ts";

/**
 * A finished video uploaded from the browser becomes the next version of a content. The rules come from @mos/schemas
 * (version-upload.ts), shared with the local core. The server only reads the upload (size, SHA-256, ffprobe) to refuse
 * it early; the worker of a linked device checks every frame, converts it when it must and makes its preview
 * (`import_version`), and the version is created here, with both files, when that job succeeds.
 *
 * The browser PUTs the video under a new deliverable id, so the published file of a version that needs no conversion
 * is the uploaded object itself.
 */

type Storage = Pick<ObjectStorage, "upload" | "objectSize" | "readObject" | "signedUrl" | "remove" | "versionUploadMaxBytes">;

/** Reading 500 MB to hash and probe it needs more than the default minute. */
const READ_TIMEOUT_MS = 10 * 60_000;

export const uploadRejected = (blockers: readonly UploadIssue[]) =>
  new ApiFailure(422, "upload_rejected", uploadRefusal(blockers), { blockers });

const storageMissing = () => new ApiFailure(503, "storage_unavailable", "Configura Supabase Storage para subir un vídeo.");
const importKey = (contentId: string, deliverableId: string) => "import_version:" + contentId + ":" + deliverableId;
const JobWarnings = z.array(UploadIssue).catch([]);

function requireUser(actor: Actor) {
  if (actor.kind !== "user") throw new ApiFailure(403, "user_required", "Subir una versión requiere una cuenta de usuario.");
}

/** The id and file name of an uploaded version under its business; anything else is not found. */
export function versionUploadKeyParts(businessId: string, key: string) {
  const [scope, kind, id, file, ...rest] = key.split("/");
  if (scope !== businessId || kind !== "deliverable" || !id || !file || rest.length || !DeliverableId.safeParse(id).success) throw missing();
  try {
    if (objectKey(businessId, kind, id, file) !== key) throw missing();
  } catch {
    throw missing();
  }
  return { id, file };
}

const answer = (job: Job): UploadVersionResult => ({ job: { jobId: job.id, status: job.status }, warnings: JobWarnings.parse(job.input.warnings) });

/** Ticket for the PUT of a video that will become the next version of this content. */
export async function requestVersionUpload(
  repo: Repo, storage: Storage | undefined, actor: Actor, contentId: string, body: RequestVersionUploadBody,
): Promise<UploadTicket> {
  requireUser(actor);
  if (uploadFormat(body).kind !== "video") throw new ApiFailure(415, "unsupported_media", "Sube un vídeo MP4 o MOV.");
  const tooLarge = uploadSizeBlocker(body.sizeBytes);
  if (tooLarge) throw uploadRejected([tooLarge]);
  const content = await repo.run(async (tx) => {
    const row = await getRow(tx, actor, "content", contentId);
    assertAllowed(newVersionBlocker(row.data));
    return row;
  });
  if (!storage) throw storageMissing();
  if (body.sizeBytes > storage.versionUploadMaxBytes) throw uploadRejected([versionStorageLimitIssue(storage.versionUploadMaxBytes)]);
  const id = newId("deliverable");
  const ticket = await storage.upload(content.businessId, "deliverable", id, body, { maxBytes: storage.versionUploadMaxBytes });
  // The key is only good for this content: `completeVersionUpload` requires this record.
  await repo.run(async (tx) => {
    if (!await tx.put("version_upload", id, content.businessId, { ...body, id, contentId, expiresAt: ticket.expiresAt }, null)) {
      throw conflict(null);
    }
  });
  return ticket;
}

/**
 * Checks the uploaded object and queues its processing. A blocker of the probe refuses it before anything changes
 * (422 `upload_rejected`); otherwise the content is `rendering` until the job ends. Asking again for the same object
 * returns the same job.
 */
export async function completeVersionUpload(
  repo: Repo, storage: Storage | undefined, actor: Actor, contentId: string, { objectKey: key }: CompleteVersionUploadBody,
): Promise<UploadVersionResult> {
  requireUser(actor);
  const lookup = async (tx: Transaction, lock = false) => {
    const content = await getRow(tx, actor, "content", contentId, lock);
    const { id, file } = versionUploadKeyParts(content.businessId, key);
    // Only a key issued by `requestVersionUpload` for this very content: not another content's, nor a published file's.
    const ticket = await tx.get("version_upload", id);
    if (!ticket || ticket.businessId !== content.businessId || ticket.data.contentId !== contentId || ticket.data.fileName !== file) {
      throw missing();
    }
    const job = (await tx.list("job", [content.businessId])).find(({ data }) => data.idempotencyKey === importKey(contentId, id))?.data;
    if (!job && await tx.get("deliverable", id)) throw missing();
    return { content, id, file, job, ticket: ticket.data, now: await tx.now() };
  };
  const { content, id, file, job, ticket, now } = await repo.run((tx) => lookup(tx));
  if (job) return answer(job);
  if (Date.parse(ticket.expiresAt) <= Date.parse(now)) {
    await assertFinishedInTime(storage, content.businessId, { id, file, sizeBytes: ticket.sizeBytes });
  }
  // A retry while the first confirmation still reads the object waits for it instead of reading it again.
  const confirmation = importKey(contentId, id);
  const running = confirming.get(confirmation);
  if (running) return running;
  const work = confirmUpload(repo, storage, contentId, key, { content, id, file, lookup })
    .finally(() => confirming.delete(confirmation));
  confirming.set(confirmation, work);
  return work;
}

/**
 * The expiry of a ticket bounds its PUT, not its confirmation: storage refuses a PUT after it, so an object of the
 * ticket's size was finished in time and may still be confirmed (the browser confirms a finished upload again after
 * an interruption). Anything else is refused with 410, and its object, if any, goes.
 */
async function assertFinishedInTime(storage: Storage | undefined, businessId: string, upload: { id: string; file: string; sizeBytes: number }) {
  if (!storage) throw storageMissing();
  const sizeBytes = await storage.objectSize(businessId, "deliverable", upload.id, upload.file);
  if (sizeBytes === upload.sizeBytes) return;
  if (sizeBytes !== null) await discardObject(storage, businessId, upload, "reserva caducada");
  throw new ApiFailure(410, "upload_expired", "La reserva de subida caducó antes de terminar. Vuelve a subir el vídeo.");
}

/** Confirmations being read in this process, by `importKey`. */
const confirming = new Map<string, Promise<UploadVersionResult>>();

type Lookup = (tx: Transaction, lock?: boolean) => Promise<{ content: Row<"content">; job?: Job }>;

async function confirmUpload(
  repo: Repo, storage: Storage | undefined, contentId: string, key: string,
  { content, id, file, lookup }: { content: Row<"content">; id: string; file: string; lookup: Lookup },
): Promise<UploadVersionResult> {
  assertAllowed(newVersionBlocker(content.data));
  if (!storage) throw storageMissing();
  const { businessId } = content;
  const sizeBytes = await storage.objectSize(businessId, "deliverable", id, file);
  if (sizeBytes === null) throw new ApiFailure(409, "upload_incomplete", "Completa la subida del vídeo antes de confirmarla.");
  // A refused video never becomes a version: its object (up to 500 MB) goes at once.
  const refuse = async (blockers: readonly UploadIssue[]) => {
    await discardObject(storage, businessId, { id, file }, "rechazado al confirmarlo");
    return uploadRejected(blockers);
  };
  const tooLarge = uploadSizeBlocker(sizeBytes);
  if (tooLarge) throw await refuse([tooLarge]);
  if (sizeBytes > storage.versionUploadMaxBytes) throw await refuse([versionStorageLimitIssue(storage.versionUploadMaxBytes)]);
  const { sha256, check } = await withObjectCopy(storage, { businessId, kind: "deliverable", id, file, sizeBytes },
    async (path, sha256) => ({ sha256, check: checkUploadedVideo(await probeVideo(path)) }), { timeoutMs: READ_TIMEOUT_MS });
  if (check.blockers.length) throw await refuse(check.blockers);

  return repo.run(async (tx) => {
    const current = await lookup(tx, true);
    if (current.job) return answer(current.job);
    assertAllowed(newVersionBlocker(current.content.data));
    const input: ImportVersionJobInput = { contentId, source: { location: "remote", objectKey: key }, fileName: file, sizeBytes, sha256,
      maxFinalBytes: storage.versionUploadMaxBytes,
    };
    const created = await enqueue(tx, {
      type: "import_version", businessId, compute: "local", idempotencyKey: importKey(contentId, id),
      // The warnings of the probe travel with the job so that a repeated confirmation shows them again.
      input: { ...input, warnings: check.warnings },
    });
    await compareAndPut(tx, "content", current.content, { ...current.content.data, status: "rendering", updatedAt: await tx.now() });
    return answer(created);
  });
}

/**
 * Deletes an uploaded video nothing will reference. Cleanup is best effort: a failure is logged with the object key
 * (an id, no user data) and the flow that called it goes on.
 */
async function discardObject(storage: Storage, businessId: string, upload: { id: string; file: string }, why: string) {
  try {
    await storage.remove(businessId, "deliverable", upload.id, upload.file);
  } catch (error) {
    console.warn("No se pudo borrar el vídeo subido " + objectKey(businessId, "deliverable", upload.id, upload.file) + " (" + why + ").",
      error instanceof Error ? error.name : "Error");
  }
}

/**
 * After an `import_version` job ends for good, the uploaded object is deleted when no version publishes it: the job
 * failed (no version), or the version publishes a converted or repackaged file. `stillPublished` tells whether a
 * deliverable already uses its id. Jobs that will run again, and uploads published as they are, keep it.
 */
export async function discardEndedUpload(storage: Storage | undefined, job: Job, stillPublished: (id: string) => Promise<boolean>) {
  if (!storage || job.type !== "import_version") return;
  const ended = job.status === "failed" ? !job.error?.retryable : job.status === "completed" && !keptAsUploaded(publishedFlags(job.result));
  if (!ended) return;
  let upload: { id: string; file: string };
  try {
    upload = importInput(job).upload;
  } catch {
    return;
  }
  // It runs after the job ended for good: a failure here must not turn that answer into an error.
  try {
    if (await stillPublished(upload.id)) return;
  } catch (error) {
    console.warn("No se pudo comprobar si se publica el vídeo subido " + objectKey(job.businessId, "deliverable", upload.id, upload.file)
      + "; se conserva.", error instanceof Error ? error.name : "Error");
    return;
  }
  await discardObject(storage, job.businessId, upload, job.status === "failed" ? "la tarea falló" : "se publicó una copia convertida");
}

const publishedFlags = (result: Job["result"]) => ({ converted: result?.converted === true, remuxed: result?.remuxed === true });

function importInput(job: Job) {
  const input = ImportVersionJobInput.safeParse(job.input);
  if (!input.success || input.data.source.location !== "remote") throw invalid("La tarea no identifica un vídeo subido válido.");
  return { ...input.data, source: input.data.source, upload: versionUploadKeyParts(job.businessId, input.data.source.objectKey) };
}

/** Signed URL of the uploaded video for the device that holds the lease of its `import_version` job. */
export async function versionSource(storage: Storage | undefined, job: Job): Promise<SignedUrl> {
  if (job.type !== "import_version") throw missing();
  const { upload } = importInput(job);
  if (!storage) throw storageMissing();
  const source = await storage.signedUrl(job.businessId, "deliverable", upload.id, upload.file);
  if (source.location !== "remote") throw missing();
  return source;
}

/** Result of a finished import as the worker reported it. */
export function importResult(result: unknown) {
  const parsed = ImportVersionJobResult.safeParse(result);
  if (!parsed.success) throw invalid("El ejecutor debe devolver los archivos comprobados del vídeo subido.");
  return parsed.data;
}

/**
 * The stored objects of a finished import are the files the worker checked. Run before the transaction that publishes
 * them: hashing up to 500 MB inside it would hold its locks.
 */
export async function assertImportObjects(storage: Storage | undefined, job: Job, result: ImportVersionJobResult) {
  const input = importInput(job);
  const { final, preview } = result;
  if (!preview.objectKey || !final.objectKey || preview.kind !== "preview" || final.kind !== "final"
    || preview.mime !== "video/mp4" || final.mime !== "video/mp4") {
    throw invalid("El vídeo subido debe publicarse con su vista previa y su archivo final en el almacenamiento.");
  }
  await assertRenderObject(storage, job.businessId, preview, renderAttemptFile(job, "preview.mp4"));
  if (!keptAsUploaded(result)) {
    if (final.id === input.upload.id) throw invalid("El archivo convertido o reempaquetado debe ser un entregable nuevo.");
    await assertRenderObject(storage, job.businessId, final, renderAttemptFile(job, "final.mp4"),
      { maxBytes: MAX_VERSION_UPLOAD_BYTES, timeoutMs: READ_TIMEOUT_MS });
    return;
  }
  // Kept as uploaded: the published file is the object the server already hashed.
  if (final.id !== input.upload.id || final.objectKey !== input.source.objectKey || final.sha256 !== input.sha256
    || final.sizeBytes !== input.sizeBytes) {
    throw invalid("El archivo final debe ser el vídeo subido tal cual.");
  }
  if (!storage) throw storageMissing();
  if (await storage.objectSize(job.businessId, "deliverable", input.upload.id, input.upload.file) !== input.sizeBytes) {
    throw invalid("El vídeo subido cambió desde que se confirmó.");
  }
}

type ImportOutcome =
  | { status: "completed"; result: NonNullable<Job["result"]> }
  | { status: "failed"; error: { code: string; message: string; retryable: boolean } };

const published = (revision: Revision) => ({
  revisionId: revision.id, number: revision.number, converted: revision.upload?.converted, remuxed: revision.upload?.remuxed,
  warnings: revision.upload?.warnings.map(({ code }) => code), finalId: revision.final?.id, previewId: revision.preview?.id,
});

/**
 * Creates the uploaded version with its final file and its preview, in the transaction that finishes its job, when
 * both passed their technical checks. Otherwise no version is created and the content is released.
 */
export async function publishUploadedVersion(tx: Transaction, actor: Actor, job: Job, result: ImportVersionJobResult): Promise<ImportOutcome> {
  const input = importInput(job);
  const content = await getRow(tx, actor, "content", input.contentId, true);
  if (content.businessId !== job.businessId) throw staleVersion();
  const revisions = (await tx.list("revision", [content.businessId])).filter(({ data }) => data.contentId === content.id);
  const done = revisions.find(({ data }) => data.upload?.jobId === job.id);
  if (done) return { status: "completed", result: published(done.data) };
  // The job held the content since it was queued: anything else means its result no longer applies.
  if (content.data.status !== "rendering") throw staleVersion();
  const now = await tx.now();
  const id = newId("revision");
  const file = (deliverable: ImportVersionJobResult["final"]) => Deliverable.parse({
    ...deliverable, qa: uploadedStyleQa(deliverable.qa, content.data), revisionId: id,
  });
  const revision = Revision.parse({
    id, contentId: content.id, number: Math.max(0, ...revisions.map(({ data }) => data.number)) + 1, createdAt: now,
    origin: "upload",
    upload: {
      fileName: input.fileName, sizeBytes: input.sizeBytes, sha256: input.sha256, converted: result.converted,
      remuxed: result.remuxed, sourceCodec: result.sourceCodec, warnings: result.warnings, jobId: job.id,
    },
    final: file(result.final), preview: file(result.preview),
    posterPath: result.posterPath, storyboardPaths: result.storyboardPaths ?? [],
  });
  if (!verifiedRender(revision, "final") || !verifiedRender(revision, "preview")) {
    await releaseRendering(tx, content, job.id);
    return { status: "failed", error: { code: "qa_failed", message: "El vídeo subido no superó los controles técnicos.", retryable: false } };
  }
  for (const deliverable of [revision.final!, revision.preview!]) {
    if (await tx.get("deliverable", deliverable.id) || !await tx.put("deliverable", deliverable.id, job.businessId, deliverable, null)) {
      throw invalid("El entregable del vídeo subido ya existe.");
    }
  }
  if (!await tx.put("revision", revision.id, job.businessId, revision, null)) throw staleVersion();
  await compareAndPut(tx, "content", content, {
    ...content.data, currentRevisionId: revision.id, status: settledContentStatus(revision), updatedAt: now,
  });
  return { status: "completed", result: published(revision) };
}
