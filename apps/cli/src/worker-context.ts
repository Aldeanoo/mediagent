import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, realpath, rename, rm } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ApiClientError } from "@mos/sync";
import { AnalyzeReferenceInput, StyleReferenceId, Deliverable, EditPlan, ImportVersionJobInput, Job, RenderJobInput, RevisionId, newId,
  MAX_UPLOAD_BYTES, type ContentItem, type IntakeDerivative, type MediaAsset, type RenderContext, type Revision, type SourceFolder, type Transcript,
} from "@mos/schemas";
import type { createApiClient } from "@mos/sync";
import { z } from "zod";
import { root } from "./config.ts";
import { workspaceModule } from "./modules.ts";

type Client = ReturnType<typeof createApiClient>;
interface LocalWorkspace {
  dir: string;
  asset(id: string): Promise<MediaAsset>;
  sources(): Promise<SourceFolder[]>;
  transcript(id: string): Promise<Transcript | null>;
}

export interface WorkerDeps {
  workspaceDir: string;
  signal: AbortSignal;
  onProgress(progress: number, label?: string): void;
  getAsset(assetId: string): Promise<MediaAsset>;
  getRenderContext?: (job: Job) => Promise<RenderContext>;
  /** `import_version`: downloads the uploaded video into the attempt folder, checking its size and SHA-256 */
  getVersionSource?: (job: Job) => Promise<{ sourcePath: string; outDir: string }>;
  uploadWebsite?: (archive: string, sizeBytes: number) => Promise<void>;
  uploadIntakeDerivative?: (assetId: string, kind: IntakeDerivative, path: string) => Promise<number | undefined>;
  fetchReferenceUpload?: (destination: string, signal: AbortSignal) => Promise<void>;
  cleanupSources?: () => Promise<void>;
}

export class JobSetupError extends Error {
  constructor(public readonly code: string, message: string, public readonly retryable = false) { super(message); }
}

const isInside = (directory: string, file: string) => {
  const path = relative(directory, file);
  return path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
};

async function assertOutputLocation(workspaceDir: string, output: string) {
  if (!isInside(workspaceDir, output)) throw new JobSetupError("invalid_path", "La salida queda fuera del espacio de trabajo.");
  for (let parent = output; parent !== workspaceDir; parent = dirname(parent)) {
    try {
      if (!isInside(workspaceDir, await realpath(parent))) {
        throw new JobSetupError("invalid_path", "La salida apunta fuera del espacio de trabajo.");
      }
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}

async function optionalLocalFile(directory: string, path: string | undefined) {
  if (!path) return undefined;
  const local = resolve(directory, path);
  if (!isInside(directory, local)) throw new JobSetupError("invalid_path", "El archivo de marca debe estar dentro del espacio de trabajo.");
  const canonical = await realpath(local);
  if (!isInside(directory, canonical)) throw new JobSetupError("invalid_path", "El archivo de marca debe estar dentro del espacio de trabajo.");
  return canonical;
}

async function localWorkspace(job: Job, workspaceDir?: string) {
  const mod = await workspaceModule("@mos/workspace", "packages/workspace");
  const Workspace = mod?.Workspace as { open?: (ref: string, root: string) => Promise<LocalWorkspace> } | undefined;
  if (typeof Workspace?.open !== "function") throw new JobSetupError("workspace_missing", "Falta @mos/workspace en este equipo.");
  try {
    const directory = workspaceDir ? resolve(workspaceDir) : resolve(root, process.env.MOS_WORKSPACES_DIR || "workspaces");
    return await Workspace.open(job.businessId, directory);
  } catch {
    throw new JobSetupError("workspace_missing", "El negocio todavía no tiene un espacio local. Sincronízalo en este equipo.");
  }
}

/** Downloads `url` to `destination` with exactly `sizeBytes` bytes of that SHA-256, or nothing. */
async function downloadVerified(url: string, destination: string, expected: { sizeBytes: number; sha256: string }, options: {
  signal: AbortSignal; timeoutMs: number; what: string;
}) {
  const temporary = destination + "." + randomUUID() + ".part";
  const invalid = () => new JobSetupError("invalid_remote_source", options.what + " remoto no coincide con su tamaño o SHA-256.");
  const response = await fetch(url, { signal: AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs)]), redirect: "error" })
    .catch(() => undefined);
  if (!response?.ok || !response.body) {
    await response?.body?.cancel();
    throw new JobSetupError("source_download_failed", "No se pudo descargar " + options.what.toLowerCase() + " remoto.", true);
  }
  let size = 0;
  const hash = createHash("sha256");
  const measure = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (size > expected.sizeBytes) return done(invalid());
      hash.update(chunk);
      done(null, chunk);
    },
  });
  try {
    await pipeline(response.body, measure, createWriteStream(temporary, { flags: "wx", mode: 0o600 }), { signal: options.signal });
    if (size !== expected.sizeBytes || hash.digest("hex") !== expected.sha256) throw invalid();
    await rename(temporary, destination);
    return destination;
  } finally {
    await rm(temporary, { force: true });
  }
}

async function downloadSource(asset: MediaAsset, url: string, directory: string, signal: AbortSignal) {
  const suffix = extname(asset.fileName).toLowerCase();
  if (!/^\.[a-z0-9]{1,6}$/.test(suffix) || asset.sizeBytes <= 0 || asset.sizeBytes > MAX_UPLOAD_BYTES) {
    throw new JobSetupError("invalid_remote_source", "Los metadatos del original remoto no son válidos.");
  }
  const originalPath = await downloadVerified(url, join(directory, asset.id + suffix), asset, { signal, timeoutMs: 90_000, what: "El original" });
  return { ...asset, originalPath };
}

export async function prepareLocalJob(client: Client, job: Job, options: {
  workspaceDir?: string; signal: AbortSignal; onProgress: WorkerDeps["onProgress"];
}): Promise<{ job: Job; deps: WorkerDeps }> {
  const workspace = await localWorkspace(job, options.workspaceDir);
  const workspaceDir = await realpath(workspace.dir);
  const cache = new Map<string, Promise<MediaAsset>>();
  const outDir = join(workspaceDir, "jobs", job.id, String(job.attempts));
  const sourceDir = join(outDir, "sources");
  let sourceDirectory: Promise<void> | undefined;
  const loadAsset = async (id: string, localPath: string | undefined) => {
    const remote = await client("workerAssetSource", {
      params: { jobId: job.id, assetId: id }, headers: { "X-Job-Attempt": String(job.attempts) }, signal: options.signal,
    }).catch((error: unknown) => {
      if (error instanceof ApiClientError && error.status === 404) return undefined;
      throw error;
    });
    if (remote?.source.location !== "remote") {
      if (localPath) throw new JobSetupError("source_not_authorized", "El original está fuera de las carpetas de origen autorizadas.");
      throw new JobSetupError("original_missing", "El original del recurso no está disponible en este equipo.");
    }
    if (remote.asset.id !== id || remote.asset.businessId !== job.businessId) {
      throw new JobSetupError("invalid_remote_source", "El original remoto no pertenece a este negocio.");
    }
    await ensureSourceDir();
    return downloadSource(remote.asset, remote.source.url, sourceDir, options.signal);
  };
  const getAsset = async (id: string) => {
    const asset = await workspace.asset(id).catch(() => undefined);
    if (asset && (asset.id !== id || asset.businessId !== job.businessId)) {
      throw new JobSetupError("invalid_source", "El recurso no pertenece a este negocio.");
    }
    const localPath = asset?.originalPath && await realpath(asset.originalPath).catch(() => undefined);
    if (localPath && asset) {
      const roots = await Promise.all((await workspace.sources()).map((source) => realpath(source.path).catch(() => undefined)));
      if (roots.some((directory) => directory !== undefined && isInside(directory, localPath))) return { ...asset, originalPath: localPath };
    }
    const existing = cache.get(id);
    if (existing) return existing;
    const pending = loadAsset(id, localPath);
    cache.set(id, pending);
    return pending;
  };
  const deps: WorkerDeps = { ...options, workspaceDir, getAsset, cleanupSources: async () => {
    if (!sourceDirectory) return;
    await Promise.allSettled(cache.values());
    await sourceDirectory;
    if (await realpath(sourceDir) === sourceDir) await rm(sourceDir, { recursive: true, force: true });
  } };
  await assertOutputLocation(workspaceDir, join(workspaceDir, "inventory"));
  const ensureSourceDir = () => sourceDirectory ??= (async () => {
    await assertOutputLocation(workspaceDir, sourceDir);
    await mkdir(sourceDir, { recursive: true });
    if (await realpath(sourceDir) !== sourceDir) {
      throw new JobSetupError("invalid_path", "Las copias de trabajo deben quedar en la carpeta del intento.");
    }
  })();
  if (job.type === "analyze_reference" || job.type === "delete_reference") {
    const referenceId = StyleReferenceId.parse(job.input.referenceId);
    await assertOutputLocation(workspaceDir, join(workspaceDir, "references", referenceId));
    if (job.type === "analyze_reference") {
      const { source } = AnalyzeReferenceInput.parse(job.input);
      const signed = await client("workerReferenceSource", {
        params: { jobId: job.id }, headers: { "X-Job-Attempt": String(job.attempts) }, signal: options.signal,
      });
      if (source.kind === "upload") {
        if (signed.location !== "remote" || !signed.url) throw new JobSetupError("reference_download", "El vídeo subido no está disponible.", true);
        const url = signed.url;
        const engine = await workspaceModule("@mos/media-engine", "packages/media-engine");
        const download = engine?.downloadReferenceUpload as ((url: string, destination: string, bytes: number, sha256: string, signal: AbortSignal) => Promise<void>) | undefined;
        if (!download) throw new JobSetupError("engine_missing", "Falta el motor de análisis de referencias.");
        deps.fetchReferenceUpload = (destination, signal) => download(url, destination, source.sizeBytes, source.sha256, signal);
      }
    }
    return { job, deps };
  }
  if (job.type === "import_version") {
    const input = ImportVersionJobInput.safeParse(job.input);
    if (!input.success || input.data.source.location !== "remote") {
      throw new JobSetupError("invalid_job_input", "La tarea no identifica un vídeo subido válido.");
    }
    const { sizeBytes, sha256, fileName } = input.data;
    deps.getVersionSource = async () => {
      const { source } = await client("workerVersionSource", {
        params: { jobId: job.id }, headers: { "X-Job-Attempt": String(job.attempts) }, signal: options.signal,
      });
      if (source.location !== "remote") throw new JobSetupError("original_missing", "El vídeo subido ya no está en el almacenamiento.");
      await ensureSourceDir();
      const suffix = extname(fileName).toLowerCase();
      const destination = join(sourceDir, "upload" + (/^\.[a-z0-9]{1,6}$/.test(suffix) ? suffix : ".mp4"));
      // Up to 500 MB: a slow link needs more than the minute and a half of an original.
      const sourcePath = await downloadVerified(source.url, destination, { sizeBytes, sha256 }, {
        signal: options.signal, timeoutMs: 20 * 60_000, what: "El vídeo subido",
      });
      return { sourcePath, outDir };
    };
    return { job, deps };
  }
  if (job.type !== "render_preview" && job.type !== "render_final") return { job, deps };

  const input = RenderJobInput.safeParse(job.input);
  if (!input.success) throw new JobSetupError("invalid_job_input", "La tarea de render no identifica una versión válida.");
  const [{ content, revisions }, { preferences }] = await Promise.all([
    client("getContent", { params: { contentId: input.data.contentId }, signal: options.signal }),
    client("getBusiness", { params: { businessId: job.businessId }, signal: options.signal }),
  ]);
  const plan = renderPlan(job, input.data, content, revisions.find(({ id }) => id === input.data.revisionId));
  // Keep the staging path short for FFmpeg libraries that still use MAX_PATH on Windows.
  await assertOutputLocation(workspaceDir, outDir);
  const closingCardPath = plan.closingCard.enabled
    ? await optionalLocalFile(workspaceDir, preferences.editing.closingCard.assetPath)
    : undefined;
  const musicPath = plan.music?.source === "local"
    ? await optionalLocalFile(workspaceDir, plan.music.trackRef)
    : undefined;
  deps.getRenderContext = async () => ({
    workspaceDir, outDir, getAsset, getTranscript: (id) => workspace.transcript(id), editing: preferences.editing,
    closingCardPath, musicPath, onProgress: options.onProgress, signal: options.signal,
  });
  return { job: { ...job, input: { ...job.input, plan } }, deps };
}

/**
 * The plan to render, once the version is still the one the job was asked for. A preview renders the current
 * version, never one in use or waiting to be; a rework renders the plan it carries. An HQ render may belong to any
 * version: the API checks at completion that its plan did not change.
 */
export function renderPlan(job: Job, input: RenderJobInput, content: ContentItem, revision: Revision | undefined): EditPlan {
  const stale = () => new JobSetupError("stale_revision", "El trabajo corresponde a una versión que ya cambió.");
  if (content.businessId !== job.businessId || !revision || revision.contentId !== content.id) throw stale();
  if (job.type === "render_preview" && (content.currentRevisionId !== revision.id || content.inUseRevisionId === revision.id
    || content.pendingUseRevisionId === revision.id || (input.mode === "replace" && revision.preview?.id !== input.replacesPreviewId))) {
    throw stale();
  }
  const plan = EditPlan.safeParse(input.mode === "replace" ? input.plan : revision.editPlan ?? input.plan);
  if (!plan.success) throw new JobSetupError("plan_missing", "La versión no tiene un plan de edición válido.");
  return plan.data;
}

export function normalizeRenderResult(job: Job, deps: WorkerDeps, result: unknown) {
  const revisionId = RevisionId.parse(job.input.revisionId);
  const fields = z.object({
    deliverable: Deliverable.omit({ id: true, revisionId: true, createdAt: true }),
    posterPath: z.string().optional(), storyboardPaths: z.array(z.string()).max(10).optional(),
  }).parse(result);
  const fromWorkspace = (path: string) => {
    if (isAbsolute(path) && !isInside(deps.workspaceDir, path)) {
      throw new JobSetupError("invalid_path", "El ejecutor devolvió un archivo fuera del espacio de trabajo.");
    }
    const target = resolve(deps.workspaceDir, path);
    if (!isInside(deps.workspaceDir, target)) throw new JobSetupError("invalid_path", "El entregable no está dentro del espacio de trabajo.");
    return relative(deps.workspaceDir, target).split(sep).join("/");
  };
  return {
    deliverable: Deliverable.parse({
      ...fields.deliverable, id: newId("deliverable"), revisionId, createdAt: new Date().toISOString(),
      path: fields.deliverable.path && fromWorkspace(fields.deliverable.path),
    }),
    posterPath: fields.posterPath && fromWorkspace(fields.posterPath),
    storyboardPaths: fields.storyboardPaths?.map(fromWorkspace),
  };
}
