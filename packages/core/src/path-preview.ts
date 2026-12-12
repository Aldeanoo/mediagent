import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { relative } from "node:path";
import { mediaFacts, readMedia } from "@mos/media-engine";
import { MAX_PATH_IMPORT_FILES, PathPreviewResult, type ProgressFn } from "@mos/schemas";
import { validateLocalSource } from "./local-source.ts";
import { cachedImportProbe, scanFolder } from "./ops.ts";
import type { Workspace } from "@mos/workspace";

export async function inspectSourceFolder(path: string, recursive: boolean, signal?: AbortSignal) {
  const directory = await validateLocalSource(path);
  const entries = [];
  for (const file of await scanFolder(directory, { recursive, limit: MAX_PATH_IMPORT_FILES, validatePath: true })) {
    signal?.throwIfAborted();
    await validateLocalSource(file, "file");
    const stat = await lstat(file);
    const name = relative(directory, file).split(/[\\/]/).join("/");
    entries.push({ file, name, sizeBytes: stat.size, mtime: stat.mtimeMs, ctime: stat.ctimeMs });
  }
  const manifest = createHash("sha256").update(JSON.stringify(entries.map(({ file: _file, ...entry }) => entry))).digest("hex");
  return { directory, entries, manifest };
}

export async function previewSourceFolder(scan: Awaited<ReturnType<typeof inspectSourceFolder>>, signal?: AbortSignal, onProgress?: ProgressFn, ws?: Workspace) {
  const files = [];
  for (const [index, { file, name, sizeBytes }] of scan.entries.entries()) {
    signal?.throwIfAborted();
    await validateLocalSource(file, "file");
    const cached = ws ? await cachedImportProbe(ws, file) : undefined;
    const durationSec = cached ? cached.durationSec : await readMedia(file, signal).then((data) => mediaFacts(data).durationSec).catch(() => undefined);
    signal?.throwIfAborted();
    files.push({ name, sizeBytes, durationSec });
    onProgress?.((index + 1) / scan.entries.length, "Leyendo metadatos de la carpeta");
  }
  return PathPreviewResult.parse({ manifest: scan.manifest, files });
}
