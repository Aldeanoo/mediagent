import { randomUUID } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  ImportVersionJobInput, RenderJobInput, isUploadedVersion, newId, newVersionBlocker, settleFinalRender, verifiedRender,
  type ContentItem, type Deliverable, type Job, type RenderContext, type RenderKind, type Revision,
} from "@mos/schemas";
import { Workspace, WorkspaceError, nowIso, tryDiskLock, writeJson } from "@mos/workspace";
import { assertRenderFile, bindRenderInputs, digestRenderData } from "@mos/media-engine";
import { ReferenceError } from "@mos/media-engine";
import { runStyleReference } from "./style-references.ts";
import { getEngine } from "./engine.ts";
import { activePreviewJob, importFiles, releaseRendering, withReviewLock } from "./ops.ts";
import { buildWebsite } from "./website.ts";
import { UPLOAD_FINAL_ERRORS, activeUploadJob, runImportVersion } from "./upload.ts";
import { assertReviewedPreview, hasUsableRender, missingRenderInputs, pinnedRenderFile } from "./revision-inputs.ts";

const rel = (ws: Workspace, abs: string) => relative(ws.dir, abs).split("\\").join("/");

type Handler = (ws: Workspace, job: Job, progress: (p: number, label?: string) => void) => Promise<Record<string, unknown>>;

const deliverableResult = (deliverable: Deliverable) => ({
  deliverableId: deliverable.id, path: deliverable.path, qaPassed: deliverable.qa?.passed,
  renderSeconds: deliverable.renderSeconds, encoder: deliverable.encoder,
});

function renderInput(job: Job): RenderJobInput {
  const input = RenderJobInput.safeParse(job.input);
  if (!input.success) throw Object.assign(new Error("La tarea de render no identifica una versión válida."), { code: "invalid_job_input" });
  return input.data;
}

/** A render only lands on the version as it was when the person asked for it. */
function assertRenderTarget(kind: RenderKind, input: RenderJobInput, content: ContentItem, revision: Revision) {
  const { id } = revision;
  const changed = kind === "preview"
    ? content.currentRevisionId !== id || content.inUseRevisionId === id || content.pendingUseRevisionId === id ||
      (input.mode === "replace" && revision.preview?.id !== input.replacesPreviewId)
    : input.renderInputsSha256 !== undefined && input.renderInputsSha256 !== digestRenderData(revision.renderInputs);
  if (changed) throw Object.assign(new Error("La tarea corresponde a una versión que ya cambió."), { code: "stale_revision" });
}

/** Each rework renders in its own folder, so the previous files survive a failure. Short: FFmpeg must open paths below it. */
const reworkDir = (revisionDir: string, job: Job) => join(revisionDir, `rework-${job.id.slice(-8)}`);

async function renderDir(ws: Workspace, job: Job, kind: RenderKind, input: RenderJobInput, revision: Revision) {
  const dir = await ws.revisionDirOf(input.contentId, revision.id);
  if (kind === "preview") return input.mode === "replace" ? reworkDir(dir, job) : dir;
  // The HQ file goes next to the preview it was chosen from, never over the file of an earlier rework.
  const beside = dirname(ws.p(revision.preview?.path ?? ""));
  return dirname(beside) === dir && basename(beside).startsWith("rework-") ? beside : dir;
}

/** Finish a job whose deliverable was already recorded, for example before an interruption. */
async function reuseDeliverable(ws: Workspace, job: Job, kind: RenderKind) {
  const input = renderInput(job);
  return withReviewLock(ws, input.contentId, async () => {
    const revision = await ws.revision(input.contentId, input.revisionId);
    const deliverable = verifiedRender(revision, kind);
    if (!deliverable?.path || !await hasUsableRender(ws, revision, kind)) return;
    if (input.mode === "replace" && dirname(ws.p(deliverable.path)) !== await renderDir(ws, job, kind, input, revision)) return;
    if (input.renderInputsSha256 && input.renderInputsSha256 !== digestRenderData(revision.renderInputs)) return;
    await settleRender(ws, kind, input);
    return deliverableResult(deliverable);
  });
}

async function doRender(ws: Workspace, job: Job, kind: RenderKind, progress: (p: number, l?: string) => void) {
  const committed = await reuseDeliverable(ws, job, kind);
  if (committed) return committed;
  const input = renderInput(job);
  const { contentId, revisionId } = input;
  const replace = input.mode === "replace";
  const rev = await withReviewLock(ws, contentId, async () => {
    const content = await ws.content(contentId);
    const revision = await ws.revision(contentId, revisionId);
    if (isUploadedVersion(revision)) {
      throw Object.assign(new Error("Una versión subida ya tiene su archivo y no se genera."), { code: "uploaded_version" });
    }
    assertRenderTarget(kind, input, content, revision);
    if (kind === "preview" && content.status !== "rendering") await ws.setContentStatus(contentId, "rendering");
    return revision;
  });
  const plan = replace ? input.plan : rev.editPlan;
  const inputs = replace ? input.renderInputs : rev.renderInputs;
  if (!inputs) throw missingRenderInputs();
  if (!plan) throw new Error(`revision ${rev.number} has no edit plan`);
  if (kind === "final") await assertReviewedPreview(ws, rev);
  const engine = await getEngine();
  const outDir = await renderDir(ws, job, kind, input, rev);
  await mkdir(outDir, { recursive: true });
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
  const renderInputsSha256 = digestRenderData(inputs);
  const deliverable: Deliverable = {
    ...result.deliverable,
    id: newId("deliverable"),
    revisionId,
    path: rel(ws, result.outputPath),
    renderSeconds: result.deliverable.renderSeconds ?? (Date.now() - t0) / 1000,
    qa,
    renderInputsSha256,
    createdAt: nowIso(),
  };
  await writeJson(join(outDir, `render-${kind}.json`), { commands: result.commands, qa, deliverable, renderInputsSha256 });
  await withReviewLock(ws, contentId, async () => {
    const current = await ws.revision(contentId, revisionId);
    assertRenderTarget(kind, { ...input, ...(kind === "final" && { renderInputsSha256 }) }, await ws.content(contentId), current);
    if (kind === "final") {
      // A failed HQ file stays in its receipt: `final` always means verified.
      if (qa.passed) await ws.updateRevision(contentId, revisionId, (r) => ({ ...r, final: deliverable }));
    } else if (qa.passed || !replace) {
      const images = { posterPath: rel(ws, result.posterPath), storyboardPaths: result.storyboardPaths.slice(0, 10).map((p) => rel(ws, p)) };
      await ws.updateRevision(contentId, revisionId, (r) => ({
        ...r, ...images, preview: deliverable, ...(replace && { editPlan: plan, renderInputs: inputs, final: undefined }),
      }));
    }
    if (qa.passed) await settleRender(ws, kind, input);
  });
  if (!qa.passed) {
    const blockers = qa.checks.filter((c) => c.severity === "blocker" && !c.passed);
    throw Object.assign(new Error(`QA bloqueado: ${blockers.map((c) => c.name).join(", ")}`), { code: "qa_failed" });
  }
  return deliverableResult(deliverable);
}

/** Bring the content up to date with a recorded render. Safe to repeat. Call it under the review lock. */
async function settleRender(ws: Workspace, kind: RenderKind, input: RenderJobInput) {
  const { contentId, revisionId } = input;
  const content = await ws.content(contentId);
  if (kind === "final") {
    const next = settleFinalRender(content, revisionId);
    if (next !== content) await ws.updateContent(contentId, () => next, content.version);
    return;
  }
  if (input.mode === "replace") await writeJson(join(await ws.revisionDirOf(contentId, revisionId), "plan.json"), input.plan);
  if (content.currentRevisionId === revisionId) await releaseRendering(ws, contentId);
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
  import_version: (ws, job, progress) => runImportVersion(ws, job, progress),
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
        // Requeued below; its own run reports the problem.
        if ((error as { code?: string }).code === "invalid_job_input") return;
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
      const active = await activePreviewJob(ws, id);
      if (active && active.input.revisionId === (await ws.content(id)).currentRevisionId) return;
      if (await activeUploadJob(ws, id)) return;
      await releaseRendering(ws, id);
    });
  }
}

export async function retryLocalJob(ws: Workspace, jobId: string): Promise<Job> {
  const job = await ws.job(jobId);
  if (job.compute !== "local" || job.status !== "failed" || !job.error?.retryable || job.attempts >= job.maxAttempts) {
    throw new WorkspaceError("invalid", "La tarea no admite más reintentos.");
  }
  const retry = () => ws.updateJob(job.id, { status: "queued" }, { status: "failed" });
  if (job.type === "import_version") {
    const contentId = String(job.input.contentId);
    return withReviewLock(ws, contentId, async () => {
      const blocker = newVersionBlocker(await ws.content(contentId));
      if (blocker) throw new WorkspaceError(blocker.code, blocker.message);
      const queued = await retry();
      await ws.setContentStatus(contentId, "rendering");
      return queued;
    });
  }
  if (!isRender(job)) return retry();
  const input = renderInput(job);
  const { contentId, revisionId } = input;
  const kind = job.type === "render_preview" ? "preview" : "final";
  return withReviewLock(ws, contentId, async () => {
    assertRenderTarget(kind, input, await ws.content(contentId), await ws.revision(contentId, revisionId));
    if (kind === "preview" && await activePreviewJob(ws, contentId)) {
      throw new WorkspaceError("content_rendering", "La versión actual ya se está generando. Espera a que termine.");
    }
    const queued = await retry();
    if (kind === "preview") await ws.setContentStatus(contentId, "rendering");
    return queued;
  });
}

/** Before the job is marked as failed, so whoever sees the failure finds the content unlocked. */
async function releaseFailedPreview(ws: Workspace, job: Job) {
  const upload = job.type === "import_version";
  if (job.type !== "render_preview" && !upload) return;
  const input = (upload ? ImportVersionJobInput : RenderJobInput).safeParse(job.input);
  if (!input.success) return;
  const { contentId } = input.data;
  // An upload creates its version only when it succeeds, so it always held the content.
  const revisionId = "revisionId" in input.data ? input.data.revisionId : undefined;
  await withReviewLock(ws, contentId, async () => {
    if (upload || (await ws.content(contentId)).currentRevisionId === revisionId) await releaseRendering(ws, contentId);
  }).catch((error: unknown) => {
    // The job still has to record its own failure. The next run of the queue releases the content.
    console.error(`[runner] ${contentId} stays in rendering until the next run`, error);
  });
}

async function executeJob(ws: Workspace, job: Job): Promise<Job> {
  const handler = HANDLERS[job.type];
  if (!handler || job.attempts >= job.maxAttempts) {
    await releaseFailedPreview(ws, job);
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
    await releaseFailedPreview(ws, job);
    return ws.updateJob(job.id, { status: "failed", error: {
      code: err.code ?? "failed", message: err.message.slice(0, 2000),
      retryable: claimed.attempts < claimed.maxAttempts && (!(err instanceof ReferenceError) || err.retryable) &&
        ![...UPLOAD_FINAL_ERRORS, "invalid_plan", "qa_failed", "stale_revision", "render_inputs_missing", "invalid_render_inputs",
          "invalid_job_input", "uploaded_version"].includes(err.code ?? ""),
    } }, ownership);
  }
}
