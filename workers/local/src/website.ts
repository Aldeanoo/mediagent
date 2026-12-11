import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { ZipFile } from "yazl";
import { MAX_UPLOAD_BYTES, WebsiteBuildResult, WebsiteJobInput, websiteArchive, type Job } from "@mos/schemas";
import { generateSite } from "@mos/website";
import { Workspace } from "@mos/workspace";
import type { LocalWorkerDeps } from "./index.ts";

async function zipDist(directory: string, target: string, signal?: AbortSignal) {
  const files = await readdir(directory, { recursive: true, withFileTypes: true });
  const zip = new ZipFile();
  for (const file of files) {
    if (file.isFile()) {
      const path = join(file.parentPath, file.name);
      zip.addFile(path, relative(directory, path).split(sep).join("/"));
    }
  }
  const file = createWriteStream(target, { flags: "wx" });
  const output = pipeline(zip.outputStream, file, { signal });
  zip.on("error", (error) => file.destroy(error));
  zip.end();
  await output;
}

export async function buildWebsite(job: Job, deps: LocalWorkerDeps): Promise<WebsiteBuildResult> {
  const { signal, onProgress, uploadWebsite } = deps;
  const wsDir = await realpath(deps.workspaceDir);
  const { settings } = WebsiteJobInput.parse(job.input);
  const ws = await Workspace.open(job.businessId, join(wsDir, ".."));
  if (relative(wsDir, await realpath(ws.dir)) || (await ws.business()).id !== job.businessId) {
    throw new Error("El espacio local no corresponde al negocio de este trabajo.");
  }
  const { business, preferences } = await ws.bundle();
  const options = settings ?? { ...business.website, ...preferences.website };
  const websiteDir = ws.p("website");
  await mkdir(websiteDir, { recursive: true });
  if (relative(websiteDir, await realpath(websiteDir))) {
    throw new Error("La carpeta del sitio apunta fuera de su ruta de trabajo.");
  }
  const project = await mkdtemp(join(websiteDir, job.id + "-"));
  onProgress?.(.1, "Generando sitio Astro");
  const generated = await generateSite({
    workspaceDir: wsDir, businessSlug: ws.slug, outDir: project,
    options: {
      siteUrl: options.siteUrl, themeVariant: options.themeVariant, locale: options.locale,
      menuItems: options.menu?.map((item) => ({ ...item, pricePending: !item.price })),
    },
  });
  signal?.throwIfAborted();
  onProgress?.(.8, "Empaquetando el sitio");
  const archive = join(project, websiteArchive(job.attempts));
  await zipDist(generated.distDir, archive, signal);
  const zipSizeBytes = (await stat(archive)).size;
  let zipLocation: WebsiteBuildResult["zipLocation"] = "local";
  if (uploadWebsite && zipSizeBytes <= MAX_UPLOAD_BYTES) {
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
}
