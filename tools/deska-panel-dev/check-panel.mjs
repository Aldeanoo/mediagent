import { lstat, readdir, readFile } from "node:fs/promises";
import { extname, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateManifest } from "./validate-manifest.mjs";

const defaultPanelDir = fileURLToPath(new URL("../../apps/deska-panel/", import.meta.url));

/**
 * Exact package rules extracted from Deska desktop app (`app.asar`:
 * `PACKAGE_FILE_TYPES`, `PACKAGE_CODE_TYPES`, `PACKAGE_LIMITS`, `checkPackageEntries`).
 */
export const DESKA_ALLOWED_EXTENSIONS = new Set([
  ".html",
  ".js",
  ".mjs",
  ".css",
  ".json",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".woff2",
  ".md",
  ".txt",
  ".mp3",
  ".ogg",
  ".wav",
  ".m4a",
  ".mp4",
  ".webm",
]);

export const DESKA_CODE_EXTENSIONS = new Set([
  ".html",
  ".js",
  ".mjs",
  ".css",
  ".json",
  ".svg",
]);

export const DESKA_PACKAGE_LIMITS = {
  maxFiles: 10_000,
  maxPathLength: 200,
  maxManifestBytes: 64 * 1024,
  maxCodeBytes: 20 * 1024 * 1024,
  maxUnpackedBytes: 2 * 1024 * 1024 * 1024,
};

const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(\..*)?$/i;
const UNSAFE_PATH_CHARS = /[\u0000-\u001f:*?"<>|\\]/;

const DISALLOWED_DIRS = new Set([
  "node_modules",
  "dev",
  "__MACOSX",
  "__deska",
  ".git",
]);

const DISALLOWED_FILENAMES = new Set([
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "tsconfig.json",
]);

const DISALLOWED_FILE_PATTERNS = [
  { pattern: /\.(test|spec)\.[^/]+$/i, reason: "test file (archivo de pruebas)" },
  { pattern: /\.map$/i, reason: "source map (mapa de código)" },
  { pattern: /^(vitest|playwright|eslint|prettier|jest)\.config\.[^/]+$/i, reason: "dev config file (configuración de desarrollo)" },
];

function isSafeSegment(segment) {
  if (!segment || segment === "." || segment === "..") return false;
  if (UNSAFE_PATH_CHARS.test(segment)) return false;
  if (segment.endsWith(".") || segment.endsWith(" ")) return false;
  return !WINDOWS_RESERVED_NAME.test(segment);
}

function toPosixRelative(rootDir, absPath) {
  return relative(rootDir, absPath).split("\\").join("/");
}

function isExternalOrVirtualRef(ref) {
  const trimmed = ref.trim();
  return (
    !trimmed ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("/__deska/") ||
    /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(trimmed)
  );
}

function normalizeRefPath(fromRelPosix, rawRef) {
  const cleanRef = rawRef.split(/[?#]/, 1)[0].trim();
  if (!cleanRef) return null;
  const fromDir = posix.dirname(fromRelPosix);
  const joined = cleanRef.startsWith("/")
    ? posix.normalize(cleanRef.slice(1))
    : posix.normalize(fromDir === "." ? cleanRef : `${fromDir}/${cleanRef}`);
  return joined;
}

async function collectEntries(rootDir) {
  const files = [];
  const errors = [];

  async function walk(currentDir) {
    const entries = await readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = resolve(currentDir, entry.name);
      const relPosix = toPosixRelative(rootDir, fullPath);
      const segments = relPosix.split("/");

      if (entry.name.startsWith(".")) {
        errors.push(`${relPosix}: dotfile/dotdir is not allowed in panel package (archivo oculto no permitido).`);
        continue;
      }

      if (entry.isDirectory()) {
        if (DISALLOWED_DIRS.has(entry.name)) {
          errors.push(`${relPosix}/: disallowed directory in panel package (carpeta de desarrollo/sistema no permitida).`);
          continue;
        }
        if (!isSafeSegment(entry.name)) {
          errors.push(`${relPosix}/: unsafe directory name.`);
          continue;
        }
        await walk(fullPath);
        continue;
      }

      const stat = await lstat(fullPath);
      if (!stat.isFile()) {
        errors.push(`${relPosix}: links and special files are refused by Deska (enlaces o archivos especiales no permitidos).`);
        continue;
      }

      if (relPosix.length > DESKA_PACKAGE_LIMITS.maxPathLength || !segments.every(isSafeSegment)) {
        errors.push(`${relPosix}: path is not allowed in a Deska package.`);
      }

      files.push({ relPosix, fullPath, size: stat.size });
    }
  }

  await walk(rootDir);
  files.sort((a, b) => a.relPosix.localeCompare(b.relPosix));
  return { files, errors };
}

function extractHtmlReferences(html) {
  const refs = [];
  const patterns = [
    /<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi,
    /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi,
    /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi,
  ];
  for (const regex of patterns) {
    for (const match of html.matchAll(regex)) {
      refs.push(match[1]);
    }
  }
  return refs;
}

function extractCssReferences(css) {
  const refs = [];
  for (const match of css.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)/gi)) {
    refs.push(match[1] ?? match[2] ?? match[3]);
  }
  return refs;
}

function extractJsReferences(js) {
  const refs = [];
  const patterns = [
    /\b(?:import|export)\s+(?:[^"'()]*?\s+from\s+)?["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const regex of patterns) {
    for (const match of js.matchAll(regex)) {
      refs.push(match[1]);
    }
  }
  return refs;
}

export async function checkPanel(panelDir = defaultPanelDir, options = {}) {
  const { releaseOnly = false } = options;
  const resolvedDir = resolve(panelDir);
  const errors = [];

  const rootStat = await lstat(resolvedDir).catch(() => null);
  if (!rootStat || !rootStat.isDirectory()) {
    throw new Error(`Panel directory not found (carpeta del panel no encontrada): ${resolvedDir}`);
  }

  const { files, errors: walkErrors } = await collectEntries(resolvedDir);
  errors.push(...walkErrors);

  if (files.length > DESKA_PACKAGE_LIMITS.maxFiles) {
    errors.push(`Package has ${files.length} files; Deska limit is ${DESKA_PACKAGE_LIMITS.maxFiles}.`);
  }

  let totalBytes = 0;
  let codeBytes = 0;
  const fileMap = new Map();

  for (const file of files) {
    fileMap.set(file.relPosix, file);
    totalBytes += file.size;

    const baseName = posix.basename(file.relPosix);
    const lowerName = baseName.toLowerCase();
    const ext = extname(lowerName);

    if (DISALLOWED_FILENAMES.has(lowerName)) {
      errors.push(`${file.relPosix}: package-manager/dev file is not allowed in panel package (archivo de desarrollo no permitido).`);
      continue;
    }

    const patternHit = DISALLOWED_FILE_PATTERNS.find(({ pattern }) => pattern.test(baseName));
    if (patternHit) {
      errors.push(`${file.relPosix}: ${patternHit.reason} is not allowed in panel package.`);
      continue;
    }

    if (releaseOnly && ext === ".md") {
      errors.push(`${file.relPosix}: Markdown docs must be excluded from the runtime release folder (archivo .md excluido en release).`);
      continue;
    }

    if (!DESKA_ALLOWED_EXTENSIONS.has(ext)) {
      errors.push(`${file.relPosix}: extension "${ext || "(none)"}" is not allowed in a Deska package (tipo de archivo no permitido).`);
      continue;
    }

    if (DESKA_CODE_EXTENSIONS.has(ext)) {
      codeBytes += file.size;
    }
  }

  if (totalBytes > DESKA_PACKAGE_LIMITS.maxUnpackedBytes) {
    errors.push(`Unpacked size ${(totalBytes / (1024 * 1024)).toFixed(2)} MB exceeds Deska limit of 2048 MB.`);
  }
  if (codeBytes > DESKA_PACKAGE_LIMITS.maxCodeBytes) {
    errors.push(`Code size ${(codeBytes / (1024 * 1024)).toFixed(2)} MB exceeds Deska limit of 20 MB.`);
  }

  const manifestFile = fileMap.get("panel.json");
  if (!manifestFile) {
    errors.push("panel.json is missing from the package root (falta panel.json en la raíz).");
  } else if (manifestFile.size > DESKA_PACKAGE_LIMITS.maxManifestBytes) {
    errors.push(`panel.json is ${manifestFile.size} bytes; Deska limit is ${DESKA_PACKAGE_LIMITS.maxManifestBytes} bytes.`);
  }

  let manifestResult = null;
  if (manifestFile) {
    try {
      manifestResult = validateManifest(resolvedDir);
    } catch (error) {
      errors.push(`Manifest validation failed (error en panel.json): ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const verifiedRefs = new Set();
  const visitedFiles = new Set();

  async function verifyReference(fromRel, rawRef) {
    if (isExternalOrVirtualRef(rawRef)) return;
    const targetRel = normalizeRefPath(fromRel, rawRef);
    if (!targetRel || targetRel.startsWith("..")) {
      errors.push(`${fromRel}: reference "${rawRef}" escapes the panel folder.`);
      return;
    }
    if (!fileMap.has(targetRel)) {
      errors.push(`${fromRel}: referenced file "${targetRel}" does not exist in the panel folder (archivo referenciado inexistente).`);
      return;
    }
    verifiedRefs.add(targetRel);
    await inspectFileRefs(targetRel);
  }

  async function inspectFileRefs(relPosix) {
    if (visitedFiles.has(relPosix)) return;
    visitedFiles.add(relPosix);

    const entry = fileMap.get(relPosix);
    if (!entry) return;
    const ext = extname(relPosix).toLowerCase();

    if (ext === ".html") {
      const content = await readFile(entry.fullPath, "utf8");
      for (const ref of extractHtmlReferences(content)) {
        await verifyReference(relPosix, ref);
      }
    } else if (ext === ".css") {
      const content = await readFile(entry.fullPath, "utf8");
      for (const ref of extractCssReferences(content)) {
        await verifyReference(relPosix, ref);
      }
    } else if (ext === ".js" || ext === ".mjs") {
      const content = await readFile(entry.fullPath, "utf8");
      for (const ref of extractJsReferences(content)) {
        if (ref.startsWith("./") || ref.startsWith("../")) {
          await verifyReference(relPosix, ref);
        }
      }
    }
  }

  if (manifestResult?.manifest) {
    const manifest = manifestResult.manifest;
    const manifestRefs = [manifest.contributes?.panel?.entry];
    if (manifest.contributes?.extras?.view) manifestRefs.push(manifest.contributes.extras.view);
    if (manifest.icon) manifestRefs.push(manifest.icon);

    for (const ref of manifestRefs.filter(Boolean)) {
      await verifyReference("panel.json", ref);
    }
  }

  if (errors.length > 0) {
    const summary = [
      `Panel check FAILED / Validación del panel FALLIDA (${resolvedDir}):`,
      ...errors.map((err) => `  - ${err}`),
    ].join("\n");
    throw new Error(summary);
  }

  return {
    panelDir: resolvedDir,
    releaseOnly,
    manifest: manifestResult.manifest,
    actionCount: manifestResult.actionCount,
    fileCount: files.length,
    files: files.map((f) => f.relPosix),
    verifiedRefCount: verifiedRefs.size,
    codeBytes,
    totalBytes,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const releaseOnly = args.includes("--release");
  const targetArg = args.find((arg) => !arg.startsWith("--"));
  const targetDir = targetArg ? resolve(targetArg) : defaultPanelDir;

  try {
    const result = await checkPanel(targetDir, { releaseOnly });
    const modeLabel = result.releaseOnly ? "release (solo runtime)" : "source (cargable en Deska)";
    console.log(
      `Panel OK [${modeLabel}]: ${result.manifest.id}@${result.manifest.version} · ` +
        `${result.actionCount} acciones validadas · ${result.fileCount} archivos · ` +
        `${result.verifiedRefCount} referencias verificadas · ` +
        `${(result.codeBytes / 1024).toFixed(1)} KB código / ${(result.totalBytes / 1024).toFixed(1)} KB total (${result.panelDir})`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
