import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, realpath, rename, rm } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ApiClientError } from "@mos/sync";
import { Deliverable, EditPlan, Job, RenderJobInput, RevisionId, newId,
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
  uploadWebsite?: (archive: string, sizeBytes: number) => Promise<void>;
  uploadIntakeDerivative?: (assetId: string, kind: IntakeDerivative, path: string) => Promise<number | undefined>;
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

async function downloadSource(asset: MediaAsset, url: string, directory: string, signal: AbortSignal) {
  const suffix = extname(asset.fileName).toLowerCase();
  if (!/^\.[a-z0-9]{1,6}$/.test(suffix) || asset.sizeBytes <= 0 || asset.sizeBytes > MAX_UPLOAD_BYTES) {
    throw new JobSetupError("invalid_remote_source", "Los metadatos del original remoto no son válidos.");
  }
  const destination = join(directory, asset.id + suffix);
  const temporary = destination + "." + randomUUID() + ".part";
  const invalid = () => new JobSetupError("invalid_remote_source", "El original remoto no coincide con su tamaño o SHA-256.");
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]), redirect: "error" }).catch(() => undefined);
  if (!response?.ok || !response.body) {
    await response?.body?.cancel();
    throw new JobSetupError("source_download_failed", "No se pudo descargar el original remoto.", true);
  }
  let size = 0;
  const hash = createHash("sha256");
  const measure = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (size > asset.sizeBytes) return done(invalid());
      hash.update(chunk);
      done(null, chunk);
    },
  });
  try {
    await pipeline(response.body, measure, createWriteStream(temporary, { flags: "wx", mode: 0o600 }), { signal });
    if (size !== asset.sizeBytes || hash.digest("hex") !== asset.sha256) throw invalid();
    await rename(temporary, destination);
    return { ...asset, originalPath: destination };
  } finally {
    await rm(temporary, { force: true });
  }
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
    sourceDirectory ??= (async () => {
      await assertOutputLocation(workspaceDir, sourceDir);
      await mkdir(sourceDir, { recursive: true });
      if (await realpath(sourceDir) !== sourceDir) {
        throw new JobSetupError("invalid_path", "Las copias de trabajo deben quedar en la carpeta del intento.");
      }
    })();
    await sourceDirectory;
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
