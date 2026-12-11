import { mkdir, writeFile } from "node:fs/promises";
import { join, relative, isAbsolute } from "node:path";
import { newId, type Job, type RenderContext, type RenderKind, type Deliverable } from "@mos/schemas";
import { Workspace, nowIso } from "@mos/workspace";
import { getEngine } from "./engine.ts";
import { importFiles } from "./ops.ts";
import { buildWebsite } from "./website.ts";

const rel = (ws: Workspace, abs: string) => relative(ws.dir, abs).split("\\").join("/");
const abs = (ws: Workspace, p: string) => (isAbsolute(p) ? p : join(ws.dir, p));

type Handler = (ws: Workspace, job: Job, progress: (p: number, label?: string) => void) => Promise<Record<string, unknown>>;

async function renderCtx(ws: Workspace, outDir: string, progress: (p: number, l?: string) => void): Promise<RenderContext> {
  const prefs = await ws.preferences();
  const closing = prefs.editing.closingCard.assetPath;
  return {
    workspaceDir: ws.dir,
    getAsset: (id) => ws.asset(id),
    getTranscript: (id) => ws.transcript(id),
    editing: prefs.editing,
    closingCardPath: closing ? abs(ws, closing) : undefined,
    outDir,
    onProgress: progress,
  };
}

async function doRender(ws: Workspace, job: Job, kind: RenderKind, progress: (p: number, l?: string) => void) {
  const contentId = String(job.input.contentId);
  const revisionId = String(job.input.revisionId);
  const rev = await ws.revision(contentId, revisionId);
  if (!rev.editPlan) throw new Error(`revision ${rev.number} has no edit plan`);
  const engine = await getEngine();
  const outDir = await ws.revisionDirOf(contentId, revisionId);
  await mkdir(outDir, { recursive: true });
  const ctx = await renderCtx(ws, outDir, progress);
  const plan = rev.editPlan;
  if (plan.music?.source === "local") ctx.musicPath = abs(ws, plan.music.trackRef);
  const check = await engine.validatePlan(plan, ctx);
  if (!check.ok) throw Object.assign(new Error(`invalid plan: ${check.errors.join("; ")}`), { code: "invalid_plan" });
  const t0 = Date.now();
  const result = await engine.render(plan, kind, ctx);
  progress(0.92, "Verificando");
  const qa = await engine.verify(result.outputPath, plan, ctx);
  const deliverable: Deliverable = {
    ...result.deliverable,
    id: newId("deliverable"),
    revisionId,
    path: rel(ws, result.outputPath),
    renderSeconds: result.deliverable.renderSeconds ?? (Date.now() - t0) / 1000,
    qa,
    createdAt: nowIso(),
  };
  await writeFile(join(outDir, `render-${kind}.json`), JSON.stringify({ commands: result.commands, qa, deliverable }, null, 2));
  await ws.updateRevision(contentId, revisionId, (r) => ({
    ...r,
    ...(kind === "preview" ? { preview: deliverable, posterPath: rel(ws, result.posterPath), storyboardPaths: result.storyboardPaths.slice(0, 10).map((p) => rel(ws, p)) } : { final: deliverable }),
  }));
  if (!qa.passed) {
    const blockers = qa.checks.filter((c) => c.severity === "blocker" && !c.passed);
    throw Object.assign(new Error(`QA bloqueado: ${blockers.map((c) => c.name).join(", ")}`), { code: "qa_failed" });
  }
  await ws.setContentStatus(contentId, kind === "preview" ? "in_review" : "final_ready");
  return { deliverableId: deliverable.id, path: deliverable.path, qaPassed: qa.passed, renderSeconds: deliverable.renderSeconds, encoder: deliverable.encoder };
}

export const HANDLERS: Partial<Record<Job["type"], Handler>> = {
  import: async (ws, job, progress) => {
    const files = (job.input.files as string[]) ?? [];
    const r = await importFiles(ws, files, progress);
    return { imported: r.imported.length, skipped: r.skipped };
  },
  proxy: async (ws, job, progress) => {
    const engine = await getEngine();
    const asset = await ws.asset(String(job.input.assetId));
    const out = await engine.makeProxy(asset, ws.p("inventory", "proxies"), progress);
    await ws.updateAsset(asset.id, (a) => ({ ...a, derived: { ...a.derived, proxyPath: rel(ws, out.proxyPath), posterPath: rel(ws, out.posterPath) } }));
    return { proxyPath: rel(ws, out.proxyPath) };
  },
  contact_sheet: async (ws, job) => {
    const engine = await getEngine();
    const asset = await ws.asset(String(job.input.assetId));
    const out = await engine.makeContactSheet(asset, ws.p("inventory", "contact-sheets", `${asset.id}.jpg`), { frames: Number(job.input.frames ?? 12) });
    await ws.updateAsset(asset.id, (a) => ({ ...a, derived: { ...a.derived, contactSheetPath: rel(ws, out.path) } }));
    return { contactSheetPath: rel(ws, out.path), timestamps: out.timestamps };
  },
  transcribe: async (ws, job, progress) => {
    const engine = await getEngine();
    const asset = await ws.asset(String(job.input.assetId));
    const language = (job.input.language as string | undefined) ?? (await ws.business()).languages.content;
    const t = await engine.transcribe(asset, { language }, progress);
    const f = ws.p("inventory", "transcripts", `${asset.id}.json`);
    await mkdir(ws.p("inventory", "transcripts"), { recursive: true });
    await writeFile(f, JSON.stringify({ ...t, createdAt: nowIso() }, null, 2));
    await ws.updateAsset(asset.id, (a) => ({ ...a, derived: { ...a.derived, transcriptPath: rel(ws, f) } }));
    return { transcriptPath: rel(ws, f), words: t.words.length, language: t.language };
  },
  render_preview: (ws, job, progress) => doRender(ws, job, "preview", progress),
  render_final: (ws, job, progress) => doRender(ws, job, "final", progress),
  build_website: (ws, job, progress) => buildWebsite(ws, job, progress),
  photo_enhance: async (ws, job) => {
    const engine = await getEngine();
    const asset = await ws.asset(String(job.input.assetId));
    const prefs = await ws.preferences();
    const aspect = (job.input.aspect as "4:5" | "1:1" | "9:16" | "original" | undefined) ?? prefs.photo.aspect;
    const out = await engine.enhancePhoto(asset, ws.p("inventory", "enhanced", `${asset.id}.jpg`), { aspect });
    await ws.updateAsset(asset.id, (a) => ({ ...a, derived: { ...a.derived, enhancedPath: rel(ws, out.path) } }));
    return { path: rel(ws, out.path), width: out.width, height: out.height };
  },
};

const running = new Map<string, Promise<void>>();

/** Runs queued jobs of one workspace sequentially (one GPU, one queue). Safe to call repeatedly. */
export function kickRunner(ws: Workspace, onJobDone?: (job: Job) => void): Promise<void> {
  const existing = running.get(ws.dir);
  if (existing) return existing;
  const p = (async () => {
    try {
      for (;;) {
        const next = (await ws.jobs()).find((j) => j.status === "queued" && j.compute === "local");
        if (!next) break;
        await runOne(ws, next).then((j) => onJobDone?.(j));
      }
    } finally {
      running.delete(ws.dir);
    }
  })();
  running.set(ws.dir, p);
  return p;
}

export async function runOne(ws: Workspace, job: Job): Promise<Job> {
  const handler = HANDLERS[job.type];
  if (!handler) {
    return ws.updateJob(job.id, { status: "failed", error: { code: "no_handler", message: `no local handler for ${job.type}`, retryable: false } });
  }
  await ws.updateJob(job.id, { status: "processing", attempts: job.attempts + 1, claimedBy: `local:${process.pid}`, progress: 0 });
  const started = performance.now();
  let last = 0;
  let latest = 0;
  let pending = Promise.resolve();
  const progress = (p: number, label?: string) => {
    const now = Date.now();
    const value = Math.max(0, Math.min(1, p));
    if (value < latest || (now - last < 1000 && value < 1)) return;
    last = now;
    latest = value;
    pending = pending.then(() => ws.updateJob(job.id, { progress: value, progressLabel: label })).then(() => undefined, () => undefined);
  };
  try {
    const result = await handler(ws, job, progress);
    await pending;
    return await ws.updateJob(job.id, { status: "completed", progress: 1, result: { ...result, processingSeconds: (performance.now() - started) / 1000 } });
  } catch (e) {
    await pending;
    const err = e as Error & { code?: string };
    if (job.type === "render_preview" || job.type === "render_final") {
      await ws.setContentStatus(String(job.input.contentId), job.type === "render_preview" ? "draft" : "approved").catch(() => undefined);
    }
    return ws.updateJob(job.id, { status: "failed", error: { code: err.code ?? "failed", message: err.message.slice(0, 2000), retryable: !["invalid_plan", "qa_failed"].includes(err.code ?? "") } });
  }
}
