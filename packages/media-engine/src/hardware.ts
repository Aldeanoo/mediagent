import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { HardwareReport } from "@mos/schemas";
import { ffmpeg, ffmpegBase, python, run } from "./process.ts";

const candidates = ["h264_nvenc", "h264_qsv", "h264_amf", "libx264"];
const maxAgeMs = 24 * 60 * 60 * 1000;
let pending: Promise<HardwareReport> | undefined;

export function detectHardware(opts?: { force?: boolean }): Promise<HardwareReport> {
  if (!opts?.force && pending) return pending;
  pending = checkHardware(Boolean(opts?.force)).finally(() => { pending = undefined; });
  return pending;
}

async function checkHardware(force: boolean): Promise<HardwareReport> {
  const [version, gpuNames] = await Promise.all([
    run(ffmpeg, ["-version"], { timeoutMs: 10_000 }),
    run("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], { timeoutMs: 5_000 })
      .catch(() => ""),
  ]);
  const ffmpegVersion = version.split(/\r?\n/)[0] ?? version;
  const gpus = gpuNames.trim().split(/\r?\n/).filter(Boolean);
  const key = createHash("sha256")
    .update(JSON.stringify([hostname(), ffmpeg, ffmpegVersion, gpus, python()]))
    .digest("hex").slice(0, 20);
  const cachePath = join(tmpdir(), "mos-media-hardware-v1-" + key + ".json");
  if (!force) {
    try {
      const report = HardwareReport.parse(JSON.parse(await readFile(cachePath, "utf8")));
      const age = Date.now() - Date.parse(report.checkedAt);
      if (age >= 0 && age < maxAgeMs) return report;
    } catch { /* Missing or stale cache is safe to rebuild. */ }
  }

  const [listing, whisperMode] = await Promise.all([
    run(ffmpeg, ["-hide_banner", "-encoders"], { timeoutMs: 10_000 }),
    run(python(), ["-c", [
      "import importlib.util",
      "if not importlib.util.find_spec('faster_whisper'): print('none'); raise SystemExit(0)",
      "try:",
      " import ctranslate2",
      " ok = ctranslate2.get_cuda_device_count() > 0 and 'float16' in ctranslate2.get_supported_compute_types('cuda')",
      " print('cuda' if ok else 'cpu')",
      "except Exception:",
      " print('cpu')",
    ].join("\n")], { timeoutMs: 15_000 }).then((out) => out.trim(), () => "none"),
  ]);
  const hasWhisper = whisperMode === "cuda" || whisperMode === "cpu";
  const hasCudaWhisper = whisperMode === "cuda";
  const listed = new Set([...listing.matchAll(/^\s*V\S{5}\s+(\S+)/gm)].map((match) => match[1]));
  const encoders: HardwareReport["encoders"] = [];
  for (const name of candidates) {
    if (!listed.has(name)) continue;
    const start = performance.now();
    const verified = await run(ffmpeg, [
      ...ffmpegBase, "-f", "lavfi", "-i", "testsrc=size=320x240:rate=30:duration=1",
      "-pix_fmt", "yuv420p", "-c:v", name, "-f", "null", "-",
    ], { timeoutMs: 20_000 }).then(() => true, () => false);
    encoders.push({ name, kind: name === "libx264" ? "cpu" : "gpu", verified, testEncodeMs: performance.now() - start });
  }
  const preferred = encoders.find((entry) => entry.verified)?.name;
  if (!preferred) throw new Error("No hay un codificador H.264 operativo en FFmpeg.");
  const report: HardwareReport = { ffmpegVersion, gpus, encoders, preferred, hasWhisper, hasCudaWhisper, checkedAt: new Date().toISOString() };
  const draft = cachePath + "." + randomUUID();
  try {
    await writeFile(draft, JSON.stringify(report));
    await rename(draft, cachePath);
  } catch {
    // A read-only temp directory should not prevent rendering.
  } finally {
    await rm(draft, { force: true }).catch(() => {});
  }
  return report;
}
