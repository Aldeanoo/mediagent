import { setTimeout as delay } from "node:timers/promises";
import { Job, LocalWorkerJobType, type ImportedVersion, type MediaEngine } from "@mos/schemas";
import { ApiClientError, createApiClient } from "@mos/sync";
import { z } from "zod";
import { detectDeviceCapabilities, detectDeviceMetadata, workspaceModule } from "./modules.ts";
import { publishImport } from "./import-version.ts";
import { uploadIntakeDerivative, uploadRender, uploadWebsite } from "./upload.ts";
import { JobSetupError, normalizeRenderResult, prepareLocalJob, type WorkerDeps } from "./worker-context.ts";

type Client = ReturnType<typeof createApiClient>;

type Outcome = { status?: "completed"; result?: Record<string, unknown> };
type RunJob = (job: Job, deps: WorkerDeps & { engine?: MediaEngine }) => Promise<Outcome | Record<string, unknown> | void>;
const leaseSeconds = 120;

type JobFailure = { code: string; message: string; retryable: boolean };

/** Settings that bound the media tools on this device (`MediaTimeout` of @mos/media-engine). */
const MEDIA_TIMEOUT_SETTINGS = ["MOS_PROBE_TIMEOUT_MS", "MOS_DECODE_TIMEOUT_MS"];

/** What the API records when a local job throws: a code and a message for the person, never a local path. */
export function jobFailure(error: unknown, jobType: string): JobFailure {
  if (error instanceof JobSetupError) return { code: error.code, message: error.message, retryable: error.retryable };
  if (error instanceof z.ZodError) {
    return { code: "handler_validation", message: "La entrada o salida del ejecutor local no es válida.", retryable: false };
  }
  if (!(error instanceof Error)) return { code: "handler_failed", message: "El ejecutor local informó de un error.", retryable: true };
  const { code, timeoutMs, setting } = error as { code?: unknown; timeoutMs?: unknown; setting?: unknown };
  if (error.name === "StyleReferenceError" && typeof code === "string" && "retryable" in error) {
    return { code, message: error.message, retryable: error.retryable === true };
  }
  if (error.name === "PathIntakeError") return { code: "path_intake", message: error.message, retryable: false };
  // A file made here failed its own checks: running it again gives the same result.
  if (code === "qa_failed") return { code: "qa_failed", message: error.message.slice(0, 2000), retryable: false };
  if (code === "media_timeout") {
    // The same device and limit would run out of time again: the person raises the limit and tries again.
    const seconds = typeof timeoutMs === "number" ? " en " + Math.ceil(timeoutMs / 1000) + " s" : "";
    const settings = typeof setting === "string" && MEDIA_TIMEOUT_SETTINGS.includes(setting) ? setting : MEDIA_TIMEOUT_SETTINGS.join(" o ");
    return {
      code: "media_timeout",
      message: `El equipo enlazado no terminó de analizar el vídeo${seconds}. Amplía ${settings} en ese equipo y vuelve a intentarlo.`,
      retryable: false,
    };
  }
  if (error.name === "UnsupportedLocalJobError") return { code: "handler_missing", message: "Falta un ejecutor local para " + jobType + ".", retryable: false };
  return { code: "handler_failed", message: "El ejecutor local informó de un error.", retryable: true };
}

async function executeClaim(client: Client, job: Job, handler: RunJob, options: {
  workspaceDir?: string; signal: AbortSignal;
}) {
  const claim = { params: { jobId: job.id }, headers: { "X-Job-Attempt": String(job.attempts) } };
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, options.signal]);
  let updated = Date.now();
  let progress = job.progress;
  let label = job.progressLabel;
  const heartbeats = (async () => {
    while (!signal.aborted) {
      await delay(15_000, undefined, { signal }).catch(() => undefined);
      if (signal.aborted) return;
      try {
        await client("jobProgress", { ...claim, body: { progress, label }, signal });
        updated = Date.now();
      } catch (error) {
        if ((error instanceof ApiClientError && [401, 403, 404, 409].includes(error.status))
          || Date.now() - updated > (leaseSeconds - 20) * 1000) controller.abort();
      }
    }
  })();

  let outcome: unknown;
  let failure: { code: string; message: string; retryable: boolean } | undefined;
  let cleanupSources: WorkerDeps["cleanupSources"];
  try {
    const prepared = await prepareLocalJob(client, job, {
      workspaceDir: options.workspaceDir, signal,
      onProgress(value, message) {
        if (Number.isFinite(value)) progress = Math.max(0, Math.min(1, value));
        if (message) label = message.slice(0, 300);
      },
    });
    cleanupSources = prepared.deps.cleanupSources;
    const engine = async () => {
      const core = await workspaceModule("@mos/core", "packages/core");
      const getEngine = core?.getEngine as (() => Promise<MediaEngine>) | undefined;
      if (!getEngine) throw new JobSetupError("engine_missing", "Falta el motor de render de @mos/core.");
      return getEngine();
    };
    if (job.type === "import_version") {
      let outDir: string | undefined;
      const imported = await handler(prepared.job, {
        ...prepared.deps, engine: await engine(),
        getVersionSource: async (claimed) => {
          const source = await prepared.deps.getVersionSource!(claimed);
          outDir = source.outDir;
          return source;
        },
      });
      if (!outDir || !imported || typeof imported !== "object" || typeof (imported as { ok?: unknown }).ok !== "boolean") {
        throw new JobSetupError("handler_result_invalid", "El ejecutor local no procesó el vídeo subido.");
      }
      label = "Subiendo el vídeo";
      outcome = await publishImport(client, job, {
        workspaceDir: prepared.deps.workspaceDir, outDir, imported: imported as ImportedVersion, signal,
      });
    } else if (job.type === "render_preview" || job.type === "render_final") {
      const result = await handler(prepared.job, { ...prepared.deps, engine: await engine() });
      const normalized = normalizeRenderResult(prepared.job, prepared.deps, result);
      label = "Subiendo el render";
      const deliverable = await uploadRender(client, {
        businessId: job.businessId, workspaceDir: prepared.deps.workspaceDir, job, signal,
        deliverable: normalized.deliverable, posterPath: normalized.posterPath,
      }).catch((error: unknown) => {
        const status = error instanceof ApiClientError ? " (" + error.code + ")" : "";
        throw new JobSetupError("upload_failed", "No se pudo subir el render" + status + ".", true);
      });
      outcome = { ...normalized, deliverable };
    } else if (job.type === "build_website") {
      outcome = await handler(prepared.job, {
        ...prepared.deps,
        uploadWebsite: (archive, sizeBytes) => uploadWebsite(client, job, prepared.deps.workspaceDir, archive, sizeBytes, signal)
          .catch(() => { throw new JobSetupError("upload_failed", "No se pudo subir el ZIP del sitio web.", true); }),
      });
    } else if (job.type === "import_path") {
      outcome = await handler(prepared.job, {
        ...prepared.deps,
        uploadIntakeDerivative: (assetId, kind, path) => uploadIntakeDerivative(client, job, prepared.deps.workspaceDir, assetId, kind, path, signal),
      });
    } else {
      outcome = await handler(prepared.job, prepared.deps);
    }
  } catch (error) {
    failure = jobFailure(error, job.type);
  } finally {
    await cleanupSources?.().catch(() => console.error(job.id, "No se pudieron eliminar las copias temporales de los originales."));
  }
  const active = !signal.aborted;
  controller.abort();
  await heartbeats;
  if (!active) return;

  if (failure || outcome === undefined) {
    const error = failure ?? { code: "handler_result_missing", message: "El ejecutor local no devolvió un resultado.", retryable: false };
    await client("jobFail", { ...claim, body: { error } });
    console.error(job.id, error.code, error.message);
    return;
  }
  if (!outcome || typeof outcome !== "object" || Array.isArray(outcome)) {
    await client("jobFail", { ...claim, body: { error: {
      code: "handler_result_invalid", message: "El resultado del ejecutor local no es válido.", retryable: false,
    } } });
    return;
  }
  const output = outcome as Outcome;
  const structured = output.status === "completed";
  const status = "completed";
  const result = structured ? output.result : outcome;
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const saved = await client("jobComplete", { ...claim, body: { status, result }, signal: options.signal });
        console.log(saved.id, saved.status);
        break;
      } catch (error) {
        if (attempt === 3 || !(error instanceof ApiClientError) || (error.status !== 0 && error.status < 500)) throw error;
        await delay(attempt * 500, undefined, { signal: options.signal });
      }
    }
  } catch (error) {
    if (!(error instanceof ApiClientError) || !["validation_error", "qa_failed", "stale_revision", "final_exists"].includes(error.code)) throw error;
    await client("jobFail", { ...claim, body: { error: { code: error.code, message: error.message, retryable: false } } });
    console.error(job.id, error.code, error.message);
  }
}

export async function workerLoop(client: Client, options: {
  deviceId: string; businessId?: string; workspaceDir?: string; types?: string[]; once?: boolean;
}) {
  const types = options.types?.map((type) => LocalWorkerJobType.parse(type)) ?? LocalWorkerJobType.options;
  const mod = await workspaceModule("@mos/worker-local", "workers/local");
  const handler = typeof mod?.runJob === "function" ? mod.runJob as RunJob : undefined;
  if (!handler) throw new Error("Falta @mos/worker-local o su exportación runJob.");
  const stop = new AbortController();
  const halt = () => stop.abort();
  process.on("SIGINT", halt);
  process.on("SIGTERM", halt);
  let lastReportAt = 0;
  let cachedCapabilities = await detectDeviceCapabilities();
  let cachedMetadata = await detectDeviceMetadata({ workspaceDir: options.workspaceDir, businessId: options.businessId });
  const reportIntervalMs = 15 * 60_000;
  try {
    while (!stop.signal.aborted) {
      try {
        const now = Date.now();
        let capabilities = undefined;
        let metadata = undefined;
        if (!lastReportAt || now - lastReportAt >= reportIntervalMs) {
          if (lastReportAt) {
            cachedCapabilities = await detectDeviceCapabilities();
            cachedMetadata = await detectDeviceMetadata({ workspaceDir: options.workspaceDir, businessId: options.businessId });
          }
          capabilities = cachedCapabilities;
          metadata = cachedMetadata;
        }
        const { job } = await client("workerClaim", {
          body: { deviceId: options.deviceId, types, leaseSeconds, capabilities, metadata }, signal: stop.signal,
        });
        if (capabilities || metadata) lastReportAt = now;
        if (job) await executeClaim(client, job, handler, { ...options, signal: stop.signal });
        if (!job && !options.once) await delay(2500, undefined, { signal: stop.signal }).catch(() => undefined);
      } catch (error) {
        if (stop.signal.aborted) break;
        if (options.once || !(error instanceof ApiClientError) || [400, 401, 403].includes(error.status)) throw error;
        console.error(error.code, error.message);
        await delay(2500, undefined, { signal: stop.signal }).catch(() => undefined);
      }
      if (options.once) break;
    }
  } finally {
    process.off("SIGINT", halt);
    process.off("SIGTERM", halt);
  }
}
