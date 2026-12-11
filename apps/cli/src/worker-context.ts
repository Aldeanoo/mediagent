import { realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { ContentId, Deliverable, EditPlan, Job, RevisionId, newId,
  type MediaAsset, type RenderContext, type SourceFolder, type Transcript,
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

export async function prepareLocalJob(client: Client, job: Job, options: {
  workspaceDir?: string; signal: AbortSignal; onProgress: WorkerDeps["onProgress"];
}): Promise<{ job: Job; deps: WorkerDeps }> {
  const workspace = await localWorkspace(job, options.workspaceDir);
  const workspaceDir = await realpath(workspace.dir);
  const getAsset = async (id: string) => {
    const asset = await workspace.asset(id);
    if (asset.id !== id || asset.businessId !== job.businessId || !asset.originalPath) {
      throw new JobSetupError("original_missing", "El original del recurso no está disponible en este equipo.");
    }
    const originalPath = await realpath(asset.originalPath);
    const roots = await Promise.all((await workspace.sources()).map((source) => realpath(source.path).catch(() => undefined)));
    if (!roots.some((directory) => directory !== undefined && isInside(directory, originalPath))) {
      throw new JobSetupError("source_not_authorized", "El original está fuera de las carpetas de origen autorizadas.");
    }
    return { ...asset, originalPath };
  };
  const deps: WorkerDeps = { ...options, workspaceDir, getAsset };
  await assertOutputLocation(workspaceDir, join(workspaceDir, "inventory"));
  if (job.type !== "render_preview" && job.type !== "render_final") return { job, deps };

  const { contentId, revisionId } = z.object({ contentId: ContentId, revisionId: RevisionId }).parse(job.input);
  const [{ content, revisions }, { preferences }] = await Promise.all([
    client("getContent", { params: { contentId }, signal: options.signal }),
    client("getBusiness", { params: { businessId: job.businessId }, signal: options.signal }),
  ]);
  const revision = revisions.find(({ id }) => id === revisionId);
  if (content.businessId !== job.businessId || !revision || content.currentRevisionId !== revision.id
    || (job.type === "render_final" && content.approvedRevisionId !== revision.id)) {
    throw new JobSetupError("stale_revision", "El trabajo corresponde a una revisión que ya cambió.");
  }
  const plan = EditPlan.safeParse(revision.editPlan ?? job.input.plan);
  if (!plan.success) throw new JobSetupError("plan_missing", "La revisión no tiene un plan de edición válido.");
  // Keep the staging path short for FFmpeg libraries that still use MAX_PATH on Windows.
  const outDir = join(workspaceDir, "jobs", job.id, String(job.attempts));
  await assertOutputLocation(workspaceDir, outDir);
  const closingCardPath = plan.data.closingCard.enabled
    ? await optionalLocalFile(workspaceDir, preferences.editing.closingCard.assetPath)
    : undefined;
  const musicPath = plan.data.music?.source === "local"
    ? await optionalLocalFile(workspaceDir, plan.data.music.trackRef)
    : undefined;
  deps.getRenderContext = async () => ({
    workspaceDir, outDir, getAsset, getTranscript: (id) => workspace.transcript(id), editing: preferences.editing,
    closingCardPath, musicPath, onProgress: options.onProgress, signal: options.signal,
  });
  return { job: { ...job, input: { ...job.input, plan: plan.data } }, deps };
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
