import { createHash } from "node:crypto";
import { extname } from "node:path";
import { z } from "zod";
import {
  AnalyzeReferenceInput, BusinessStyle, MAX_UPLOAD_BYTES, ReferenceAnalysisResult, StyleReference, StyleReferenceMedia,
  deriveStyleProfile, newId, publicReferenceLink, referenceRenderStyle, type API_ROUTES, type Job,
  type RenderStyle, type StyleSelection,
} from "@mos/schemas";
import type { ObjectStorage } from "@mos/storage";
import type { Actor } from "./auth.ts";
import { ApiFailure, conflict, invalid, missing } from "./errors.ts";
import { compareAndPut, getRow, requireScope } from "./operations.ts";
import { enqueue, transition } from "./queue.ts";
import type { Row, Transaction } from "./repo.ts";

type Routes = typeof API_ROUTES;
type Body<K extends keyof Routes> = Routes[K] extends { body: infer S extends z.ZodType } ? z.output<S> : never;
type Storage = Pick<ObjectStorage, "upload" | "signedUrl" | "objectSize" | "readObject" | "remove">;
const kind = "style-reference";
const handle = (job: Job) => ({ jobId: job.id, status: job.status });
const noStorage = () => new ApiFailure(503, "storage_unavailable", "Configura el almacenamiento para subir vídeos de referencia.");
const notReady = () => new ApiFailure(409, "reference_not_ready", "La referencia aún no está lista.");
const extensions: Record<string, string> = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".m4v": "video/x-m4v" };

async function scopedReference(tx: Transaction, actor: Actor, businessId: string, id: string, lock = false) {
  await requireScope(tx, actor, businessId);
  const row = await tx.get("style_reference", id, lock);
  if (!row || row.businessId !== businessId || row.data.deletedAt) throw missing();
  return row;
}

function fromRow(row: Row<"style_reference">) {
  if (!row.data.reference) throw missing();
  return StyleReference.parse({ ...row.data.reference, version: row.version, updatedAt: row.updatedAt });
}

async function view(tx: Transaction, row: Row<"style_reference">) {
  const reference = fromRow(row);
  if (reference.status !== "pending" || !row.data.jobId) return reference;
  const job = (await tx.get("job", row.data.jobId))?.data;
  if (job?.status === "failed") return { ...reference, status: "failed" as const, error: job.error?.message };
  if (job?.status === "processing") {
    return { ...reference, status: job.progress >= .2 ? "analysing" as const : "downloading" as const };
  }
  return reference;
}

export async function listReferences(tx: Transaction, actor: Actor, businessId: string) {
  await requireScope(tx, actor, businessId);
  const rows = await tx.list("style_reference", [businessId]);
  return Promise.all(rows.filter(({ data }) => data.reference && !data.deletedAt).reverse().map((row) => view(tx, row)));
}

export async function getReference(tx: Transaction, actor: Actor, businessId: string, id: string) {
  return view(tx, await scopedReference(tx, actor, businessId, id));
}

const localMedia = { location: "local" as const };
const keyframeFileName = /^frame-\d{3}\.jpg$/;

export async function resolveReferenceMedia(
  storage: Storage | undefined,
  businessId: string,
  reference: StyleReference,
): Promise<StyleReferenceMedia> {
  if (!storage) {
    return StyleReferenceMedia.parse({
      video: localMedia,
      ...(reference.contactSheetPath ? { contactSheet: localMedia } : {}),
      keyframes: reference.keyframes.map(({ path }) => ({ path, media: localMedia })),
    });
  }
  const [video, contactSheet, keyframes] = await Promise.all([
    reference.source.kind === "upload"
      ? storage.signedUrl(businessId, kind, reference.id, reference.source.fileName)
      : Promise.resolve(localMedia),
    reference.contactSheetPath
      ? storage.signedUrl(businessId, kind, reference.id, "contact.jpg")
      : Promise.resolve(undefined),
    Promise.all(reference.keyframes.map(async ({ path }) => {
      const file = path.split("/").at(-1) ?? "";
      const media = keyframeFileName.test(file)
        ? await storage.signedUrl(businessId, kind, reference.id, file)
        : localMedia;
      return { path, media };
    })),
  ]);
  return StyleReferenceMedia.parse({
    video,
    ...(contactSheet ? { contactSheet } : {}),
    keyframes,
  });
}

async function queueAnalysis(tx: Transaction, reference: StyleReference) {
  return enqueue(tx, { businessId: reference.businessId, type: "analyze_reference", compute: "local",
    input: AnalyzeReferenceInput.parse({ referenceId: reference.id, source: reference.source, userBrief: reference.userBrief }),
    idempotencyKey: "style-reference:" + reference.id });
}

export async function addLinkReference(tx: Transaction, actor: Actor, businessId: string, body: Body<"createStyleReferenceLink">) {
  await getRow(tx, actor, "business", businessId);
  const link = publicReferenceLink(body.url);
  if (!link) throw invalid("Introduce un enlace HTTPS a un vídeo público de YouTube, TikTok, Instagram, Facebook o Vimeo.");
  const now = await tx.now();
  const id = newId("styleReference");
  const reference = StyleReference.parse({ id, businessId, source: { kind: "link", ...link }, userBrief: body.userBrief,
    status: "pending", createdAt: now, updatedAt: now });
  const job = await queueAnalysis(tx, reference);
  const row = await tx.put("style_reference", id, businessId, { id, reference, jobId: job.id, deviceIds: [] }, null);
  if (!row) throw conflict(null);
  return { reference: fromRow(row), job: handle(job) };
}

export async function reserveUpload(tx: Transaction, actor: Actor, storage: Storage | undefined, businessId: string, body: Body<"requestStyleReferenceUpload">) {
  await getRow(tx, actor, "business", businessId);
  if (body.sizeBytes > MAX_UPLOAD_BYTES) {
    throw new ApiFailure(413, "reference_local_only", "El vídeo supera el límite de 50 MB. Analízalo en el equipo con add_style_reference.");
  }
  if (extensions[extname(body.fileName).toLowerCase()] !== body.mime) {
    throw new ApiFailure(415, "unsupported_media", "Usa un vídeo MP4, MOV, WebM o M4V que coincida con el formato indicado.");
  }
  if (!storage) throw noStorage();
  const uploadId = newId("styleReference");
  const ticket = await storage.upload(businessId, kind, uploadId, body);
  if (!await tx.put("style_reference", uploadId, businessId, { id: uploadId, deviceIds: [],
    upload: { ...body, expiresAt: ticket.expiresAt } }, null)) throw conflict(null);
  return { uploadId, ...ticket };
}

async function verifyUpload(storage: Storage, businessId: string, uploadId: string, fileName: string, bytes: number, sha256: string) {
  const remote = await storage.objectSize(businessId, kind, uploadId, fileName);
  if (remote === null) throw new ApiFailure(409, "upload_incomplete", "Completa la subida antes de confirmarla.");
  const mismatch = () => new ApiFailure(422, "reference_changed", "El vídeo subido no coincide con su tamaño o SHA-256.");
  if (remote !== bytes) throw mismatch();
  const input = (await storage.readObject(businessId, kind, uploadId, fileName)).getReader();
  const hash = createHash("sha256");
  let size = 0;
  let header = Buffer.alloc(0);
  try {
    for (;;) {
      const { value, done } = await input.read();
      if (done) break;
      size += value.byteLength;
      if (size > bytes) { await input.cancel(); throw mismatch(); }
      hash.update(value);
      if (header.length < 16) header = Buffer.concat([header, Buffer.from(value.subarray(0, 16 - header.length))]);
    }
  } finally {
    input.releaseLock();
  }
  if (size !== bytes || hash.digest("hex") !== sha256) throw mismatch();
  const brand = header.toString("ascii", 8, 12);
  const extension = extname(fileName).toLowerCase();
  const atom = header.toString("ascii", 4, 8);
  const isoVideo = header.length >= 12 && atom === "ftyp" && !/^(?:avif|avis|heic|heix|mif1|msf1)$/.test(brand);
  const legacyMov = extension === ".mov" && header.length >= 8 && /^(?:wide|free|mdat|moov)$/.test(atom);
  const valid = extension === ".webm" ? header.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) : isoVideo || legacyMov;
  if (!valid) throw new ApiFailure(422, "invalid_reference", "El archivo subido no parece un vídeo en el formato indicado.");
}

export async function completeUpload(tx: Transaction, actor: Actor, storage: Storage | undefined, businessId: string, body: Body<"completeStyleReferenceUpload">) {
  const row = await scopedReference(tx, actor, businessId, body.uploadId, true);
  const upload = row.data.upload;
  if (!upload) throw missing();
  if (row.data.reference?.source.kind === "upload") {
    if (row.data.reference.source.sha256 !== body.sha256) throw conflict(fromRow(row));
    const job = row.data.jobId && await tx.get("job", row.data.jobId);
    if (!job) throw missing();
    return { reference: await view(tx, row), job: handle(job.data) };
  }
  if (!storage) throw noStorage();
  const now = await tx.now();
  if (Date.parse(upload.expiresAt) <= Date.parse(now)) throw new ApiFailure(409, "upload_expired", "La reserva de subida caducó.");
  await verifyUpload(storage, businessId, row.id, upload.fileName, upload.sizeBytes, body.sha256);
  const reference = StyleReference.parse({ id: row.id, businessId, source: { kind: "upload", fileName: upload.fileName,
    sizeBytes: upload.sizeBytes, sha256: body.sha256 }, userBrief: upload.userBrief, status: "pending", createdAt: now, updatedAt: now });
  const job = await queueAnalysis(tx, reference);
  const saved = await tx.put("style_reference", row.id, businessId, { ...row.data, reference, jobId: job.id }, row.version);
  if (!saved) throw conflict(null);
  return { reference: fromRow(saved), job: handle(job) };
}

async function referenceForJob(tx: Transaction, actor: Actor, job: Job, lock = false) {
  if (job.type !== "analyze_reference") throw missing();
  const { referenceId } = AnalyzeReferenceInput.parse(job.input);
  const row = await scopedReference(tx, actor, job.businessId, referenceId, lock);
  if (row.data.jobId !== job.id) throw missing();
  return row;
}

export async function noteReferenceDevice(tx: Transaction, actor: Extract<Actor, { kind: "device" }>, job: Job) {
  const row = await referenceForJob(tx, actor, job, true);
  if (!row.data.deviceIds.includes(actor.deviceId)) {
    await compareAndPut(tx, "style_reference", row, { ...row.data, deviceIds: [...row.data.deviceIds, actor.deviceId] });
  }
}

export async function sourceForJob(tx: Transaction, actor: Extract<Actor, { kind: "device" }>, job: Job, storage?: Storage) {
  const row = await referenceForJob(tx, actor, job);
  const source = fromRow(row).source;
  await noteReferenceDevice(tx, actor, job);
  if (source.kind === "link") return { location: "local" };
  if (!storage) throw noStorage();
  const signed = await storage.signedUrl(row.businessId, kind, row.id, source.fileName);
  if (signed.location !== "remote") throw missing();
  return signed;
}

export async function finishReference(tx: Transaction, actor: Extract<Actor, { kind: "device" }>, job: Job, input: unknown) {
  const row = await referenceForJob(tx, actor, job, true);
  const reference = fromRow(row);
  const { downloadedAt, ...measured } = ReferenceAnalysisResult.parse(input);
  const prefix = "references/" + reference.id + "/";
  const folder = measured.contactSheetPath.slice(prefix.length).split("/")[0] ?? "";
  if (!/^[a-f0-9]{64}$/.test(folder) || measured.contactSheetPath !== prefix + folder + "/contact.jpg" ||
      measured.keyframes.some(({ path, shotIndex }) => !path.startsWith(prefix + folder + "/") ||
        !/^frame-\d{3}\.jpg$/.test(path.slice(prefix.length + folder.length + 1)) || shotIndex >= measured.metrics.shots.length)) {
    throw invalid("Los fotogramas no pertenecen a la referencia de esta tarea.");
  }
  await compareAndPut(tx, "style_reference", row, { ...row.data,
    reference: { ...reference, ...measured, status: "awaiting_visual",
      source: reference.source.kind === "link" ? { ...reference.source, downloadedAt } : reference.source },
    deviceIds: [...new Set([...row.data.deviceIds, actor.deviceId])],
  });
  return { referenceId: reference.id, status: "awaiting_visual" };
}

export async function editReference(tx: Transaction, actor: Actor, businessId: string, id: string,
  body: Body<"updateStyleReference"> | Body<"recordStyleAnalysis">) {
  const row = await scopedReference(tx, actor, businessId, id, true);
  const reference = fromRow(row);
  if (row.version !== body.expectedVersion) throw conflict(reference);
  if ("visual" in body) {
    if (!reference.metrics || !["awaiting_visual", "ready"].includes(reference.status)) throw notReady();
    reference.visual = body.visual;
    reference.profile ??= deriveStyleProfile(reference, body.visual, body.name);
    reference.status = "ready";
  } else {
    if (reference.status !== "ready") throw notReady();
    reference.profile = body.profile;
  }
  const saved = await tx.put("style_reference", id, businessId, { ...row.data, reference }, row.version);
  if (!saved) throw conflict(reference);
  return fromRow(saved);
}

export async function deleteReference(tx: Transaction, actor: Actor, storage: Storage | undefined, businessId: string, id: string) {
  await getRow(tx, actor, "business", businessId);
  const observed = await tx.get("style_reference", id);
  if (!observed || observed.businessId !== businessId) throw missing();
  if (observed.data.deletedAt) return { deleted: true as const };
  // Match the worker's lock order (job, then reference).
  const job = observed.data.jobId ? await tx.get("job", observed.data.jobId, true) : undefined;
  const row = await tx.get("style_reference", id, true);
  if (!row || row.businessId !== businessId) throw missing();
  if (row.data.deletedAt) return { deleted: true as const };
  if (row.data.jobId !== observed.data.jobId) throw conflict(row.data.reference);
  const upload = row.data.upload;
  if (upload && !storage?.remove) throw noStorage();
  const now = await tx.now();
  const devices = new Set(row.data.deviceIds);
  if (job && ["queued", "processing", "analyzing"].includes(job.data.status)) {
    if (job.data.claimedBy) devices.add(job.data.claimedBy);
    await compareAndPut(tx, "job", job, { ...transition(job.data, "cancelled"), input: {}, claimedBy: undefined, leaseUntil: undefined, finishedAt: now });
  } else if (job) {
    await compareAndPut(tx, "job", job, { ...job.data, input: {}, result: undefined, error: undefined, completionReceipt: undefined });
  }
  const cleanup = [];
  for (const deviceId of devices) {
    if (await tx.activeDevice(deviceId, businessId)) cleanup.push(await enqueue(tx, { businessId, type: "delete_reference", compute: "local",
      input: { referenceId: id, deviceId }, idempotencyKey: "delete-reference:" + id + ":" + deviceId }));
  }
  await compareAndPut(tx, "style_reference", row, { id, deletedAt: now, deviceIds: [] });
  const prefs = await getRow(tx, actor, "preferences", businessId, true);
  if (prefs.data.styles?.some((style) => style.referenceIds.includes(id))) await compareAndPut(tx, "preferences", prefs, {
    ...prefs.data, styles: prefs.data.styles.map((style) => style.referenceIds.includes(id)
      ? { ...style, referenceIds: style.referenceIds.filter((referenceId) => referenceId !== id), version: style.version + 1, updatedAt: now }
      : style),
  });
  for (const content of (await tx.list("content", [businessId])).filter(({ data }) => data.styleReferenceId === id)) {
    const current = await getRow(tx, actor, "content", content.id, true);
    if (current.data.styleReferenceId === id) await compareAndPut(tx, "content", current, { ...current.data, styleReferenceId: undefined, updatedAt: now });
  }
  if (upload) await storage!.remove(businessId, kind, id, upload.fileName);
  return { deleted: true as const, job: cleanup[0] && handle(cleanup[0]) };
}

export async function businessStyles(tx: Transaction, actor: Actor, businessId: string) {
  return (await getRow(tx, actor, "preferences", businessId)).data.styles?.filter((item) => item.businessId === businessId) ?? [];
}

export async function businessStyle(tx: Transaction, actor: Actor, businessId: string, id: string) {
  const style = (await businessStyles(tx, actor, businessId)).find((item) => item.id === id);
  if (!style) throw missing();
  return style;
}

export async function saveStyle(tx: Transaction, actor: Actor, businessId: string, body: Body<"saveBusinessStyle">) {
  const reference = body.referenceId ? fromRow(await scopedReference(tx, actor, businessId, body.referenceId, true)) : undefined;
  if (reference && reference.status !== "ready") throw notReady();
  const source = body.profile ?? reference?.profile;
  if (!source) throw invalid("Selecciona una referencia lista o proporciona un perfil.");
  const prefs = await getRow(tx, actor, "preferences", businessId, true);
  const now = await tx.now();
  const style = BusinessStyle.parse({ id: newId("businessStyle"), businessId, name: body.name,
    profile: { ...source, name: body.name }, referenceIds: reference ? [reference.id] : [], createdAt: now, updatedAt: now });
  await compareAndPut(tx, "preferences", prefs, { ...prefs.data, styles: [...(prefs.data.styles ?? []), style] });
  return style;
}

export async function mutateBusinessStyle(tx: Transaction, actor: Actor, businessId: string, id: string, body?: Body<"updateBusinessStyle">) {
  const prefs = await getRow(tx, actor, "preferences", businessId, true);
  const current = prefs.data.styles?.find((item) => item.id === id && item.businessId === businessId);
  if (!current) throw missing();
  if (body && current.version !== body.expectedVersion) throw conflict(current);
  const now = await tx.now();
  let next: BusinessStyle | undefined;
  if (body) {
    const name = body.name ?? body.profile?.name ?? current.name;
    next = { ...current, name, profile: { ...(body.profile ?? current.profile), name }, version: current.version + 1, updatedAt: now };
  }
  await compareAndPut(tx, "preferences", prefs, { ...prefs.data, styles: prefs.data.styles?.flatMap((item) => item.id !== id ? [item] : next ?? []) });
  if (!body) {
    for (const content of (await tx.list("content", [businessId])).filter(({ data }) => data.styleId === id)) {
      const locked = await getRow(tx, actor, "content", content.id, true);
      if (locked.data.styleId === id) await compareAndPut(tx, "content", locked, { ...locked.data, styleId: undefined, updatedAt: now });
    }
  }
  return next;
}

export async function resolveStyle(tx: Transaction, actor: Actor, businessId: string, selection: z.output<typeof StyleSelection>, lock = false): Promise<RenderStyle | undefined> {
  if (selection.styleId) {
    if (lock) await getRow(tx, actor, "preferences", businessId, true);
    const style = await businessStyle(tx, actor, businessId, selection.styleId);
    return { styleId: style.id, profile: style.profile, applied: [] };
  }
  if (selection.styleReferenceId) {
    const row = await scopedReference(tx, actor, businessId, selection.styleReferenceId, lock);
    const style = referenceRenderStyle(fromRow(row));
    if (!style) throw notReady();
    return style;
  }
}

export async function attachStyle(tx: Transaction, actor: Actor, businessId: string, contentId: string, selection: z.output<typeof StyleSelection>) {
  await requireScope(tx, actor, businessId);
  await resolveStyle(tx, actor, businessId, selection, true);
  const row = await getRow(tx, actor, "content", contentId, true);
  if (row.businessId !== businessId) throw missing();
  return compareAndPut(tx, "content", row, { ...row.data, styleId: selection.styleId, styleReferenceId: selection.styleReferenceId, updatedAt: await tx.now() });
}
