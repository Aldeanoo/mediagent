import { randomUUID } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { newId, type Job, type RenderContext, type RenderKind, type Deliverable } from "@mos/schemas";
import { Workspace, WorkspaceError, nowIso, tryDiskLock, writeJson } from "@mos/workspace";
import { assertRenderFile, bindRenderInputs, digestRenderData } from "@mos/media-engine";
import { ReferenceError } from "@mos/media-engine";
import { runStyleReference } from "./style-references.ts";
import { getEngine } from "./engine.ts";
import { importFiles, withReviewLock } from "./ops.ts";
import { buildWebsite } from "./website.ts";
import { assertReviewedPreview, missingRenderInputs, pinnedRenderFile } from "./revision-inputs.ts";

const rel = (ws: Workspace, abs: string) => relative(ws.dir, abs).split("\\").join("/");

type Handler = (ws: Workspace, job: Job, progress: (p: number, label?: string) => void) => Promise<Record<string, unknown>>;

const deliverableResult = (deliverable: Deliverable) => ({
  deliverableId: deliverable.id, path: deliverable.path, qaPassed: deliverable.qa?.passed,
  renderSeconds: deliverable.renderSeconds, encoder: deliverable.encoder,
});

function assertReviewTarget(job: Job, content: Awaited<ReturnType<Workspace["content"]>>) {
  const revisionId = job.input.revisionId;
  if (content.currentRevisionId !== revisionId || (job.type === "render_preview" ?
    Boolean(content.approvedRevisionId) : content.approvedRevisionId !== revisionId)) {
    throw Object.assign(new Error("La tarea corresponde a una revisión que ya cambió."), { code: "stale_revision" });
  }
}

async function reuseDeliverable(ws: Workspace, job: Job, kind: RenderKind) {
  const contentId = String(job.input.contentId);
  const revisionId = String(job.input.revisionId);
  const content = await ws.content(contentId);
  if (content.currentRevisionId !== revisionId || (kind === "final" && content.approvedRevisionId !== revisionId)) return;
  const deliverable = (await ws.revision(contentId, revisionId))[kind];
  if (!deliverable?.path || !deliverable.qa?.passed || deliverable.qa.fileSha256 !== deliverable.sha256) return;
  await assertRenderFile(ws.p(deliverable.path), deliverable.sha256, kind);
  await advanceReview(ws, job, kind);
  return deliverableResult(deliverable);
}

async function doRender(ws: Workspace, job: Job, kind: RenderKind, progress: (p: number, l?: string) => void) {
  const committed = await reuseDeliverable(ws, job, kind);
  if (committed) return committed;
  const contentId = String(job.input.contentId);
  const revisionId = String(job.input.revisionId);
  const rev = await withReviewLock(ws, contentId, async () => {
    const content = await ws.content(contentId);
    const revision = await ws.revision(contentId, revisionId);
    assertReviewTarget(job, content);
    if (kind === "preview" && content.status !== "rendering") await ws.setContentStatus(contentId, "rendering");
    return revision;
  });
  if (!rev.renderInputs) throw missingRenderInputs();
  if (!rev.editPlan) throw new Error(`revision ${rev.number} has no edit plan`);
  if (kind === "final") await assertReviewedPreview(ws, rev);
  const engine = await getEngine();
  const outDir = await ws.revisionDirOf(contentId, revisionId);
  await mkdir(outDir, { recursive: true });
  const plan = rev.editPlan;
  const inputs = rev.renderInputs;
  const base: RenderContext = {
    workspaceDir: ws.dir, outDir,
    getAsset: async (id) => {
      const asset = await ws.asset(id);
      const path = asset.originalPath && await realpath(asset.originalPath).catch(() => undefined);
      if (path && !(await ws.isAuthorizedSourcePath(path))) {
        throw Object.assign(new Error("El original está fuera de las carpetas autorizadas: " + id), { code: "source_not_authorized" });
      }
      return { ...asset, originalPath: path || undefined };
    },
    getTranscript: async () => null,
    editing: inputs.editing, onProgress: (value, label) => progress(value * .9, label),
    closingCardPath: inputs.closingCardSha256 ? pinnedRenderFile(ws, inputs.closingCardSha256) : undefined,
    musicPath: inputs.musicSha256 ? pinnedRenderFile(ws, inputs.musicSha256) : undefined,
  };
  const ctx = await bindRenderInputs(plan, inputs, base);
  const check = await engine.validatePlan(plan, ctx);
  if (!check.ok) throw Object.assign(new Error(`invalid plan: ${check.errors.join("; ")}`), { code: "invalid_plan" });
  const t0 = Date.now();
  const result = await engine.render(plan, kind, ctx);
  progress(0.92, "Verificando");
  const report = await engine.verify(result.outputPath, plan, ctx, kind);
  await bindRenderInputs(plan, inputs, ctx);
  const qa = report.fileSha256 === result.deliverable.sha256 ? report : {
    ...report, passed: false,
    checks: [...report.checks, { name: "render_output_sha256", passed: false, severity: "blocker" as const,
      detail: "El SHA-256 verificado difiere del registrado al terminar el render." }],
  };
  const deliverable: Deliverable = {
    ...result.deliverable,
    id: newId("deliverable"),
    revisionId,
    path: rel(ws, result.outputPath),
    renderSeconds: result.deliverable.renderSeconds ?? (Date.now() - t0) / 1000,
    qa,
    renderInputsSha256: digestRenderData(inputs),
    createdAt: nowIso(),
  };
  await writeJson(join(outDir, `render-${kind}.json`), { commands: result.commands, qa, deliverable, renderInputsSha256: deliverable.renderInputsSha256 });
  await ws.updateRevision(contentId, revisionId, (r) => ({
    ...r,
    ...(kind === "preview" ? { preview: deliverable, posterPath: rel(ws, result.posterPath), storyboardPaths: result.storyboardPaths.slice(0, 10).map((p) => rel(ws, p)) } : { final: deliverable }),
  }));
  if (!qa.passed) {
    const blockers = qa.checks.filter((c) => c.severity === "blocker" && !c.passed);
    throw Object.assign(new Error(`QA bloqueado: ${blockers.map((c) => c.name).join(", ")}`), { code: "qa_failed" });
  }
  await advanceReview(ws, job, kind);
  return deliverableResult(deliverable);
}

async function advanceReview(ws: Workspace, job: Job, kind: RenderKind) {
  const contentId = String(job.input.contentId);
  await withReviewLock(ws, contentId, async () => {
    const content = await ws.content(contentId);
    if (content.currentRevisionId !== job.input.revisionId) return;
    if (kind === "preview" && content.status === "rendering") await ws.setContentStatus(contentId, "in_review");
    if (kind === "final" && content.status === "approved" && content.approvedRevisionId === job.input.revisionId) {
      await ws.setContentStatus(contentId, "final_ready");
    }
  });
}

export const HANDLERS: Partial<Record<Job["type"], Handler>> = {
  analyze_reference: runStyleReference,
  import: async (ws, job, progress) => {
    const files = (job.input.files as string[]) ?? [];
    const r = await importFiles(ws, files, progress, { validatePath: job.input.validatePath === true });
    return { imported: r.imported.length, assetIds: r.imported.map(({ id }) => id), skipped: r.skipped };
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
    const selection = await ws.transcriptSelection({ language: job.input.language as string | undefined, model: job.input.model as string | undefined });
    await assertRenderFile(asset.originalPath, asset.sha256, "Original " + asset.id);
    const existing = await ws.transcript(asset.id, selection);
    const t = existing ?? { ...await engine.transcribe(asset, selection, progress), createdAt: nowIso() };
    if (t.assetId !== asset.id) throw new Error("La transcripción identifica otro recurso.");
    if (!existing) await assertRenderFile(asset.originalPath, asset.sha256, "Original " + asset.id);
    const transcriptPath = await ws.writeTranscript(t, selection);
    return { transcriptPath, words: t.words.length, language: t.language, model: t.model };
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

const running = new Map<string, { requested: boolean; done: Promise<void> }>();
const leaseMs = 60_000;
const leaseUntil = () => new Date(Date.now() + leaseMs).toISOString();
const isRender = (job: Job) => job.type === "render_preview" || job.type === "render_final";

/** Runs local jobs sequentially across all processes using the same workspace. */
export function kickRunner(ws: Workspace, onJobDone?: (job: Job) => void): Promise<void> {
  const existing = running.get(ws.dir);
  if (existing) {
    existing.requested = true;
    return existing.done;
  }
  const runner = { requested: true, done: Promise.resolve() };
  runner.done = (async () => {
    try {
      while (runner.requested) {
        runner.requested = false;
        const drained = await tryDiskLock(ws.p(".runner.sqlite"), async () => {
          await recoverLocalJobs(ws);
          for (;;) {
            runner.requested = false;
            const next = (await ws.jobs()).find((j) => j.status === "queued" && j.compute === "local");
            if (!next && !runner.requested) break;
            if (next) {
              const result = await executeJob(ws, next);
              onJobDone?.(result);
            }
          }
        });
        // The owner can be past its last scan, or exit before it processes our queued work.
        if (!drained) {
          runner.requested = true;
          await delay(250);
        }
      }
    } finally {
      running.delete(ws.dir);
    }
  })();
  running.set(ws.dir, runner);
  return runner.done;
}

export async function runOne(ws: Workspace, job: Job): Promise<Job> {
  const locked = await tryDiskLock(ws.p(".runner.sqlite"), async () => {
    await recoverLocalJobs(ws);
    const current = await ws.job(job.id);
    return current.compute === "local" && current.status === "queued" ? executeJob(ws, current) : current;
  });
  return locked?.value ?? ws.job(job.id);
}

function abandoned(job: Job) {
  // For v2 claims, owning the workspace lock proves the previous runner exited.
  if (job.claimedBy?.startsWith("local-v2:")) return true;
  if (job.leaseUntil) return Date.parse(job.leaseUntil) <= Date.now();
  const pid = Number(/^local:(\d+)$/.exec(job.claimedBy ?? "")?.[1]);
  if (!pid || pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

async function recoverLocalJobs(ws: Workspace) {
  for (const job of await ws.jobs()) {
    if (job.compute !== "local") continue;
    if (job.status === "failed" && job.error?.code === "job_abandoned" && job.error.retryable && job.attempts < job.maxAttempts) {
      // An older analyzing claim may have been interrupted between failure and requeue.
      await ws.updateJob(job.id, { status: "queued" }, { status: "failed" });
      continue;
    }
    if (!["processing", "analyzing"].includes(job.status) || !abandoned(job)) continue;
    const retryable = job.attempts < job.maxAttempts;
    const expected = { status: job.status, claimedBy: job.claimedBy };
    if (isRender(job)) {
      const result = await reuseDeliverable(ws, job, job.type === "render_preview" ? "preview" : "final").catch((error: unknown) => {
        if (error instanceof WorkspaceError && error.code === "not_found") return;
        if ((error as { code?: string }).code === "render_input_changed") return;
        throw error;
      });
      if (result) {
        await ws.updateJob(job.id, { status: "completed", progress: 1, result }, expected);
        continue;
      }
    }
    if (job.status === "processing" && retryable) {
      await ws.updateJob(job.id, { status: "queued" }, expected);
    } else {
      await ws.updateJob(job.id, { status: "failed", error: { code: "job_abandoned", message: "El ejecutor local se interrumpió.", retryable } }, expected);
      if (retryable) await ws.updateJob(job.id, { status: "queued" }, { status: "failed" });
    }
  }
  for (const { id, status } of await ws.contents()) {
    if (status !== "rendering") continue;
    await withReviewLock(ws, id, async () => {
      const content = await ws.content(id);
      if (content.status !== "rendering") return;
      const jobs = await ws.jobs();
      if (jobs.some((job) => job.type === "render_preview" && job.input.contentId === id &&
        job.input.revisionId === content.currentRevisionId && ["queued", "processing", "analyzing"].includes(job.status))) return;
      const revision = content.currentRevisionId ? await ws.revision(id, content.currentRevisionId) : undefined;
      const preview = revision?.preview;
      const valid = preview?.path && preview.qa?.passed && preview.qa.fileSha256 === preview.sha256 &&
        await assertRenderFile(ws.p(preview.path), preview.sha256, "Preview").then(() => true, () => false);
      await ws.setContentStatus(id, content.approvedRevisionId ? "approved" : valid ? "in_review" : "draft");
    });
  }
}

export async function retryLocalJob(ws: Workspace, jobId: string): Promise<Job> {
  const job = await ws.job(jobId);
  if (job.compute !== "local" || job.status !== "failed" || !job.error?.retryable || job.attempts >= job.maxAttempts) {
    throw new WorkspaceError("invalid", "La tarea no admite más reintentos.");
  }
  const retry = () => ws.updateJob(job.id, { status: "queued" }, { status: "failed" });
  if (!isRender(job)) return retry();
  const contentId = String(job.input.contentId);
  return withReviewLock(ws, contentId, async () => {
    assertReviewTarget(job, await ws.content(contentId));
    const queued = await retry();
    if (job.type === "render_preview") await ws.setContentStatus(contentId, "rendering");
    return queued;
  });
}

async function executeJob(ws: Workspace, job: Job): Promise<Job> {
  const handler = HANDLERS[job.type];
  if (!handler || job.attempts >= job.maxAttempts) {
    return ws.updateJob(job.id, { status: "failed", error: { code: "job_unavailable", message: "La tarea carece de un ejecutor o agotó los intentos.", retryable: false } }, { status: "queued" });
  }
  const claimed = await ws.updateJob(job.id, {
    status: "processing", attempts: job.attempts + 1, claimedBy: `local-v2:${process.pid}:${randomUUID()}`, leaseUntil: leaseUntil(), progress: 0,
  }, { status: "queued" });
  const ownership = { status: "processing" as const, claimedBy: claimed.claimedBy };
  const started = performance.now();
  let last = 0;
  let latest = 0;
  let pending = Promise.resolve();
  const update = (patch: Partial<Job>) => {
    pending = pending.then(() => ws.updateJob(job.id, { ...patch, leaseUntil: leaseUntil() }, ownership)).then(() => undefined, () => undefined);
  };
  const heartbeat = setInterval(() => update({}), leaseMs / 3).unref();
  const progress = (p: number, label?: string) => {
    const now = Date.now();
    const value = Math.max(0, Math.min(1, p));
    if (value < latest || (now - last < 1000 && value < 1)) return;
    last = now;
    latest = value;
    update({ progress: value, progressLabel: label });
  };
  try {
    const result = await handler(ws, claimed, progress);
    clearInterval(heartbeat);
    await pending;
    return await ws.updateJob(job.id, { status: "completed", progress: 1, result: { ...result, processingSeconds: (performance.now() - started) / 1000 } }, ownership);
  } catch (e) {
    clearInterval(heartbeat);
    await pending;
    const err = e as Error & { code?: string };
    if (job.type === "analyze_reference") {
      const current = await ws.job(job.id);
      if (current.status === "cancelled") return current;
    }
    if (job.type === "render_preview") {
      const contentId = String(job.input.contentId);
      await withReviewLock(ws, contentId, async () => {
        const content = await ws.content(contentId);
        if (content.currentRevisionId === job.input.revisionId && content.status === "rendering") await ws.setContentStatus(contentId, "draft");
      }).catch(() => undefined);
    }
    return ws.updateJob(job.id, { status: "failed", error: {
      code: err.code ?? "failed", message: err.message.slice(0, 2000),
      retryable: claimed.attempts < claimed.maxAttempts && (!(err instanceof ReferenceError) || err.retryable) &&
        !["invalid_plan", "qa_failed", "stale_revision", "render_inputs_missing", "invalid_render_inputs"].includes(err.code ?? ""),
    } }, ownership);
  }
}
