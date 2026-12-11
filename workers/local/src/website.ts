import { createWriteStream } from "node:fs";
import { lstat, mkdir, mkdtemp, readdir, realpath, rename, rm, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { ZipFile } from "yazl";
import { MAX_UPLOAD_BYTES, WebsiteBuildResult, WebsiteJobInput, WebsiteSettings, websiteArchive, type Job } from "@mos/schemas";
import { generateSite, WEBSITE_PROJECT_ENTRIES } from "@mos/website";
import { Workspace } from "@mos/workspace";
import type { LocalWorkerDeps } from "./index.ts";

async function archiveProject(project: string, target: string, signal?: AbortSignal) {
  const files: string[] = [];
  async function collect(path: string) {
    signal?.throwIfAborted();
    const entry = await lstat(path);
    if (entry.isFile()) files.push(relative(project, path).split(sep).join("/"));
    else if (entry.isDirectory()) {
      for (const name of await readdir(path)) await collect(join(path, name));
    } else {
      throw new Error("Entrada no válida en el proyecto Astro.");
    }
  }
  for (const name of WEBSITE_PROJECT_ENTRIES) await collect(join(project, name));

  const partial = target + ".partial";
  const zip = new ZipFile();
  const file = createWriteStream(partial, { flags: "wx" });
  const output = pipeline(zip.outputStream, file, { signal });
  zip.on("error", (error) => file.destroy(error));
  const mtime = new Date(2000, 0, 1);
  try {
    for (const path of files.sort()) {
      zip.addFile(join(project, path), path, { mtime, mode: 0o100644, forceDosTimestamp: true });
    }
    zip.end();
    await output;
    signal?.throwIfAborted();
    await rename(partial, target);
  } catch (error) {
    file.destroy();
    await output.catch(() => undefined);
    throw error;
  }
}

export async function buildWebsite(job: Job, deps: LocalWorkerDeps): Promise<WebsiteBuildResult> {
  const { signal, onProgress, uploadWebsite } = deps;
  signal?.throwIfAborted();
  const wsDir = await realpath(deps.workspaceDir);
  const { settings } = WebsiteJobInput.parse(job.input);
  const ws = await Workspace.open(job.businessId, join(wsDir, ".."));
  if (relative(wsDir, await realpath(ws.dir)) || (await ws.business()).id !== job.businessId) {
    throw new Error("El espacio local no corresponde al negocio de este trabajo.");
  }
  const { business, preferences } = await ws.bundle();
  const options = settings ?? WebsiteSettings.parse({ ...business.website, ...preferences.website });
  const websiteDir = ws.p("website");
  await mkdir(websiteDir, { recursive: true });
  if (relative(websiteDir, await realpath(websiteDir))) {
    throw new Error("La carpeta del sitio apunta fuera de su ruta de trabajo.");
  }
  const project = await mkdtemp(join(websiteDir, job.id + "-"));
  try {
    onProgress?.(.1, "Generando sitio Astro");
    const generated = await generateSite({
      workspaceDir: wsDir, businessSlug: ws.slug, outDir: project, signal,
      options: { websiteSettings: options },
    });
    signal?.throwIfAborted();
    onProgress?.(.8, "Empaquetando el sitio");
    const archive = join(project, websiteArchive(job.attempts));
    await archiveProject(generated.projectDir, archive, signal);
    const zipSizeBytes = (await stat(archive)).size;
    let zipLocation: WebsiteBuildResult["zipLocation"] = "local";
    if (uploadWebsite && zipSizeBytes <= MAX_UPLOAD_BYTES) {
      signal?.throwIfAborted();
      onProgress?.(.9, "Subiendo el ZIP del sitio web");
      await uploadWebsite(archive, zipSizeBytes);
      zipLocation = "remote";
    }
    signal?.throwIfAborted();
    onProgress?.(1, "Sitio web listo");
    return WebsiteBuildResult.parse({
      projectDir: relative(wsDir, generated.projectDir).split(sep).join("/"),
      distDir: relative(wsDir, generated.distDir).split(sep).join("/"),
      pages: generated.pages, sizeBytes: generated.sizeBytes, warnings: generated.warnings,
      builtAt: new Date().toISOString(), zipSizeBytes, zipLocation,
    });
  } catch (error) {
    await rm(project, { recursive: true, force: true, maxRetries: 3 });
    throw error;
  }
}
