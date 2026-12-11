import { createHash } from "node:crypto";
import { lstat, readdir } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Job } from "@mos/schemas";
import { WorkspaceError, withLock, type Workspace } from "@mos/workspace";
import { LocalWebsiteBuildResult, WebsiteBuildInput } from "../../website/src/types.ts";

export { WebsiteBuildInput };

function isWithin(parent: string, child: string) {
  const path = relative(parent, child);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

async function websiteOutput(ws: Workspace, outDir?: string) {
  const root = ws.p("website");
  const projectDir = resolve(ws.dir, outDir ?? "website");
  if (!isWithin(root, projectDir)) {
    throw new WorkspaceError("path_escape", "La salida de la web debe estar dentro de la carpeta website del negocio.");
  }
  const reserved = new Set(["src", "public", "dist", ".astro", "node_modules"]);
  if (relative(root, projectDir).split(sep).some((part) => reserved.has(part.toLowerCase()))) {
    throw new WorkspaceError("invalid", "Elige una carpeta separada para el sitio web.");
  }
  let directory = ws.dir;
  for (const part of relative(ws.dir, projectDir).split(sep)) {
    directory = join(directory, part);
    const info = await lstat(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (info && !info.isDirectory()) throw new WorkspaceError("invalid", "La ruta de salida no es una carpeta local.");
  }
  return projectDir;
}

async function checkWritableProject(ws: Workspace, projectDir: string) {
  if ((await ws.sources()).some(({ path }) => isWithin(path, projectDir) || isWithin(projectDir, path))) {
    throw new WorkspaceError("path_escape", "La salida del sitio web se superpone con una carpeta de originales.");
  }
  const entries = await readdir(projectDir, { withFileTypes: true, recursive: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return [];
  });
  if (entries.some((entry) => entry.isSymbolicLink())) {
    throw new WorkspaceError("invalid", "La carpeta de salida del sitio web contiene enlaces simbólicos.");
  }
}

export async function queueWebsiteBuild(ws: Workspace, input: WebsiteBuildInput): Promise<Job> {
  const parsed = WebsiteBuildInput.parse(input);
  const outDir = await websiteOutput(ws, parsed.outDir);
  const normalized = { ...parsed, outDir };
  const hash = createHash("sha256").update(JSON.stringify(normalized)).digest("hex").slice(0, 16);
  return withLock(`website-queue:${ws.dir}`, async () => {
    const jobs = (await ws.jobs()).filter((job) => job.type === "build_website" && job.compute === "local");
    const prior = jobs.findLast((job) => job.idempotencyKey.startsWith(`build_website:${job.businessId}:${hash}:`));
    if (prior && (prior.status === "queued" || prior.status === "processing")) return prior;
    const business = await ws.business();
    const { job } = await ws.createJob({
      type: "build_website",
      input: normalized,
      idempotencyKey: `build_website:${business.id}:${hash}:${prior?.id ?? "first"}`,
    });
    return job;
  });
}

export async function buildWebsite(
  ws: Workspace, job: Job, progress: (value: number, label?: string) => void,
): Promise<LocalWebsiteBuildResult> {
  const { outDir, ...options } = WebsiteBuildInput.parse(job.input);
  const project = await websiteOutput(ws, outDir);
  await checkWritableProject(ws, project);
  const { generateSite } = await import("../../website/src/generator.ts");
  progress(0.1, "Generando sitio web");
  const { projectDir, distDir, pages, sizeBytes, warnings } = await generateSite({
    workspaceDir: ws.dir, businessSlug: ws.slug, outDir: project, options,
  });
  const previewPath = join(distDir, "index.html");
  const result: LocalWebsiteBuildResult = { projectDir, distDir, pages, sizeBytes, warnings, previewPath, builtAt: new Date().toISOString() };
  progress(0.85, "Capturando el sitio web");
  try {
    const { captureWebsite } = await import("../../website/src/screenshot.ts");
    const screenshotPath = join(projectDir, `${job.id}-poster.jpg`);
    await captureWebsite(distDir, screenshotPath, { width: 1440, height: 1000 });
    result.screenshotPath = screenshotPath;
  } catch {
    warnings.push("El sitio está listo. No se pudo obtener la captura de Chromium para el panel.");
  }
  return LocalWebsiteBuildResult.parse(result);
}

export async function websitePreviewDirectory(ws: Workspace): Promise<string> {
  const builds = (await ws.jobs()).filter((job) => job.type === "build_website" && job.status === "completed");
  for (const job of builds.reverse()) {
    const dir = job.result?.distDir;
    const project = typeof job.result?.projectDir === "string" ? job.result.projectDir : undefined;
    if (!project || dir !== join(project, "dist")) continue;
    if (await websiteOutput(ws, project).catch(() => null) && await hasWebsiteIndex(dir)) return dir;
  }
  const dir = ws.p("website", "dist");
  if (!await websiteOutput(ws).catch(() => null) || !await hasWebsiteIndex(dir)) {
    throw new WorkspaceError("not_found", "Genera el sitio web antes de abrir la vista previa.");
  }
  return dir;
}

async function hasWebsiteIndex(directory: string) {
  return (await lstat(directory).catch(() => null))?.isDirectory() &&
    (await lstat(join(directory, "index.html")).catch(() => null))?.isFile();
}

export async function startWebsitePreview(distDir: string, port: number) {
  const { previewSite } = await import("../../website/src/preview.ts");
  return previewSite({ distDir, port });
}
