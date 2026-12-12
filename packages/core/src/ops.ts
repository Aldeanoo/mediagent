import { randomUUID } from "node:crypto";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { cpus, freemem } from "node:os";
import { extname, join, resolve } from "node:path";
import { digestRenderData, hashFile } from "@mos/media-engine";
import { z } from "zod";
import {
  ContentId,
  EditPlan,
  MediaAnalysis,
  chooseVersion,
  feedbackBlocker,
  newId,
  isUploadedVersion,
  newVersionBlocker,
  planBase,
  renderStylePlan,
  reworkBlocker,
  styleEditing,
  versionUseBlocker,
  withFeedback,
  type Business,
  type ContentItem,
  type Job,
  type MediaAsset,
  type MediaEngine,
  MediaProbe,
  type RenderJobInput,
  type Revision,
  type RevisionMode,
  type StyleRule,
  type VersionBlocker,
} from "@mos/schemas";
import { Workspace, WorkspaceError, nowIso, withDiskLock, writeJson } from "@mos/workspace";
import { getEngine } from "./engine.ts";
import { isPrivateReferencePath, validateLocalSource } from "./local-source.ts";
import { assertReviewedPreview, captureRevisionInputs, hasUsableRender, missingRenderInputs } from "./revision-inputs.ts";
import { resolveContentStyle } from "./style-references.ts";

export const MEDIA_EXTENSIONS = new Set([".mov", ".mp4", ".m4v", ".webm", ".heic", ".heif", ".avif", ".jpg", ".jpeg", ".png", ".webp", ".wav", ".m4a", ".mp3"]);

const ImportCacheRecord = z.object({
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().nonnegative(),
  kind: z.enum(["video", "photo", "live-photo-motion", "audio"]),
  probe: MediaProbe,
});
const ImportCache = z.record(z.string(), ImportCacheRecord);
type ImportCache = z.infer<typeof ImportCache>;

async function readImportCache(path: string): Promise<ImportCache> {
  try {
    const raw = JSON.parse(await readFile(path, "utf8")) as unknown;
    const parsed = ImportCache.safeParse(raw);
    return parsed.success ? parsed.data : {};
  } catch { return {}; }
}

function fileIdentity(path: string, info: Awaited<ReturnType<typeof stat>>) {
  // dev + ino are the filesystem's file ID where Node exposes one (including Windows file IDs).
  return JSON.stringify([path, info.size, info.mtimeMs, info.dev || null, info.ino || null]);
}

function sameFileState(a: Awaited<ReturnType<typeof stat>>, b: Awaited<ReturnType<typeof stat>>) {
  return a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs
    && a.dev === b.dev && a.ino === b.ino;
}

/** Returns cached technical facts only after re-hashing the unchanged original. */
export async function cachedImportProbe(ws: Workspace, path: string): Promise<MediaProbe | undefined> {
  try {
    const before = await stat(path);
    if (!before.isFile()) return undefined;
    const identity = fileIdentity(await realpath(path), before);
    const cached = (await readImportCache(ws.p("inventory", "import-metadata.json")))[identity];
    if (!cached) return undefined;
    const digest = await hashFile(path);
    const after = await stat(path);
    return digest === cached.sha256 && sameFileState(before, after) ? cached.probe : undefined;
  } catch { return undefined; }
}

export function withReviewLock<T>(ws: Workspace, contentId: string, fn: () => Promise<T>) {
  return withDiskLock(ws.p(`.review-${ContentId.parse(contentId)}.sqlite`), fn);
}

/** Lists importable files in an authorized folder (no reading of contents). */
export async function scanFolder(folder: string, opts: { recursive?: boolean; include?: string[]; limit?: number; validatePath?: boolean } = {}): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (opts.recursive && (!opts.validatePath || !e.name.startsWith(".") && await validateLocalSource(p).catch(() => false))) await walk(p);
      } else if (e.isFile() && MEDIA_EXTENSIONS.has(extname(e.name).toLowerCase())) {
        if (opts.include && !opts.include.some((n) => n.toLowerCase() === e.name.toLowerCase())) continue;
        if (opts.validatePath && (e.name.startsWith(".") || !await validateLocalSource(p, "file").catch(() => false))) continue;
        out.push(p);
        if (opts.limit && out.length > opts.limit) throw new WorkspaceError("invalid", `La carpeta supera el límite de ${opts.limit} medios. Elige una subcarpeta.`);
      }
    }
  };
  await walk(resolve(folder));
  return out.sort();
}

export function defaultImportConcurrency() {
  const configured = Number(process.env.MOS_IMPORT_CONCURRENCY);
  if (Number.isInteger(configured) && configured >= 1) return Math.min(16, configured);
  const cpuSlots = Math.max(1, Math.floor(cpus().length / 2));
  const memorySlots = Math.max(1, Math.floor(freemem() / 1024 ** 3));
  return Math.max(1, Math.min(4, cpuSlots, memorySlots));
}

async function mapConcurrent<T, R>(items: T[], concurrency: number, mapper: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index]!, index);
    }
  }));
  return results;
}

/** Registers files from an authorized folder: hash + probe only, originals untouched. */
export async function importFiles(ws: Workspace, files: string[], onProgress?: (p: number, label?: string) => void,
  options: { engine?: MediaEngine; validatePath?: boolean; signal?: AbortSignal; concurrency?: number } = {},
): Promise<{ imported: MediaAsset[]; skipped: { path: string; reason: string }[] }> {
  const engine = options.engine ?? await getEngine();
  const business = await ws.business();
  const imported: MediaAsset[] = [];
  const skipped: { path: string; reason: string }[] = [];
  const existing = new Map((await ws.assets()).map((a) => [a.sha256, a]));
  const cachePath = ws.p("inventory", "import-metadata.json");
  const cache = await readImportCache(cachePath);
  const cacheUpdates: ImportCache = {};
  let completed = 0;
  const requestedConcurrency = options.concurrency;
  const concurrency = Number.isInteger(requestedConcurrency) && requestedConcurrency! > 0
    ? Math.min(16, requestedConcurrency!) : defaultImportConcurrency();
  type FileOutcome = { path: string; probe: Awaited<ReturnType<MediaEngine["probe"]>> } | { path: string; reason: string };
  const outcomes = await mapConcurrent<string, FileOutcome>(files, concurrency, async (path): Promise<FileOutcome> => {
    try {
      options.signal?.throwIfAborted();
      if (!(await ws.isAuthorizedSourcePath(path))) return { path, reason: "not inside an authorized source folder" };
      if (options.validatePath) await validateLocalSource(path, "file");
      const before = await stat(path);
      if (!before.isFile()) throw new Error("La ruta no es un archivo.");
      const canonical = await realpath(path);
      if (isPrivateReferencePath(canonical)) return { path, reason: "Los archivos de referencia son privados." };
      const identity = fileIdentity(canonical, before);
      const cached = cache[identity];
      let pr: Awaited<ReturnType<MediaEngine["probe"]>>;
      let refreshCache = !cached;
      if (cached) {
        // A metadata hit never bypasses content integrity: hash the original and only reuse
        // ffprobe facts when both its digest and filesystem identity still match.
        const digest = await hashFile(path);
        const afterHash = await stat(path);
        if (!sameFileState(before, afterHash)) throw new Error("El archivo cambió durante el análisis.");
        if (digest === cached.sha256) {
          pr = { sha256: digest, sizeBytes: cached.sizeBytes, kind: cached.kind, probe: cached.probe };
        } else {
          pr = await engine.probe(path);
          refreshCache = true;
        }
      } else {
        pr = await engine.probe(path);
      }
      options.signal?.throwIfAborted();
      const afterProbe = await stat(path);
      if (!sameFileState(before, afterProbe) || (options.validatePath && pr.sizeBytes !== afterProbe.size)) {
        throw new Error("El archivo cambió durante el análisis.");
      }
      if (options.validatePath) {
        await validateLocalSource(path, "file");
        const after = await stat(path);
        if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs
          || before.ino !== after.ino || pr.sizeBytes !== after.size) throw new Error("El archivo cambió durante el análisis.");
      }
      if (pr.kind === "other") throw new Error("Formato de medio no reconocido.");
      if (refreshCache) cacheUpdates[identity] = { sha256: pr.sha256, sizeBytes: pr.sizeBytes, kind: pr.kind, probe: pr.probe };
      return { path, probe: pr };
    } catch (error) {
      if (options.signal?.aborted) throw error;
      return { path, reason: (error as Error).message };
    } finally {
      completed++;
      onProgress?.(files.length ? completed / files.length : 1, `Analizando ${path.split(/[\\/]/).pop()}`);
    }
  });
  for (const outcome of outcomes) {
    if (!("probe" in outcome)) {
      skipped.push({ path: outcome.path, reason: outcome.reason });
      continue;
    }
    const { path, probe: pr } = outcome;
      const prev = existing.get(pr.sha256);
      const asset: MediaAsset = {
        id: prev?.id ?? newId("asset"),
        businessId: business.id,
        sha256: pr.sha256,
        kind: pr.kind,
        fileName: path.split(/[\\/]/).pop()!,
        sizeBytes: pr.sizeBytes,
        originalPath: path,
        location: "local",
        probe: pr.probe,
        derived: prev?.derived ?? {},
        analysis: prev?.analysis,
        importedAt: prev?.importedAt ?? nowIso(),
      };
      imported.push(asset);
      existing.set(asset.sha256, asset);
  }
  options.signal?.throwIfAborted();
  const updated = new Map((await ws.upsertAssets(imported)).map((asset) => [asset.sha256, asset]));
  if (Object.keys(cacheUpdates).length) {
    await withDiskLock(ws.p(".import-metadata.sqlite"), async () => {
      const latest = await readImportCache(cachePath);
      const merged = { ...latest, ...cacheUpdates };
      await writeJson(cachePath, Object.fromEntries(Object.entries(merged).sort(([a], [b]) => a.localeCompare(b))));
    }).catch(() => undefined);
  }
  onProgress?.(1, "Importación completada");
  return { imported: [...new Set(imported.map(({ sha256 }) => sha256))].map((hash) => updated.get(hash)!), skipped };
}

export async function recordAnalysis(ws: Workspace, assetId: string, analysis: Omit<MediaAnalysis, "at" | "by"> & { by?: "agent" | "api" }): Promise<MediaAsset> {
  const parsed = MediaAnalysis.parse({ ...analysis, by: analysis.by ?? "agent", at: nowIso() });
  return ws.updateAsset(assetId, (a) => {
    if (parsed.moments.some(({ start, end }) => start < 0 || end <= start || end > (a.probe.durationSec ?? Infinity) + 0.001)) {
      throw new WorkspaceError("invalid", "Los momentos deben tener duración positiva y quedar dentro de la toma.");
    }
    return { ...a, analysis: parsed };
  });
}

export interface InventorySummary {
  total: number;
  videos: number;
  photos: number;
  livePhotoMotion: number;
  analyzed: number;
  withProxy: number;
  withContactSheet: number;
  transcribed: number;
  totalVideoMinutes: number;
  hdr: number;
}

export async function inventorySummary(ws: Workspace): Promise<InventorySummary> {
  const assets = await ws.assets();
  const videos = assets.filter((a) => a.kind === "video");
  return {
    total: assets.length,
    videos: videos.length,
    photos: assets.filter((a) => a.kind === "photo").length,
    livePhotoMotion: assets.filter((a) => a.kind === "live-photo-motion").length,
    analyzed: assets.filter((a) => a.analysis).length,
    withProxy: assets.filter((a) => a.derived.proxyPath).length,
    withContactSheet: assets.filter((a) => a.derived.contactSheetPath).length,
    transcribed: assets.filter((a) => a.derived.transcriptPath).length,
    totalVideoMinutes: Math.round((videos.reduce((s, a) => s + (a.probe.durationSec ?? 0), 0) / 60) * 10) / 10,
    hdr: assets.filter((a) => a.probe.hdr).length,
  };
}

function assertAllowed(blocker: VersionBlocker | undefined) {
  if (blocker) throw new WorkspaceError(blocker.code, blocker.message);
}

/** Queued or running preview render of a content. At most one exists: every way to start one checks it under the review lock. */
export async function activePreviewJob(ws: Workspace, contentId: string): Promise<Job | undefined> {
  return (await ws.jobs()).findLast((job) => job.type === "render_preview" && job.input.contentId === contentId &&
    ["queued", "analyzing", "processing"].includes(job.status));
}

/** Leave `rendering` for the status the current version's preview supports. Call it under the review lock. */
export async function releaseRendering(ws: Workspace, contentId: string): Promise<void> {
  const content = await ws.content(contentId);
  if (content.status !== "rendering") return;
  const current = content.currentRevisionId ? await ws.revision(contentId, content.currentRevisionId) : undefined;
  await ws.setContentStatus(contentId, await hasUsableRender(ws, current, "preview") ? "ready" : "draft");
}

/**
 * Validate an edit plan against business rules + real files and queue its preview render.
 * mode "new" creates revision n+1. mode "replace" reworks the current one: its plan, preview and
 * storyboard stay as they are until the render succeeds.
 */
export async function proposeRevision(
  ws: Workspace, contentId: string, planInput: unknown, options: { mode?: RevisionMode; transcriptModel?: string } = {},
): Promise<{ revision: Revision; job: Job }> {
  const plan = EditPlan.parse(planInput);
  return withReviewLock(ws, contentId, () => options.mode === "replace"
    ? reworkRevision(ws, contentId, plan, options.transcriptModel)
    : addRevision(ws, contentId, plan, options.transcriptModel));
}

async function planInputs(ws: Workspace, content: ContentItem, plan: EditPlan, transcriptModel?: string) {
  const assets = new Set((await ws.assets()).map((a) => a.id));
  const missing = plan.clips.filter((c) => !assets.has(c.assetId)).map((c) => c.assetId);
  if (missing.length) throw new WorkspaceError("invalid", `unknown assets in plan: ${[...new Set(missing)].join(", ")}`);
  const prefs = await ws.preferences();
  const rules = prefs.rules.filter((rule) => rule.active && ["all", "video"].includes(rule.scope));
  const unknownRules = plan.rulesApplied.filter((r) => !rules.some((x) => x.id === r));
  if (unknownRules.length) throw new WorkspaceError("invalid", `rulesApplied references inactive/unknown rules: ${unknownRules.join(", ")}`);
  const missingRules = rules.filter(({ id }) => !plan.rulesApplied.includes(id));
  if (missingRules.length) throw new WorkspaceError("invalid", `Faltan reglas activas en rulesApplied: ${missingRules.map(({ id }) => id).join(", ")}`);
  const style = await resolveContentStyle(ws, content, prefs);
  const editing = styleEditing(prefs.editing, style, rules);
  const pinnedPlan = renderStylePlan(plan, editing, style, rules);
  const renderInputs = await captureRevisionInputs(ws, pinnedPlan, { ...prefs, editing }, transcriptModel);
  return { plan: pinnedPlan, renderInputs };
}

async function queuePreview(ws: Workspace, input: Partial<RenderJobInput> & Pick<RenderJobInput, "contentId" | "revisionId"> & { request?: string }, idempotencyKey: string) {
  try {
    return (await ws.createJob({ type: "render_preview", input, idempotencyKey })).job;
  } catch (error) {
    await releaseRendering(ws, input.contentId);
    throw error;
  }
}

async function addRevision(ws: Workspace, contentId: string, plan: EditPlan, transcriptModel?: string) {
  const content = await ws.content(contentId);
  assertAllowed(newVersionBlocker(content));
  // After an uploaded version the plan starts from the latest generated one; with none, only uploads remain.
  assertAllowed(planBase(await ws.revisions(contentId), content.currentRevisionId).blocker);
  const pinned = await planInputs(ws, content, plan, transcriptModel);
  const { revision } = await ws.createRevision(contentId, { editPlan: pinned.plan, renderInputs: pinned.renderInputs }, "rendering");
  return { revision, job: await queuePreview(ws, { contentId, revisionId: revision.id }, `render_preview:${revision.id}`) };
}

async function reworkRevision(ws: Workspace, contentId: string, plan: EditPlan, transcriptModel?: string) {
  const content = await ws.content(contentId);
  if (!content.currentRevisionId) throw new WorkspaceError("invalid", "El contenido todavía no tiene ninguna versión. Crea la primera.");
  const revision = await ws.revision(contentId, content.currentRevisionId);
  const running = await activePreviewJob(ws, contentId);
  const request = digestRenderData({ plan, transcriptModel });
  if (running?.input.mode === "replace" && running.input.revisionId === revision.id &&
    (running.input.request ?? digestRenderData({ plan: running.input.plan, transcriptModel: undefined })) === request) return { revision, job: running };
  assertAllowed(reworkBlocker(content, revision));
  const pinned = await planInputs(ws, content, plan, transcriptModel);
  await ws.setContentStatus(contentId, "rendering");
  const job = await queuePreview(ws, {
    contentId, revisionId: revision.id, mode: "replace", ...pinned, request, replacesPreviewId: revision.preview?.id,
  }, `render_preview:${revision.id}:${randomUUID()}`);
  return { revision, job };
}

/** Q21 — feedback on the current version; optionally becomes a persistent business rule. It never changes the content. */
export async function requestChanges(
  ws: Workspace,
  input: { contentId: string; revisionId: string; feedback: string; learnRule?: boolean; ruleText?: string; ruleScope?: StyleRule["scope"] },
): Promise<{ content: ContentItem; rule?: StyleRule }> {
  const { contentId, revisionId, feedback } = input;
  return withReviewLock(ws, contentId, async () => {
    const [content, rev, prefs] = await Promise.all([ws.content(contentId), ws.revision(contentId, revisionId), ws.preferences()]);
    assertAllowed(feedbackBlocker(content, rev.id));
    const text = input.ruleText ?? feedback;
    const scope = input.ruleScope ?? "video";
    let rule: StyleRule | undefined;
    if (input.learnRule !== false) {
      rule = prefs.rules.find((r) => r.text === text && r.scope === scope && r.source.kind === "correction" && r.source.revisionId === rev.id && r.source.feedback === feedback)
        ?? await ws.addRule({ text, scope, source: { kind: "correction", contentId, revisionId: rev.id, feedback } });
    }
    if (rev.feedback !== feedback || (rule && !rev.learnedRuleIds.includes(rule.id))) {
      await ws.updateRevision(contentId, rev.id, (r) => withFeedback(r, feedback, rule?.id));
    }
    return { content, rule };
  });
}

/**
 * Put a version in use. With a verified HQ file it happens now. Without one the version waits as pending,
 * `job` renders the file from the pinned inputs, and the version in use does not change until it succeeds.
 */
export async function useRevision(ws: Workspace, contentId: string, revisionId: string): Promise<{ content: ContentItem; job?: Job }> {
  return withReviewLock(ws, contentId, async () => {
    const [content, revision] = await Promise.all([ws.content(contentId), ws.revision(contentId, revisionId)]);
    const hasFinal = await hasUsableRender(ws, revision, "final");
    if (!hasFinal && isUploadedVersion(revision)) {
      throw Object.assign(new Error("El vídeo subido de esta versión ya no está en este equipo. Súbelo otra vez."), { code: "upload_missing" });
    }
    if (!hasFinal && !revision.renderInputs) throw missingRenderInputs();
    assertAllowed(versionUseBlocker(content, revision));
    if (!hasFinal) await assertReviewedPreview(ws, revision);
    // Queue first: a choice without its job would wait forever, a job without its choice only stores a file.
    const render = hasFinal ? undefined : await queueFinalRender(ws, contentId, revision);
    const job = render?.job;
    const next = chooseVersion(content, revision.id, hasFinal);
    // Starting an HQ render touches the content even when the choice stays, so a retry after a failed render shows
    // as a change and the panel closes the notice of the earlier decision. Asking again while it runs changes nothing.
    const unchanged = !render?.started
      && next.inUseRevisionId === content.inUseRevisionId && next.pendingUseRevisionId === content.pendingUseRevisionId;
    return { content: unchanged ? content : await ws.updateContent(contentId, () => next, content.version), job };
  });
}

/** The HQ render of a version. `started` is false when a render of it was already queued or running. */
async function queueFinalRender(ws: Workspace, contentId: string, revision: Revision): Promise<{ job: Job; started: boolean }> {
  const renderInputsSha256 = digestRenderData(revision.renderInputs);
  const render = {
    type: "render_final", input: { contentId, revisionId: revision.id, renderInputsSha256 },
  } as const;
  const key = `render_final:${revision.id}:${renderInputsSha256}`;
  let { job, created } = await ws.createJob({ ...render, idempotencyKey: key });
  while (!created && ["completed", "failed"].includes(job.status)) {
    if (job.status === "failed" && job.error?.retryable && job.attempts < job.maxAttempts) {
      return { job: await ws.updateJob(job.id, { status: "queued" }, { status: "failed" }), started: true };
    }
    // This job is over and the version still lacks its file. Everyone asking again gets the same successor.
    ({ job, created } = await ws.createJob({ ...render, idempotencyKey: `${key}:${job.id}` }));
  }
  return { job, started: created };
}

const ATTACHMENT_KIND_ES: Record<"do" | "dont" | "reference", string> = {
  do: "así sí",
  dont: "así no",
  reference: "referencia",
};

export function businessContextMarkdown(b: Business, rules: StyleRule[]): string {
  const socialEntries = Object.entries(b.socialLinks ?? {}).filter(([, value]) => Boolean(value));
  const lines = [
    `# ${b.name}${b.isExample ? " (ejemplo)" : ""}`,
    b.sector && `Sector: ${b.sector}`,
    b.offering && `Ofrece: ${b.offering}`,
    b.audience && `Público: ${b.audience}`,
    `Idioma del contenido: ${b.languages.content}`,
    b.goals.length ? `Objetivos: ${b.goals.join("; ")}` : null,
    socialEntries.length ? `Redes y web: ${socialEntries.map(([k, v]) => `${k}: ${v}`).join(" · ")}` : null,
    b.pending.length ? `Pendiente: ${b.pending.join(", ")}` : null,
  ];
  if (rules.length) {
    lines.push("", "## Reglas activas");
    for (const r of rules) {
      lines.push(`- [${r.id}] (${r.scope}) ${r.text}`);
      for (const att of r.attachments ?? []) {
        const refPath = att.localPath ?? att.objectKey ?? "";
        const label = ATTACHMENT_KIND_ES[att.kind] ?? att.kind;
        lines.push(`  - Imagen (${label})${att.caption ? `: ${att.caption}` : ""}${refPath ? ` — \`${refPath}\`` : ""}`);
      }
    }
  }
  return lines.filter(Boolean).join("\n");
}
