import { cp, mkdir, rm } from "node:fs/promises";
import { watch as watchFiles } from "node:fs";
import { fileURLToPath } from "node:url";
import { context } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = new URL("../dist/", import.meta.url);
const watch = process.argv.includes("--watch");
const outPath = fileURLToPath(out);
if (!outPath.startsWith(root) || outPath === root) throw new Error("Invalid extension output path");
if (!watch) await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

function copyPublic() {
  return Promise.all([
    cp(new URL("../manifest.json", import.meta.url), new URL("manifest.json", out)),
    cp(new URL("../public/", import.meta.url), out, { recursive: true }),
  ]);
}

const copyStatic = {
  name: "extension-static-files",
  setup(build) {
    build.onEnd(async (result) => {
      if (result.errors.length) return;
      await copyPublic();
    });
  },
};

const common = { absWorkingDir: root, bundle: true, target: "chrome120", logLevel: "info" };
const builds = await Promise.all([
  context({
    ...common,
    entryPoints: { worker: "src/worker.ts", popup: "src/ui/popup.ts", options: "src/ui/options.ts", style: "src/ui/style.css" },
    outdir: "dist",
    format: "esm",
    plugins: [copyStatic],
  }),
  context({
    ...common,
    entryPoints: ["src/extractors/index.ts"],
    outfile: "dist/extractor.js",
    format: "iife",
    globalName: "mosPageExtractor",
  }),
]);
try {
  await Promise.all(builds.map((build) => watch ? build.watch() : build.rebuild()));
  if (watch) {
    const refresh = () => { void copyPublic().catch((error) => console.error(error)); };
    watchFiles(new URL("../public/", import.meta.url), { recursive: true }, refresh);
    watchFiles(root, (_event, file) => { if (file === "manifest.json") refresh(); });
  }
} finally {
  if (!watch) await Promise.all(builds.map((build) => build.dispose()));
}
