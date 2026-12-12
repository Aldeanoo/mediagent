import { isAbsolute, join, relative, sep } from "node:path";
import { z } from "zod";
import { rm } from "node:fs/promises";
import { withDiskLock } from "@mos/workspace";
import { analyzeReference, mediaEngine, referenceDirectory } from "@mos/media-engine";
import {
  ImportVersionJobInput,
  AssetId, EditPlan, Job, type IntakeDerivative, type MediaAsset, type MediaEngine, type ProgressFn, type RenderContext,
} from "@mos/schemas";

export interface LocalWorkerDeps {
  workspaceDir: string;
  getAsset(assetId: string): Promise<MediaAsset>;
  getRenderContext?(job: Job): Promise<RenderContext>;
  /** `import_version`: the downloaded upload and the empty folder of the attempt, both inside the workspace */
  getVersionSource?(job: Job): Promise<{ sourcePath: string; outDir: string }>;
  uploadWebsite?(archive: string, sizeBytes: number): Promise<void>;
  uploadIntakeDerivative?(assetId: string, kind: IntakeDerivative, path: string): Promise<number | undefined>;
  fetchReferenceUpload?: (destination: string, signal: AbortSignal) => Promise<void>;
  onProgress?: ProgressFn;
  signal?: AbortSignal;
  engine?: MediaEngine;
}

const assetInput = z.object({ assetId: AssetId });
const sheetInput = assetInput.extend({ frames: z.number().int().min(1).max(100).optional() });
const transcriptionInput = assetInput.extend({ language: z.string().min(1).optional(), model: z.string().min(1).optional() });
const photoInput = assetInput.extend({ aspect: z.enum(["4:5", "1:1", "9:16", "original"]).default("original") });
const renderInput = z.object({ plan: EditPlan });

const inside = (directory: string, path: string) => {
  const rest = relative(directory, path);
  return Boolean(rest) && rest !== ".." && !rest.startsWith(".." + sep) && !isAbsolute(rest);
};

export class UnsupportedLocalJobError extends Error {
  constructor(public readonly type: Job["type"]) {
    super("El trabajador local no ejecuta el tipo de tarea " + type + ".");
    this.name = "UnsupportedLocalJobError";
  }
}

export async function runJob(input: Job, deps: LocalWorkerDeps) {
  const job = Job.parse(input);
  const { workspaceDir, onProgress, signal, engine = mediaEngine } = deps;
  if (!isAbsolute(workspaceDir)) throw new Error("Se requiere una ruta absoluta para el espacio de trabajo.");
  signal?.throwIfAborted();

  const loadAsset = async (id: string, resolveAsset = deps.getAsset) => {
    const asset = await resolveAsset(id);
    if (asset.id !== id || asset.businessId !== job.businessId) {
      throw new Error("El recurso no pertenece a esta tarea: " + id);
    }
    return asset;
  };
  const inventory = join(workspaceDir, "inventory");

  switch (job.type) {
    case "analyze_reference":
      return withDiskLock(join(workspaceDir, ".references.sqlite"), () => analyzeReference(workspaceDir, job.input,
        { signal, onProgress, fetchUpload: deps.fetchReferenceUpload }));
    case "delete_reference": {
      const directory = referenceDirectory(workspaceDir, String(job.input.referenceId));
      return withDiskLock(join(workspaceDir, ".references.sqlite"), async () => {
        await rm(directory, { recursive: true, force: true });
        return { deleted: true };
      });
    }
    case "analytics_public_sync": {
      const { collectPublicAnalytics } = await import("./public-analytics.ts");
      return collectPublicAnalytics(job, deps);
    }
    case "import_path": {
      const { importPath } = await import("./import-path.ts");
      return importPath(job, deps);
    }
    case "build_website": {
      const { buildWebsite } = await import("./website.ts");
      return buildWebsite(job, deps);
    }
    case "proxy": {
      const { assetId } = assetInput.parse(job.input);
      return engine.makeProxy(await loadAsset(assetId), join(inventory, "proxies"), onProgress);
    }
    case "contact_sheet": {
      const { assetId, frames } = sheetInput.parse(job.input);
      onProgress?.(0, "Creando hoja de contacto");
      const result = await engine.makeContactSheet(await loadAsset(assetId), join(inventory, "contact-sheets", assetId + ".jpg"), { frames });
      onProgress?.(1, "Hoja de contacto lista");
      return result;
    }
    case "transcribe": {
      const { assetId, language, model } = transcriptionInput.parse(job.input);
      const result = await engine.transcribe(await loadAsset(assetId), { language, model }, onProgress);
      signal?.throwIfAborted();
      return { transcript: { ...result, createdAt: new Date().toISOString() } };
    }
    case "render_preview":
    case "render_final": {
      const { plan } = renderInput.parse(job.input);
      const provided = await deps.getRenderContext?.(job);
      if (!provided || relative(workspaceDir, provided.workspaceDir) !== "") {
        throw new Error("Falta el contexto de la revisión en el espacio de trabajo de la tarea.");
      }
      const report = onProgress ?? provided.onProgress;
      const signals = [signal, provided.signal].filter((value): value is AbortSignal => Boolean(value));
      const ctx: RenderContext = {
        ...provided,
        getAsset: (id) => loadAsset(id, provided.getAsset.bind(provided)),
        signal: signals.length ? AbortSignal.any(signals) : undefined,
        onProgress: report && ((progress, label) => report(progress * .9, label)),
      };
      const kind = job.type === "render_preview" ? "preview" : "final";
      const result = await engine.render(plan, kind, ctx);
      report?.(.9, "Verificando el vídeo");
      const qa = await engine.verify(result.outputPath, plan, ctx);
      report?.(1, "Verificación terminada");
      return { ...result, deliverable: { ...result.deliverable, qa } };
    }
    case "import_version": {
      // Checks every frame, converts only HEVC/HDR/other formats and makes the 720p preview. A blocked file produces
      // nothing and comes back with `ok: false`; the caller publishes or refuses it.
      const provided = await deps.getVersionSource?.(job);
      if (!provided || [provided.sourcePath, provided.outDir].some((path) => !isAbsolute(path) || !inside(workspaceDir, path))) {
        throw new Error("Falta el vídeo subido dentro del espacio de trabajo de la tarea.");
      }
      const { maxFinalBytes } = ImportVersionJobInput.parse(job.input);
      return engine.importVersion(provided.sourcePath, provided.outDir, { onProgress, signal, maxFinalBytes });
    }
    case "photo_enhance": {
      const { assetId, aspect } = photoInput.parse(job.input);
      onProgress?.(0, "Mejorando foto");
      const result = await engine.enhancePhoto(await loadAsset(assetId), join(inventory, "enhanced", assetId + ".jpg"), { aspect });
      onProgress?.(1, "Foto lista");
      return result;
    }
    default:
      throw new UnsupportedLocalJobError(job.type);
  }
}

export type LocalJobResult = Awaited<ReturnType<typeof runJob>>;
