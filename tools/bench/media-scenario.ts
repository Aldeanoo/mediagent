/**
 * One benchmark scenario of @mos/media-engine against real footage.
 * Launched by tools/bench/media-bench.mjs inside tools/bench/jobstats.py, which
 * measures the whole process tree. Prints `MOS_BENCH {json}` as its last line.
 *
 *   node --import tsx tools/bench/media-scenario.ts <scenario> <runDir> <assets.json>
 */
import { createRequire, syncBuiltinESMExports } from "node:module";
import { readdir, readFile, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";

const [scenario, runDir, assetsFile] = process.argv.slice(2);
if (!scenario || !runDir || !assetsFile) throw new Error("Uso: media-scenario.ts <scenario> <runDir> <assets.json>");

// Count every child process the engine starts, per executable. The engine imports
// `spawn` from node:child_process; syncBuiltinESMExports updates that live binding.
const spawned: Record<string, number> = {};
const childProcess = createRequire(import.meta.url)("node:child_process") as typeof import("node:child_process");
const originalSpawn = childProcess.spawn;
childProcess.spawn = ((command: string, ...rest: unknown[]) => {
  const name = basename(String(command)).toLowerCase().replace(/\.exe$/, "");
  spawned[name] = (spawned[name] ?? 0) + 1;
  return (originalSpawn as (...args: unknown[]) => unknown)(command, ...rest);
}) as typeof childProcess.spawn;
syncBuiltinESMExports();

const engine = await import("../../packages/media-engine/src/index.ts");
const { EditPlan, EditingPreferences, MediaAsset } = await import("../../packages/schemas/src/index.ts");
type Asset = import("../../packages/schemas/src/index.ts").MediaAsset;

const assets = Object.fromEntries(Object.entries(JSON.parse(await readFile(assetsFile, "utf8")) as Record<string, unknown>)
  .map(([name, value]) => [name, MediaAsset.parse(value)])) as Record<string, Asset>;
const need = (name: string) => assets[name] ?? (() => { throw new Error("Falta " + name + " en " + assetsFile); })();

async function bytesUnder(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])) {
    if (entry.isFile()) total += (await stat(join(entry.parentPath, entry.name))).size;
  }
  return total;
}

function renderPlan(clips: Array<{ asset: string; start: number; end: number }>) {
  return EditPlan.parse({
    title: "Benchmark", format: "9:16",
    clips: clips.map(({ asset, start, end }) => ({ assetId: need(asset).id, start, end })),
    subtitles: { enabled: false },
  });
}

function renderContext(workspaceDir: string, outDir: string) {
  return {
    workspaceDir, outDir, editing: EditingPreferences.parse({}),
    getAsset: async (id: string) => Object.values(assets).find((asset) => asset.id === id)!,
    getTranscript: async () => null,
  };
}

const reelClips = [
  { asset: "IMG_1810.MOV", start: 20, end: 32 },
  { asset: "IMG_1812.MOV", start: 2, end: 8 },
  { asset: "IMG_1813.MOV", start: 10, end: 16 },
];

const steps: Record<string, () => Promise<Record<string, unknown>>> = {
  async proxy() {
    const out = await engine.makeProxy(need("IMG_1812.MOV"), join(runDir, "proxies"));
    return { out };
  },
  async "contact-sheet"() {
    const out = await engine.makeContactSheet(need("IMG_1811.MOV"), join(runDir, "contact.jpg"), { frames: 12 });
    return { out: out.path, timestamps: out.timestamps };
  },
  async transcribe() {
    const results = [];
    for (const name of ["IMG_1807.MOV", "IMG_1812.MOV", "IMG_1809.MOV"]) {
      const started = performance.now();
      const transcript = await engine.transcribe(need(name), { language: "it" });
      results.push({ name, seconds: (performance.now() - started) / 1000, words: transcript.words.length, model: transcript.model });
    }
    return { results };
  },
  async render() {
    const workspaceDir = join(runDir, "workspace");
    const ctx = renderContext(workspaceDir, join(workspaceDir, "campaigns", "bench"));
    const preview = await engine.render(renderPlan(reelClips), "preview", ctx);
    return { renderSeconds: preview.deliverable.renderSeconds, ffmpegCalls: preview.commands.length, encoder: preview.deliverable.encoder };
  },
  async "render-pair"() {
    const workspaceDir = join(runDir, "workspace");
    const ctx = renderContext(workspaceDir, join(workspaceDir, "campaigns", "bench"));
    const plan = renderPlan(reelClips);
    const preview = await engine.render(plan, "preview", ctx);
    const final = await engine.render(plan, "final", ctx);
    const qa = await engine.verify(final.outputPath, plan, ctx, "final");
    return {
      previewSeconds: preview.deliverable.renderSeconds, finalSeconds: final.deliverable.renderSeconds,
      previewCalls: preview.commands.length, finalCalls: final.commands.length, qaPassed: qa.passed,
      qaFailed: qa.checks.filter((check) => !check.passed).map((check) => check.name),
    };
  },
};

const step = steps[scenario];
if (!step) throw new Error("Escenario desconocido: " + scenario + ". Disponibles: " + Object.keys(steps).join(", "));
await rm(runDir, { recursive: true, force: true });
const started = performance.now();
const detail = await step();
const seconds = (performance.now() - started) / 1000;
// Let a persistent worker (if any) exit so the Job Object sees the whole tree finish.
await (engine as { shutdownMediaWorkers?: () => Promise<void> }).shutdownMediaWorkers?.();
console.log("MOS_BENCH " + JSON.stringify({
  scenario, seconds, spawned, ffmpegProcesses: spawned.ffmpeg ?? 0, bytesWritten: await bytesUnder(runDir), detail,
}));
