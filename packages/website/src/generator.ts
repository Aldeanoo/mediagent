import { execFile } from "node:child_process";
import { cp, lstat, mkdir, mkdtemp, open, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Revision } from "@mos/schemas";
import { Workspace } from "@mos/workspace";
import { buildSiteModel } from "./mapper.ts";
import { prepareWebsiteMedia } from "./media.ts";
import { deriveBrandTheme, renderThemeCss } from "./theme.ts";
import type { GenerateSiteInput, GenerateSiteResult } from "./types.ts";

const run = promisify(execFile);
const PACKAGE_DIR = fileURLToPath(new URL("../", import.meta.url));
export const DEFAULT_TEMPLATE_DIR = resolve(PACKAGE_DIR, "..", "..", "templates", "website");
const TEMPLATE_ENTRIES = ["src", "astro.config.mjs", "tsconfig.json", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "README.md"];
export const WEBSITE_PROJECT_ENTRIES = [...TEMPLATE_ENTRIES, "public", "dist"] as const;

async function info(path: string) {
  return lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
}

async function openWorkspace(workspaceDir: string, businessSlug: string): Promise<Workspace> {
  const root = resolve(workspaceDir);
  if (await info(join(root, "business.json"))) return Workspace.open(basename(root), dirname(root));
  return Workspace.open(businessSlug, root);
}

async function outputDirectory(ws: Workspace, requested: string | undefined) {
  const root = ws.p("website");
  const target = resolve(requested ?? root);
  const local = relative(root, target);
  const parts = local ? local.split(sep) : [];
  const reserved = [...WEBSITE_PROJECT_ENTRIES, "node_modules"].map((name) => name.toLowerCase());
  if (isAbsolute(local) || parts.some((part) => part.startsWith(".") || reserved.includes(part.toLowerCase()))) {
    throw new Error("La salida debe estar dentro de una carpeta de sitio del negocio.");
  }
  let directory = await realpath(ws.dir);
  for (const part of ["website", ...parts]) {
    directory = join(directory, part);
    await mkdir(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
    if (!(await info(directory))?.isDirectory() || relative(directory, await realpath(directory))) {
      throw new Error("La carpeta del sitio apunta fuera de su ruta de trabajo.");
    }
  }
  return directory;
}

async function copyTemplate(stage: string) {
  for (const name of TEMPLATE_ENTRIES) {
    await cp(join(DEFAULT_TEMPLATE_DIR, name), join(stage, name), {
      recursive: true,
      filter: async (path) => {
        if (basename(path).startsWith(".") || basename(path) === "node_modules") return false;
        const entry = await lstat(path);
        if (!entry.isFile() && !entry.isDirectory()) throw new Error("Entrada no válida en la plantilla Astro.");
        return true;
      },
    });
  }
}

async function buildAstro(stage: string, signal?: AbortSignal, verbose?: boolean) {
  const runtime = join(stage, ".runtime");
  await mkdir(runtime);
  const env = {
    ASTRO_TELEMETRY_DISABLED: "1",
    HOME: runtime,
    USERPROFILE: runtime,
    APPDATA: runtime,
    LOCALAPPDATA: runtime,
    XDG_CONFIG_HOME: runtime,
    XDG_CACHE_HOME: runtime,
    TMPDIR: runtime,
    TEMP: runtime,
    TMP: runtime,
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.WINDIR,
  };
  try {
    const { stdout } = await run(process.execPath, [
      fileURLToPath(new URL("./build-astro.mjs", import.meta.url)), ...(verbose ? ["--verbose"] : []),
    ], { cwd: stage, env, signal, timeout: 120_000, windowsHide: true });
    if (verbose) console.info(stdout.trim());
  } catch {
    signal?.throwIfAborted();
    throw new Error("Astro no pudo compilar el sitio aislado.");
  }
}

async function collectDistStats(distDir: string): Promise<{ pages: string[]; sizeBytes: number }> {
  const entries = await readdir(distDir, { recursive: true, withFileTypes: true });
  const pages: string[] = [];
  let sizeBytes = 0;
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    if (!entry.isFile()) throw new Error("Entrada no válida en la salida de Astro.");
    const path = join(entry.parentPath, entry.name);
    sizeBytes += (await lstat(path)).size;
    const url = relative(distDir, path).split(sep).join("/");
    if (url === "index.html") pages.push("/");
    else if (url.endsWith("/index.html")) pages.push(`/${url.slice(0, -"index.html".length)}`);
    else if (url.endsWith(".html")) pages.push(`/${url}`);
  }
  if (!pages.includes("/")) throw new Error("Astro no generó la página de inicio.");
  return { pages: pages.sort(), sizeBytes };
}

async function replaceOutput(stage: string, project: string) {
  const backup = await mkdtemp(join(project, ".website-previous-"));
  const obsolete: string[] = [];
  const installed: string[] = [];
  try {
    for (const name of WEBSITE_PROJECT_ENTRIES) {
      if (await info(join(project, name))) {
        await rename(join(project, name), join(backup, name));
        obsolete.push(name);
      }
      if (await info(join(stage, name))) {
        await rename(join(stage, name), join(project, name));
        installed.push(name);
      }
    }
  } catch (error) {
    for (const name of installed) await rename(join(project, name), join(stage, name));
    for (const name of obsolete) await rename(join(backup, name), join(project, name));
    throw error;
  } finally {
    // Leave the backup available if rollback was interrupted.
    if (!(await readdir(backup)).length) await rm(backup, { recursive: true, force: true });
  }
  await rm(backup, { recursive: true, force: true, maxRetries: 3 });
}

/** Compile a standalone Astro project from the business profile and approved media. */
export async function generateSite(input: GenerateSiteInput): Promise<GenerateSiteResult> {
  const { signal } = input;
  signal?.throwIfAborted();
  const ws = await openWorkspace(input.workspaceDir, input.businessSlug);
  const projectDir = await outputDirectory(ws, input.outDir);
  const distDir = join(projectDir, "dist");
  const lockPath = join(projectDir, ".website-build.lock");
  const lock = await open(lockPath, "wx").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "EEXIST") throw new Error("Ya hay una compilación en esta carpeta del sitio.");
    throw error;
  });
  let stage: string | undefined;
  try {
    await lock.writeFile(String(process.pid));
    stage = await mkdtemp(join(await realpath(ws.p("website")), ".website-build-"));
    await copyTemplate(stage);
    const [bundle, contents, calendar] = await Promise.all([ws.bundle(), ws.contents(), ws.calendar()]);
    const { business, brand, preferences } = bundle;
    const websiteSettings = input.options?.websiteSettings ?? { ...business.website, ...preferences.website };
    const options = { ...input.options, websiteSettings };
    const theme = deriveBrandTheme(brand, business, options.themeVariant ?? websiteSettings.themeVariant);
    const candidates = contents.filter((content) => content.businessId === business.id && content.approvedRevisionId && content.status !== "rejected");
    const revisionsByContent: Record<string, Revision[]> = {};
    for (const content of candidates) {
      signal?.throwIfAborted();
      revisionsByContent[content.id] = await ws.revisions(content.id);
    }
    const media = await prepareWebsiteMedia({
      ws, business, brand, theme, options, signal, calendar,
      contents: candidates, revisionsByContent,
      publicMediaDir: join(stage, "public", "media"),
    });
    const site = buildSiteModel({ business, brand, preferences, media, options });
    const { generatedAt: _generatedAt, ...siteData } = site;
    await writeFile(join(stage, "src", "data", "site.json"), JSON.stringify(siteData, null, 2) + "\n", "utf8");
    await writeFile(join(stage, "src", "styles", "theme.css"), renderThemeCss(site.theme), "utf8");
    if (site.seo.canonicalUrl) {
      await writeFile(
        join(stage, "astro.config.mjs"),
        `/** @type {import('astro').AstroUserConfig} */\nexport default {\n  site: ${JSON.stringify(site.seo.canonicalUrl)},\n  output: "static",\n  compressHTML: true,\n  build: {\n    assets: "_assets",\n    inlineStylesheets: "always",\n  },\n};\n`,
        "utf8",
      );
    } else {
      await rm(join(stage, "src", "pages", "sitemap.xml.ts"), { force: true });
    }

    const built = join(stage, "dist");
    if (!options.skipBuild) await buildAstro(stage, signal, options.verbose);
    const stats = options.skipBuild ? { pages: [], sizeBytes: 0 } : await collectDistStats(built);
    signal?.throwIfAborted();
    await replaceOutput(stage, projectDir);
    return { projectDir, distDir, ...stats, warnings: site.warnings, site };
  } finally {
    try {
      if (stage) await rm(stage, { recursive: true, force: true, maxRetries: 3 });
    } finally {
      await lock.close();
      await rm(lockPath, { force: true });
    }
  }
}
