#!/usr/bin/env node
/**
 * Reproducible media-engine benchmarks on real footage (read-only originals).
 *
 *   pnpm bench:media [--label after] [--runs 3] [--only proxy,render] [--footage C:/Users/Aldea/Desktop/0112]
 *
 * Every scenario runs in a fresh Node process wrapped by tools/bench/jobstats.py
 * (Windows Job Object: whole-tree CPU time, process count, peak memory, I/O) with
 * nvidia-smi VRAM sampling. Results: .tmp/bench/media-<label>.json plus a
 * Markdown table on stdout with the median of each metric.
 *
 * A machine-wide lock (mkdir %TEMP%/mos-bench.lock) serialises timed runs with
 * other agents sharing the CPU/GPU; it is held per scenario and released after.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const index = argv.indexOf("--" + name);
  return index >= 0 ? argv[index + 1] : fallback;
};
const label = option("label", "current");
const runs = Number(option("runs", "3"));
const footage = option("footage", process.env.MOS_REAL_FOOTAGE_DIR ?? "C:/Users/Aldea/Desktop/0112");
const scenarios = option("only", "proxy,contact-sheet,render,render-pair,transcribe").split(",").filter(Boolean);
const task = option("task", "PERF-A media engine (" + label + ")");
const python = process.env.MOS_PYTHON ?? "python";
const benchDir = join(root, ".tmp", "bench");
const lockDir = join(tmpdir(), "mos-bench.lock");
const files = ["IMG_1807.MOV", "IMG_1809.MOV", "IMG_1810.MOV", "IMG_1811.MOV", "IMG_1812.MOV", "IMG_1813.MOV"];

function exec(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], ...options });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr = (stderr + chunk).slice(-20_000); });
    child.once("error", reject);
    child.once("close", (code) => code === 0 ? resolvePromise(stdout)
      : reject(new Error(command + " " + args.join(" ") + " exited with " + code + "\n" + stderr)));
  });
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function withLock(name, work) {
  for (;;) {
    try {
      await mkdir(lockDir);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const owner = await readFile(join(lockDir, "owner.txt"), "utf8").catch(() => "?");
      console.error("[bench] lock ocupado por: " + owner.trim() + " — reintento en 30 s");
      await sleep(30_000);
    }
  }
  await writeFile(join(lockDir, "owner.txt"), task + " — " + name + " — pid " + process.pid + " — " + new Date().toISOString());
  try {
    return await work();
  } finally {
    await rm(lockDir, { recursive: true, force: true });
  }
}

/** Probe each original once (hash + ffprobe) and cache the MediaAsset records. */
async function prepareAssets() {
  const cache = join(benchDir, "assets.json");
  const stamp = await Promise.all(files.map(async (name) => {
    const info = await stat(join(footage, name));
    return name + ":" + info.size + ":" + info.mtimeMs;
  }));
  try {
    const cached = JSON.parse(await readFile(cache, "utf8"));
    if (JSON.stringify(cached.stamp) === JSON.stringify(stamp)) return cache;
  } catch { /* rebuild */ }
  console.error("[bench] sondeando originales (solo lectura)…");
  const script = [
    'import { basename, join } from "node:path";',
    'import { writeFileSync } from "node:fs";',
    'const { probe } = await import("./packages/media-engine/src/index.ts");',
    'const { MediaAsset } = await import("./packages/schemas/src/index.ts");',
    "const [footage, out, stamp, ...files] = process.argv.slice(1);",
    "const assets = {};",
    "for (const [index, name] of files.entries()) {",
    "  const path = join(footage, name);",
    "  assets[name] = MediaAsset.parse({ ...await probe(path), id: 'ast_' + String(index + 1).padStart(26, '0'),",
    "    businessId: 'biz_' + '0'.repeat(26), fileName: basename(path), originalPath: path, importedAt: new Date(0).toISOString() });",
    "}",
    "writeFileSync(out + '.assets', JSON.stringify(assets));",
  ].join("\n");
  await mkdir(benchDir, { recursive: true });
  await exec(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, footage, cache, "-", ...files]);
  const assets = JSON.parse(await readFile(cache + ".assets", "utf8"));
  await rm(cache + ".assets", { force: true });
  await writeFile(cache, JSON.stringify({ stamp, assets }));
  return cache;
}

async function runOnce(scenario, index, assetsFile) {
  const runDir = join(benchDir, label, scenario, "run-" + index);
  const statsFile = join(benchDir, label, scenario, "stats-" + index + ".json");
  await mkdir(dirname(statsFile), { recursive: true });
  const stdout = await exec(python, [
    join(root, "tools/bench/jobstats.py"), "--out", statsFile, "--",
    process.execPath, "--import", "tsx", join(root, "tools/bench/media-scenario.ts"), scenario, runDir, assetsFile,
  ]);
  const line = stdout.split(/\r?\n/).reverse().find((row) => row.startsWith("MOS_BENCH "));
  if (!line) throw new Error("El escenario no devolvió MOS_BENCH:\n" + stdout.slice(-4000));
  const result = JSON.parse(line.slice("MOS_BENCH ".length));
  const stats = JSON.parse(await readFile(statsFile, "utf8"));
  return { ...stats, ...result };
}

const median = (values) => {
  const sorted = values.filter((value) => typeof value === "number").sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const metrics = [
  ["seconds", "Operación (s)"], ["wallSec", "Pared total (s)"], ["cpuSec", "CPU (s)"],
  ["peakTreeRssMb", "RSS pico árbol (MB)"], ["peakProcessRssMb", "RSS pico proceso (MB)"],
  ["vramDeltaMb", "VRAM Δ pico (MB)"], ["ffmpegProcesses", "Procesos FFmpeg"], ["processes", "Procesos totales"],
  ["bytesWritten", "Bytes escritos"],
];

if (!existsSync(footage)) throw new Error("No existe el directorio de originales: " + footage);
const assetsFile = await prepareAssets();
const assetsPath = join(benchDir, "assets-only.json");
await writeFile(assetsPath, JSON.stringify(JSON.parse(await readFile(assetsFile, "utf8")).assets));
const output = join(benchDir, "media-" + label + ".json");
const report = JSON.parse(await readFile(output, "utf8").catch(() => "{}"));
for (const scenario of scenarios) {
  const samples = await withLock(scenario, async () => {
    const collected = [];
    for (let index = 1; index <= runs; index++) {
      const sample = await runOnce(scenario, index, assetsPath);
      console.error("[bench] " + label + " " + scenario + " #" + index + ": " + sample.seconds.toFixed(2) + " s, cpu " +
        sample.cpuSec + " s, ffmpeg " + sample.ffmpegProcesses);
      collected.push(sample);
    }
    return collected;
  });
  report[scenario] = {
    runs: samples.length, at: new Date().toISOString(),
    median: Object.fromEntries(metrics.map(([key]) => [key, median(samples.map((sample) => sample[key]))])),
    samples,
  };
  await writeFile(output, JSON.stringify(report, null, 2));
}

console.log("| Escenario | " + metrics.map(([, title]) => title).join(" | ") + " |");
console.log("| --- | " + metrics.map(() => "---:").join(" | ") + " |");
for (const scenario of scenarios) {
  const values = report[scenario].median;
  console.log("| " + scenario + " | " + metrics.map(([key]) => values[key] ?? "—").join(" | ") + " |");
}
console.log("\nResultados: " + output);
