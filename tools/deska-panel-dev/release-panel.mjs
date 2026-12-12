import { copyFile, mkdir, readdir, rm, stat } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkPanel, DESKA_ALLOWED_EXTENSIONS } from "./check-panel.mjs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const sourceDir = join(repoRoot, "apps", "deska-panel");
const releaseDir = join(repoRoot, "extension", "deska-panel");

const EXCLUDED_DIRS = new Set(["dev", "node_modules", "__MACOSX", "__deska"]);
const EXCLUDED_EXTENSIONS = new Set([".md", ".map"]);
const MAX_MEDIA_BYTES = 18 * 1024 * 1024;
const EXCLUDED_FILES = new Set([
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "tsconfig.json",
]);

function isRuntimeFile(name) {
  const lower = name.toLowerCase();
  if (lower.startsWith(".")) return false;
  if (EXCLUDED_FILES.has(lower)) return false;
  if (/\.(test|spec)\.[^/]+$/i.test(lower)) return false;
  const ext = extname(lower);
  if (EXCLUDED_EXTENSIONS.has(ext)) return false;
  return DESKA_ALLOWED_EXTENSIONS.has(ext);
}

async function copyRuntimeTree(fromDir, toDir) {
  await mkdir(toDir, { recursive: true });
  const entries = await readdir(fromDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const srcPath = join(fromDir, entry.name);
    const dstPath = join(toDir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      await copyRuntimeTree(srcPath, dstPath);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!isRuntimeFile(entry.name)) continue;
    await copyFile(srcPath, dstPath);
  }
}

async function getTreeBytes(dir) {
  let bytes = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) bytes += await getTreeBytes(path);
    else if (entry.isFile()) bytes += (await stat(path)).size;
  }
  return bytes;
}

const mediaDir = join(sourceDir, "media");
try {
  const mediaBytes = await getTreeBytes(mediaDir);
  if (mediaBytes > MAX_MEDIA_BYTES) {
    throw new Error(`Panel media is ${(mediaBytes / (1024 * 1024)).toFixed(1)} MB; the documented media budget is 18 MB.`);
  }
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

// Clean release output and copy only runtime files.
await rm(releaseDir, { recursive: true, force: true });
await copyRuntimeTree(sourceDir, releaseDir);

// Validate the released folder strictly (runtime-only, no .md/dev/dotfiles).
const result = await checkPanel(releaseDir, { releaseOnly: true });
const absoluteReleaseDir = resolve(releaseDir);

console.log("");
console.log("Panel comunitario de Marketing OS empaquetado y listo para cargar en Deska:");
console.log(`  ID:                  ${result.manifest.id}`);
console.log(`  Versión:             ${result.manifest.version}`);
console.log(`  Acciones validadas:  ${result.actionCount}`);
console.log(`  Archivos runtime:    ${result.fileCount}`);
console.log(`  Tamaño total:        ${(result.totalBytes / 1024).toFixed(1)} KB`);
console.log(`  Carpeta (release):   ${absoluteReleaseDir}`);
console.log("");
console.log("Carga en Deska: Marketplace → Yours → My panels → Create a panel → Load a folder y selecciona la carpeta anterior.");
