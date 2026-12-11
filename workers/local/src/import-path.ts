import { basename, dirname, join, relative } from "node:path";
import { importFiles, inspectSourceFolder, previewSourceFolder, validateLocalSource } from "@mos/core";
import { mediaEngine } from "@mos/media-engine";
import { PathIntakeJobInput, type IntakeDerivative, type Job } from "@mos/schemas";
import { Workspace } from "@mos/workspace";
import type { LocalWorkerDeps } from "./index.ts";

export class PathIntakeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PathIntakeError";
  }
}

export async function importPath(job: Job, deps: LocalWorkerDeps) {
  const input = PathIntakeJobInput.parse(job.input);
  const { signal, onProgress, engine = mediaEngine } = deps;
  const scan = await inspectSourceFolder(input.path, input.recursive, signal)
    .catch((error: Error) => { throw new PathIntakeError(error.name === "WorkspaceError" ? error.message : "No se pudo leer la carpeta."); });
  if (input.phase === "preview") return previewSourceFolder(scan, signal, onProgress);
  const { directory: dir, manifest } = scan;
  const files = scan.entries.map(({ file }) => file);
  if (manifest !== input.manifest) throw new PathIntakeError("La carpeta cambió. Solicita otra vista previa antes de importar.");
  if (!files.length) throw new PathIntakeError("La carpeta no contiene archivos multimedia compatibles.");
  const ws = await Workspace.open(job.businessId, dirname(deps.workspaceDir));
  if (relative(ws.dir, deps.workspaceDir)) throw new PathIntakeError("No se encontró el espacio local del negocio.");
  await ws.addSource(dir);
  const { imported, skipped } = await importFiles(ws, files, (progress, label) => onProgress?.(progress * .75, label),
    { engine, signal, validatePath: true });
  if (!imported.length) throw new PathIntakeError("No se pudo indexar ningún archivo compatible de esta carpeta.");

  const assets = [];
  let warnings = 0;
  const inventory = join(deps.workspaceDir, "inventory");
  for (const [index, asset] of imported.entries()) {
    signal?.throwIfAborted();
    const { originalPath, analysis: _analysis, derived, objectKey: _key, ...metadata } = asset;
    const sizes: Partial<Record<IntakeDerivative, number>> = {};
    if (originalPath && ["video", "live-photo-motion"].includes(asset.kind)) {
      await validateLocalSource(originalPath, "file");
      const save = async (field: keyof typeof derived, kind: IntakeDerivative, path: string) => {
        const localPath = relative(deps.workspaceDir, path);
        await ws.updateAsset(asset.id, (current) => ({ ...current, derived: { ...current.derived, [field]: localPath } }));
        try {
          const size = await deps.uploadIntakeDerivative?.(asset.id, kind, localPath);
          if (size) sizes[kind] = size;
        } catch { signal?.throwIfAborted(); warnings++; }
      };
      if (input.proxies) {
        try {
          const out = await engine.makeProxy(asset, join(inventory, "proxies"));
          await save("proxyPath", "proxy.mp4", out.proxyPath);
          await save("posterPath", "poster.jpg", out.posterPath);
        } catch { signal?.throwIfAborted(); warnings++; }
      }
      if (input.contactSheets) {
        try {
          const out = await engine.makeContactSheet(asset, join(inventory, "contact-sheets", asset.id + ".jpg"));
          await save("contactSheetPath", "contact-sheet.jpg", out.path);
        } catch { signal?.throwIfAborted(); warnings++; }
      }
    }
    assets.push({ ...metadata, location: "local", derivatives: sizes });
    onProgress?.(.75 + .25 * (index + 1) / imported.length, "Actualizando el inventario");
  }
  return { label: basename(dir).slice(0, 255), assets, skipped: skipped.length, warnings };
}
