// Reproducible import benchmark (real footage, read-only):
//   pnpm bench:import [--runs 3] [--scenario core|worker|all] [--label after]
//                     [--baseline <checkout of the reference commit>] [--source <folder>] [--worker-files 12]
// Phases per run: cold import, warm re-import (unchanged), incremental add (1 new file) and incremental
// change (1 file rewritten). Each phase runs in a fresh Node process, so CPU time and peak RSS belong to it.
// With --baseline, the baseline checkout and this checkout alternate run by run (A/B), which keeps the
// comparison fair while other work shares the machine. Originals are only read: files that must change
// are copies of real clips in a scratch folder under the system temp directory.
import { spawn } from "node:child_process";
import { copyFile, mkdir, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { cpus, freemem, tmpdir, totalmem } from "node:os";
import { delimiter, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..");
const option = (name: string, fallback: string) => {
  const index = process.argv.indexOf("--" + name);
  return index > 0 && process.argv[index + 1] ? process.argv[index + 1]! : fallback;
};
const runs = Number(option("runs", "3"));
const scenarios = option("scenario", "all") === "all" ? ["core", "worker"] as const : [option("scenario", "core")] as ("core" | "worker")[];
const label = option("label", "current");
const baseline = option("baseline", "") ? resolve(option("baseline", "")) : undefined;
const source = resolve(option("source", process.env.MOS_BENCH_SOURCE ?? "C:/Users/Aldea/Desktop/0112"));
const workerClips = Number(option("worker-files", "12"));
const task = option("task", "PERF-B import pipeline (perf/import)");
const lock = process.env.MOS_BENCH_LOCK ?? join(tmpdir(), "mos-bench.lock");
const scratch = join(tmpdir(), "mos-bench-import-" + process.pid);
const codes = [...(baseline ? [{ name: "baseline", dir: baseline }] : []), { name: label, dir: repo }];

type Result = Record<string, unknown> & { scenario: string; phase: string; code: string; wallMs: number };

async function acquireLock() {
  for (;;) {
    try {
      await mkdir(lock);
      await writeFile(join(lock, "owner.txt"), task + "\n" + new Date().toISOString() + "\n");
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      console.error("Benchmark lock busy (" + lock + "), retrying in 30 s…");
      await delay(30_000);
    }
  }
}

async function videos() {
  const names = (await readdir(source)).filter((name) => extname(name).toLowerCase() === ".mov").sort();
  const sized = await Promise.all(names.map(async (name) => ({ name, size: (await stat(join(source, name))).size })));
  return sized.filter(({ size }) => size >= 2_500_000 && size <= 10_000_000).map(({ name }) => name);
}

function phase(scenario: string, name: string, code: string, dirs: { wsRoot: string; extra: string }, exclude: string[]): Promise<Result> {
  const input = JSON.stringify({ scenario, phase: name, wsRoot: dirs.wsRoot, source, extra: dirs.extra, exclude, code });
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [
      "--import", "tsx", "--import", pathToFileURL(join(here, "spawn-counter.mjs")).href, join(here, "import-phase.ts"), input,
    ], {
      cwd: repo, stdio: ["ignore", "pipe", "inherit"],
      env: { ...process.env, MOS_WORKSPACES_DIR: dirs.wsRoot, MOS_IMPORT_ROOTS: [source, scratch].join(delimiter) },
    });
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => { out += chunk; });
    child.once("error", fail);
    child.once("close", (exit) => {
      const line = out.split(/\r?\n/).find((entry) => entry.startsWith("BENCH_RESULT "));
      if (exit !== 0 || !line) fail(new Error(scenario + "/" + name + " exited with " + exit + "\n" + out.slice(-4000)));
      else done(JSON.parse(line.slice("BENCH_RESULT ".length)) as Result);
    });
  });
}

const copy = async (name: string, target: string, touch = false) => {
  await copyFile(join(source, name), target);
  if (touch) await utimes(target, new Date(), new Date());
};

async function scenarioRun(scenario: "core" | "worker", code: { name: string; dir: string }, run: number, clips: string[]): Promise<Result[]> {
  const dirs = { wsRoot: join(scratch, "workspaces"), extra: join(scratch, scenario === "core" ? "extra" : "intake") };
  await rm(scratch, { recursive: true, force: true });
  await mkdir(dirs.wsRoot, { recursive: true });
  await mkdir(dirs.extra, { recursive: true });
  const results: Result[] = [];
  const step = async (name: string, prepare: () => Promise<void>) => {
    await prepare();
    const result = await phase(scenario, name, code.dir, dirs, scenario === "core" ? clips.slice(0, 3) : []);
    console.error(`  ${code.name} ${scenario} run ${run} ${name}: ${(result.wallMs / 1000).toFixed(2)} s, ffprobe ${result.ffprobe}, ffmpeg ${result.ffmpeg}`);
    results.push({ ...result, code: code.name, run });
  };
  if (scenario === "core") {
    const [a, b, c] = clips;
    await step("cold", () => copy(a!, join(dirs.extra, "extra-a.mov")));
    await step("warm", async () => {});
    await step("add", () => copy(b!, join(dirs.extra, "extra-b.mov")));
    await step("change", () => copy(c!, join(dirs.extra, "extra-a.mov"), true));
  } else {
    const set = clips.slice(3, 3 + workerClips);
    const [added, changed] = clips.slice(3 + workerClips, 5 + workerClips);
    await step("cold", async () => { for (const name of set) await copy(name, join(dirs.extra, name)); });
    await step("warm", async () => {});
    await step("add", () => copy(added!, join(dirs.extra, added!)));
    await step("change", () => copy(changed!, join(dirs.extra, set[0]!), true));
  }
  return results;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

const clips = await videos();
if (clips.length < 5 + workerClips) throw new Error("La carpeta de origen no tiene suficientes clips reales para el benchmark.");
await acquireLock();
const release = () => rm(lock, { recursive: true, force: true });
process.once("SIGINT", () => { void release().finally(() => process.exit(130)); });
const all: Result[] = [];
const environment = {
  label, baseline, source, runs, workerClips, coreExtra: clips.slice(0, 3), workerSet: clips.slice(3, 5 + workerClips),
  cpus: cpus().length, cpuModel: cpus()[0]?.model, totalMemGb: totalmem() / 2 ** 30, freeMemGbAtStart: freemem() / 2 ** 30,
  node: process.version, env: Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith("MOS_") && !/KEY|SECRET|TOKEN/.test(key))),
  startedAt: new Date().toISOString(),
};
try {
  for (const scenario of scenarios) {
    for (let run = 1; run <= runs; run++) {
      for (const code of codes) all.push(...await scenarioRun(scenario, code, run, clips));
    }
  }
} finally {
  await release();
  await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
}

const metrics = ["wallMs", "nodeCpuMs", "machineCpuMs", "peakRssMb", "ffprobe", "ffmpeg", "bytesWritten"] as const;
const summary = [];
for (const scenario of scenarios) {
  for (const name of ["cold", "warm", "add", "change"]) {
    for (const code of codes) {
      const rows = all.filter((row) => row.scenario === scenario && row.phase === name && row.code === code.name);
      summary.push({ scenario, phase: name, code: code.name, ...Object.fromEntries(metrics.map((key) => [key, median(rows.map((row) => Number(row[key] ?? 0)))])) });
    }
  }
}
await mkdir(join(here, "results"), { recursive: true });
const file = join(here, "results", "import-" + label + ".json");
await writeFile(file, JSON.stringify({ environment, summary, runs: all }, null, 2) + "\n");
console.log(`\nImport benchmark (${label}), median of ${runs} runs\n`);
console.log("| escenario | fase | código | wall s | CPU node s | CPU equipo s | RSS pico MB | ffprobe | ffmpeg | MB escritos |");
console.log("|---|---|---|---:|---:|---:|---:|---:|---:|---:|");
for (const row of summary) {
  console.log(`| ${row.scenario} | ${row.phase} | ${row.code} | ${(row.wallMs / 1000).toFixed(2)} | ${(row.nodeCpuMs / 1000).toFixed(2)} | ${(row.machineCpuMs / 1000).toFixed(1)} | ${row.peakRssMb.toFixed(0)} | ${row.ffprobe} | ${row.ffmpeg} | ${(row.bytesWritten / 2 ** 20).toFixed(1)} |`);
}
console.log("\n" + file);
