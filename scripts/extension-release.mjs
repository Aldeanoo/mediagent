import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const extPkgDir = join(repoRoot, "apps", "browser-extension");
const distDir = join(extPkgDir, "dist");
const pkgZipPath = join(extPkgDir, "marketing-os-browser-extension.zip");

const releaseRoot = join(repoRoot, "extension");
const unpackedDir = join(releaseRoot, "marketing-os");
const releaseZipPath = join(releaseRoot, "marketing-os-extension.zip");

function runNodeScript(scriptPath) {
  execFileSync(process.execPath, [scriptPath], {
    cwd: extPkgDir,
    stdio: "inherit",
  });
}

function extensionIdFromPublicKey(keyBase64) {
  const der = Buffer.from(keyBase64, "base64");
  const hex = createHash("sha256").update(der).digest("hex").slice(0, 32);
  return [...hex].map((ch) => String.fromCharCode(97 + Number.parseInt(ch, 16))).join("");
}

runNodeScript(join(extPkgDir, "scripts", "build.mjs"));
runNodeScript(join(extPkgDir, "scripts", "zip.mjs"));

await rm(unpackedDir, { recursive: true, force: true });
await mkdir(unpackedDir, { recursive: true });
await cp(distDir, unpackedDir, { recursive: true });
await cp(pkgZipPath, releaseZipPath);

const manifestPath = join(unpackedDir, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
if (!manifest.key || typeof manifest.key !== "string") {
  throw new Error("manifest.json no contiene la clave pública 'key' para el ID fijo.");
}

const extensionId = extensionIdFromPublicKey(manifest.key);
const absoluteUnpacked = resolve(unpackedDir);
const absoluteZip = resolve(releaseZipPath);

console.log("");
console.log("Extensión Marketing OS compilada y lista para cargar:");
console.log(`  Versión:             ${manifest.version}`);
console.log(`  ID fijo:             ${extensionId}`);
console.log(`  Carpeta (unpacked):  ${absoluteUnpacked}`);
console.log(`  Archivo ZIP:         ${absoluteZip}`);
console.log("");
console.log("Carga descomprimida en chrome://extensions o edge://extensions seleccionando la carpeta anterior.");
