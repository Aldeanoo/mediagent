import {
  ContentItem, EditPlan, INTAKE_DERIVATIVES, Job, MediaAsset, PathBatch, PathIntakeJobInput, PathPreviewResult,
  PathWorkerImportResult, Revision, newId, type BrowserBatchRequest, type CreatePieceRequest, type IntakeDerivative,
  type PathImportRequest, type PathPreviewRequest,
} from "@mos/schemas";
import type { ObjectStorage } from "@mos/storage";
import type { z } from "zod";
import { hash, type Actor } from "./auth.ts";
import { ApiFailure, conflict, invalid, missing } from "./errors.ts";
import { compareAndPut, getRow, requireScope } from "./operations.ts";
import { enqueue } from "./queue.ts";
import type { Row, Transaction } from "./repo.ts";
import { renderStylePlan, styleEditing } from "@mos/schemas";
import { resolveStyle } from "./style-references.ts";

type Preview = z.output<typeof PathPreviewRequest>;
type Confirmation = z.output<typeof PathImportRequest>;
type BrowserBatch = z.output<typeof BrowserBatchRequest>;
const handle = (job: Job) => ({ jobId: job.id, status: job.status });

async function checkDevice(tx: Transaction, businessId: string, deviceId: string) {
  if (!await tx.activeDevice(deviceId, businessId)) {
    throw new ApiFailure(404, "device_missing", "El equipo seleccionado ya no está vinculado a este negocio.");
  }
}

export async function previewPath(tx: Transaction, actor: Actor, businessId: string, body: Preview) {
  await requireScope(tx, actor, businessId);
  await checkDevice(tx, businessId, body.deviceId);
  const input = PathIntakeJobInput.parse({ ...body, phase: "preview" });
  return handle(await enqueue(tx, {
    businessId, type: "import_path", compute: "local", input, idempotencyKey: "intake-preview:" + hash(JSON.stringify(input)),
  }));
}

export async function confirmPath(tx: Transaction, actor: Actor, businessId: string, body: Confirmation) {
  await requireScope(tx, actor, businessId);
  const preview = await getRow(tx, actor, "job", body.previewJobId);
  if (preview.businessId !== businessId || preview.data.type !== "import_path") throw missing();
  const input = PathIntakeJobInput.parse(preview.data.input);
  const result = PathPreviewResult.safeParse(preview.data.result);
  if (input.phase !== "preview" || preview.data.status !== "completed" || !result.success || !result.data.files.length
    || preview.data.completionReceipt?.deviceId !== input.deviceId) {
    throw new ApiFailure(409, "preview_required", "Solicita una vista previa con archivos antes de importar.");
  }
  await checkDevice(tx, businessId, input.deviceId);
  return handle(await enqueue(tx, {
    businessId, type: "import_path", compute: "local",
    input: { ...input, phase: "import", manifest: result.data.manifest, proxies: body.proxies, contactSheets: body.contactSheets },
    idempotencyKey: "intake-import:" + preview.id,
  }));
}

export function intakeMediaFile(job: Job, file: IntakeDerivative) {
  return job.id + "-" + job.attempts + "-" + file;
}

export async function completePath(tx: Transaction, row: Row<"job">, deviceId: string, raw: unknown,
  storage?: Pick<ObjectStorage, "objectSize">) {
  const input = PathIntakeJobInput.parse(row.data.input);
  if (input.deviceId !== deviceId) throw missing();
  if (input.phase === "preview") return PathPreviewResult.parse(raw);
  const result = PathWorkerImportResult.parse(raw);
  const assetIds: string[] = [];
  for (const { derivatives, ...metadata } of result.assets) {
    if (metadata.businessId !== row.businessId || assetIds.includes(metadata.id)) throw invalid("El recurso no pertenece al lote.");
    const previous = await tx.get("asset", metadata.id, true);
    if (previous && (previous.businessId !== row.businessId || previous.data.sha256 !== metadata.sha256)) throw invalid("El identificador del recurso ya está en uso.");
    const remoteDerivatives = { ...previous?.data.remoteDerivatives };
    const fields = { "poster.jpg": "poster", "contact-sheet.jpg": "contactSheet", "proxy.mp4": "proxy" } as const;
    for (const file of Object.keys(INTAKE_DERIVATIVES) as IntakeDerivative[]) {
      const size = derivatives?.[file];
      if (!size) continue;
      if (!(file === "contact-sheet.jpg" ? input.contactSheets : input.proxies)) throw invalid("El derivado no se solicitó.");
      const staged = intakeMediaFile(row.data, file);
      if (await storage?.objectSize(row.businessId, "intake-media", metadata.id, staged) !== size) {
        throw invalid("El tamaño del derivado no coincide con el objeto almacenado.");
      }
      remoteDerivatives[fields[file]] = staged;
    }
    const asset = MediaAsset.parse({
      ...metadata, sourceDeviceId: deviceId, remoteDerivatives,
      location: previous?.data.objectKey ? "synced" : "local",
      objectKey: previous?.data.objectKey, derived: previous?.data.derived, analysis: previous?.data.analysis,
    });
    if (!await tx.put("asset", asset.id, row.businessId, asset, previous?.version ?? null)) throw conflict(previous?.data);
    assetIds.push(asset.id);
  }
  return PathBatch.parse({ ...result, assetIds });
}

export async function saveBrowserBatch(tx: Transaction, actor: Actor, businessId: string, body: BrowserBatch) {
  await requireScope(tx, actor, businessId);
  for (const id of new Set(body.assetIds)) {
    const asset = await getRow(tx, actor, "asset", id);
    if (asset.businessId !== businessId || !asset.data.objectKey) throw missing();
  }
  const now = await tx.now();
  return tx.createJob(Job.parse({
    id: newId("job"), businessId, type: "intake_batch", status: "completed", progress: 1, input: {},
    result: PathBatch.parse({ label: "Subida desde el navegador", assetIds: [...new Set(body.assetIds)], skipped: 0, warnings: 0 }),
    idempotencyKey: "intake-browser:" + body.requestId + ":" + hash(JSON.stringify(body.assetIds)),
    updatedAt: now, createdAt: now, finishedAt: now,
  }));
}

export async function createPiece(tx: Transaction, actor: Actor, businessId: string, body: CreatePieceRequest) {
  const campaign = await getRow(tx, actor, "campaign", body.campaignId, true);
  if (campaign.businessId !== businessId) throw missing();
  const key = "intake-piece:" + body.requestId + ":" + hash(JSON.stringify(body));
  const existing = (await tx.list("job", [businessId])).find(({ data }) => data.idempotencyKey === key);
  if (existing) {
    const item = await tx.get("content", String(existing.data.input.contentId));
    if (item) return { content: item.data, job: handle(existing.data) };
  }

  const assets = [];
  for (const id of new Set(body.assetIds)) {
    const asset = await getRow(tx, actor, "asset", id);
    if (asset.businessId !== businessId) throw missing();
    assets.push(asset.data);
  }
  const videos = assets.filter(({ kind, probe }) =>
    (kind === "video" || kind === "live-photo-motion") && (probe.durationSec ?? 0) > 0);
  const photo = assets.find(({ kind }) => kind === "photo");
  if (!videos.length && !photo) throw invalid("Selecciona al menos un vídeo o una foto para crear una vista previa.");
  const sources = videos.length ? videos : [photo!];
  const deviceIds = [...new Set(sources.filter((asset) => !asset.objectKey).flatMap(({ sourceDeviceId }) => sourceDeviceId ?? []))];
  if (deviceIds.length > 1 || (body.deviceId && deviceIds.length && body.deviceId !== deviceIds[0])) {
    throw invalid("Los originales seleccionados deben estar disponibles en el mismo equipo.");
  }
  const deviceId = body.deviceId ?? deviceIds[0];
  if (deviceId) await checkDevice(tx, businessId, deviceId);
  const business = await getRow(tx, actor, "business", businessId);
  const prefs = (await getRow(tx, actor, "preferences", businessId)).data;
  const style = await resolveStyle(tx, actor, businessId, body, true);
  const editing = styleEditing(prefs.editing, style, prefs.rules);
  const now = await tx.now();
  const revisionId = videos.length ? newId("revision") : undefined;
  const content = ContentItem.parse({
    id: newId("content"), businessId, campaignId: campaign.id, title: body.title, concept: body.objective,
    styleId: body.styleId, styleReferenceId: body.styleReferenceId,
    sourceAssetIds: assets.map(({ id }) => id), kind: videos.length ? "reel" : "photo",
    platforms: [body.platform], status: videos.length ? "rendering" : "draft", currentRevisionId: revisionId, createdAt: now, updatedAt: now,
  });
  const saved = await tx.put("content", content.id, businessId, content, null);
  if (!saved) throw conflict(null);
  const jobBase = { businessId, compute: "local", idempotencyKey: key } as const;
  let job: Job;
  if (videos.length) {
    const subtitles = editing.subtitles;
    const basePlan = EditPlan.parse({
      title: body.title, format: editing.defaultFormat, fps: editing.fps, colorProfile: editing.colorProfile,
      clips: videos.map((asset) => ({ assetId: asset.id, start: 0,
        end: editing.dialogueLed ? asset.probe.durationSec : Math.min(asset.probe.durationSec!, Math.max(.25, editing.shotChangeSeconds[1])),
      })),
      subtitles: { ...subtitles, enabled: editing.dialogueLed && subtitles.enabled && subtitles.style !== "none",
        style: subtitles.style === "none" ? "static" : subtitles.style, language: business.data.languages.content },
      closingCard: { ...editing.closingCard, enabled: editing.closingCard.enabled && !!editing.closingCard.assetPath },
      requireNarrationContinuity: editing.dialogueLed,
      rulesApplied: prefs.rules.filter((rule) => rule.active && ["all", "video"].includes(rule.scope)).map(({ id }) => id),
    });
    const plan = renderStylePlan(basePlan, editing, style, prefs.rules);
    const revision = Revision.parse({ id: revisionId, contentId: content.id, number: 1, editPlan: plan, createdAt: now });
    if (!await tx.put("revision", revision.id, businessId, revision, null)) throw conflict(null);
    job = await enqueue(tx, { ...jobBase, type: "render_preview", input: { contentId: content.id, revisionId: revision.id, plan, deviceId } });
  } else {
    job = await enqueue(tx, { ...jobBase, type: "photo_enhance", input: { contentId: content.id, assetId: photo!.id, deviceId } });
  }
  await compareAndPut(tx, "campaign", campaign, {
    ...campaign.data, contentIds: [...campaign.data.contentIds, content.id],
    sourceAssetIds: [...new Set([...campaign.data.sourceAssetIds, ...content.sourceAssetIds!])], updatedAt: now,
  });
  return { content: saved.data, job: handle(job) };
}
