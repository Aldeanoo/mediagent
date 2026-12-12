// One measured phase of the import benchmark. Started by tools/bench/import.ts in a fresh
// Node process (with spawn-counter.mjs preloaded) so CPU time and peak RSS belong to the phase.
import { randomUUID } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { cpus } from "node:os";
import { basename, join } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

type Args = { scenario: "core" | "worker"; phase: string; wsRoot: string; source: string; extra: string; exclude: string[]; code: string };
const args = JSON.parse(process.argv[2]!) as Args;
const slug = "bench-" + args.scenario;
// Code under test comes from `args.code`, so the same harness can measure a baseline checkout.
const load = (path: string) => import(pathToFileURL(join(args.code, path)).href);
const { runOne, scanFolder } = await load("packages/core/src/index.ts") as typeof import("../../packages/core/src/index.ts");
const { Business, Job, newId } = await load("packages/schemas/src/index.ts") as typeof import("../../packages/schemas/src/index.ts");
const { Workspace } = await load("packages/workspace/src/index.ts") as typeof import("../../packages/workspace/src/index.ts");
const { runJob } = await load("workers/local/src/index.ts") as typeof import("../../workers/local/src/index.ts");
type Workspace = InstanceType<typeof Workspace>;

function cpuTotals() {
  return cpus().reduce((sum, { times }) => sum + times.user + times.sys + times.irq, 0);
}

async function writtenSince(dir: string, since: number): Promise<{ bytes: number; files: number }> {
  let bytes = 0;
  let files = 0;
  const walk = async (path: string) => {
    for (const entry of await readdir(path, { withFileTypes: true }).catch(() => [])) {
      const child = join(path, entry.name);
      if (entry.isDirectory()) await walk(child);
      else if (entry.isFile()) {
        const info = await stat(child);
        if (info.mtimeMs >= since) { bytes += info.size; files++; }
      }
    }
  };
  await walk(dir);
  return { bytes, files };
}

async function workspace() {
  const existing = await Workspace.open(slug, args.wsRoot).catch(() => undefined);
  if (existing) return existing;
  const business = Business.omit({ id: true, createdAt: true, updatedAt: true, version: true })
    .parse({ slug, name: "Benchmark " + args.scenario });
  return Workspace.create({ business }, args.wsRoot);
}

async function core(ws: Workspace) {
  await ws.addSource(args.source);
  await ws.addSource(args.extra);
  const excluded = new Set(args.exclude.map((name) => name.toLowerCase()));
  const files = [
    ...(await scanFolder(args.source, { validatePath: true })).filter((file) => !excluded.has(basename(file).toLowerCase())),
    ...await scanFolder(args.extra, { validatePath: true }),
  ];
  // A unique key makes the runner execute the import instead of returning an earlier job.
  const { job } = await ws.createJob({ type: "import", input: { files, validatePath: true }, idempotencyKey: "bench:" + randomUUID() });
  const done = await runOne(ws, job);
  if (done.status !== "completed") throw new Error("import job " + done.status + ": " + JSON.stringify(done.error));
  const result = done.result as { imported: number; skipped: unknown[]; changes?: unknown };
  return { files: files.length, imported: result.imported, skipped: result.skipped.length, changes: result.changes };
}

async function worker(ws: Workspace) {
  const businessId = (await ws.business()).id;
  const job = (input: Record<string, unknown>) => {
    const stamp = new Date().toISOString();
    return Job.parse({ id: newId("job"), businessId, type: "import_path", input, status: "queued",
      idempotencyKey: randomUUID(), createdAt: stamp, updatedAt: stamp });
  };
  const deps = { workspaceDir: ws.dir, getAsset: (id: string) => ws.asset(id) };
  const base = { path: args.extra, deviceId: newId("device"), requestId: randomUUID(), recursive: false };
  const t0 = performance.now();
  const preview = await runJob(job({ ...base, phase: "preview" }), deps) as { manifest: string; files: unknown[] };
  const previewMs = performance.now() - t0;
  const result = await runJob(job({ ...base, phase: "import", manifest: preview.manifest, proxies: true, contactSheets: true }), deps) as
    { assets: unknown[]; skipped: number; warnings: number };
  return { files: preview.files.length, previewMs, imported: result.assets.length, skipped: result.skipped, warnings: result.warnings };
}

const started = Date.now();
const cpu0 = process.cpuUsage();
const machine0 = cpuTotals();
const t0 = performance.now();
const ws = await workspace();
const summary = args.scenario === "core" ? await core(ws) : await worker(ws);
const wallMs = performance.now() - t0;
const cpu = process.cpuUsage(cpu0);
const machineCpuMs = cpuTotals() - machine0;
const written = await writtenSince(ws.dir, started);
const spawns = (globalThis as { __mosSpawnCounts?: () => Record<string, number> }).__mosSpawnCounts?.() ?? {};
console.log("BENCH_RESULT " + JSON.stringify({
  scenario: args.scenario, phase: args.phase, wallMs, nodeCpuMs: (cpu.user + cpu.system) / 1000, machineCpuMs,
  peakRssMb: process.resourceUsage().maxRSS / 1024, spawns, ffprobe: spawns.ffprobe ?? 0, ffmpeg: spawns.ffmpeg ?? 0,
  bytesWritten: written.bytes, filesWritten: written.files, ...summary,
}));
