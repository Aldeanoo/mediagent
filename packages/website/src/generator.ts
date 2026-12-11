import { cp, mkdir, mkdtemp, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build as astroBuild } from "astro";
import type { Revision } from "@mos/schemas";
import { Workspace } from "@mos/workspace";
import { buildSiteModel } from "./mapper.ts";
import { prepareWebsiteMedia } from "./media.ts";
import { deriveBrandTheme, renderThemeCss } from "./theme.ts";
import type { GenerateSiteInput, GenerateSiteResult } from "./types.ts";

const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_TEMPLATE_DIR = resolve(PACKAGE_DIR, "..", "..", "templates", "website");

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function openWorkspace(workspaceDir: string, businessSlug: string): Promise<Workspace> {
  const absDir = resolve(workspaceDir);
  if (await exists(join(absDir, "business.json"))) {
    return Workspace.open(basename(absDir), dirname(absDir));
  }
  return Workspace.open(businessSlug, absDir);
}

async function copyTemplate(templateDir: string, outDir: string): Promise<void> {
  await mkdir(outDir, { recursive: true });
  const skipNames = new Set(["node_modules", ".astro", "dist"]);
  await cp(templateDir, outDir, {
    recursive: true,
    force: true,
    filter: (src) => {
      const rel = relative(templateDir, src);
      if (!rel) return true;
      const top = rel.split(/[\\/]/)[0];
      return !top || !skipNames.has(top);
    },
  });
}

async function collectDistStats(distDir: string): Promise<{ pages: string[]; sizeBytes: number }> {
  const pages: string[] = [];
  let sizeBytes = 0;

  async function walk(dir: string): Promise<void> {
    if (!(await exists(dir))) return;
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        const st = await stat(full);
        sizeBytes += st.size;
        if (entry.name.endsWith(".html")) {
          const rel = relative(distDir, full).replace(/\\/g, "/");
          if (rel === "index.html") pages.push("/");
          else if (rel.endsWith("/index.html")) pages.push(`/${rel.slice(0, -"/index.html".length)}`);
          else pages.push(`/${rel}`);
        }
      }
    }
  }

  await walk(distDir);
  pages.sort();
  return { pages, sizeBytes };
}

/**
 * Generates an Astro static website from a Marketing OS business workspace
 * and builds it locally with `astro build`.
 */
export async function generateSite(input: GenerateSiteInput): Promise<GenerateSiteResult> {
  const { workspaceDir, businessSlug } = input;
  const ws = await openWorkspace(workspaceDir, businessSlug);
  const projectDir = resolve(input.outDir ?? ws.p("website"));
  const distDir = join(projectDir, "dist");

  const [bundle, assets, contents, calendar] = await Promise.all([
    ws.bundle(),
    ws.assets(),
    ws.contents(),
    ws.calendar(),
  ]);
  const websiteSettings = input.options?.websiteSettings ?? { ...bundle.business.website, ...bundle.preferences.website };
  const options = { ...input.options, websiteSettings };

  let strategy: string | undefined;
  try {
    strategy = await ws.strategy();
  } catch {
    strategy = undefined;
  }

  const revisionsByContent: Record<string, Revision[]> = {};
  for (const content of contents) {
    revisionsByContent[content.id] = await ws.revisions(content.id);
  }

  // Copy template and clean previous generated artifacts
  await copyTemplate(DEFAULT_TEMPLATE_DIR, projectDir);
  const publicMediaDir = join(projectDir, "public", "media");
  await rm(publicMediaDir, { recursive: true, force: true });
  await mkdir(publicMediaDir, { recursive: true });

  const theme = deriveBrandTheme(bundle.brand, bundle.business, options.themeVariant ?? websiteSettings.themeVariant);
  const media = await prepareWebsiteMedia({
    ws,
    business: bundle.business,
    brand: bundle.brand,
    preferences: bundle.preferences,
    theme,
    contents,
    revisionsByContent,
    assets,
    calendar,
    publicMediaDir,
    options,
  });

  const site = buildSiteModel({
    business: bundle.business,
    brand: bundle.brand,
    preferences: bundle.preferences,
    strategy,
    contents,
    revisionsByContent,
    calendar,
    media,
    options,
  });

  await mkdir(join(projectDir, "src", "data"), { recursive: true });
  await mkdir(join(projectDir, "src", "styles"), { recursive: true });
  await writeFile(join(projectDir, "src", "data", "site.json"), JSON.stringify(site, null, 2) + "\n", "utf8");
  await writeFile(join(projectDir, "src", "styles", "theme.css"), renderThemeCss(site.theme), "utf8");

  if (!options?.skipBuild) {
    const astroResolvePlugin = {
      name: "mos-resolve-astro-from-package",
      enforce: "pre" as const,
      resolveId(source: string) {
        if (source === "astro" || source.startsWith("astro/")) {
          try {
            return fileURLToPath(import.meta.resolve(source));
          } catch {
            return null;
          }
        }
        return null;
      },
    };
    const stage = await mkdtemp(join(projectDir, ".website-build-"));
    const built = join(stage, "dist");
    const previous = join(stage, "previous");
    let recoverPrevious = false;
    try {
      await astroBuild({
        root: projectDir,
        outDir: built,
        logLevel: options?.verbose ? "info" : "error",
        vite: { plugins: [astroResolvePlugin] },
      });
      if (await exists(distDir)) {
        await rename(distDir, previous);
        recoverPrevious = true;
      }
      await rename(built, distDir);
      recoverPrevious = false;
    } finally {
      if (recoverPrevious) await rename(previous, distDir);
      await rm(stage, { recursive: true, force: true });
    }
  }

  const { pages, sizeBytes } = options?.skipBuild ? { pages: [], sizeBytes: 0 } : await collectDistStats(distDir);

  return {
    projectDir,
    distDir,
    pages,
    sizeBytes,
    warnings: site.warnings,
    site,
  };
}
