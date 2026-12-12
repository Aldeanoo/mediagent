import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { HardwareReport } from "@mos/schemas";
import { ffmpeg, ffmpegBase, python, run } from "./process.ts";

export type VideoAccelerationCaps = {
  ffmpegVersion: string;
  cudaDecode: boolean;
  scaleCuda: boolean;
  scaleCudaP010: boolean;
  libplacebo: boolean;
  tonemapCuda: boolean;
  tonemapOpencl: boolean;
  checkedAt: string;
};

type FfmpegIdentity = {
  ffmpegVersion: string;
  gpus: string[];
  key: string;
  accelKey: string;
};

const candidates = ["h264_nvenc", "h264_qsv", "h264_amf", "libx264"];
const maxAgeMs = 24 * 60 * 60 * 1000;
let pending: Promise<HardwareReport> | undefined;
let cachedReport: { tempDir: string; report: HardwareReport } | undefined;
let pendingAccel: Promise<VideoAccelerationCaps> | undefined;
let cachedAccel: { tempDir: string; caps: VideoAccelerationCaps } | undefined;
let cachedVersion: Promise<string> | undefined;
let cachedIdentity: Promise<FfmpegIdentity> | undefined;

export function getFfmpegVersion(force = false): Promise<string> {
  if (!force && cachedVersion) return cachedVersion;
  const load = run(ffmpeg, ["-version"], { timeoutMs: 10_000 }).then((version) => version.split(/\r?\n/)[0] ?? version);
  cachedVersion = load.catch((error) => {
    if (cachedVersion === load) cachedVersion = undefined;
    throw error;
  });
  return cachedVersion;
}

function getIdentity(force: boolean): Promise<FfmpegIdentity> {
  if (!force && cachedIdentity) return cachedIdentity;
  const load = (async () => {
    const [ffmpegVersion, gpuNames] = await Promise.all([
      getFfmpegVersion(force),
      run("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], { timeoutMs: 5_000 })
        .catch(() => ""),
    ]);
    const gpus = gpuNames.trim().split(/\r?\n/).filter(Boolean);
    const key = createHash("sha256")
      .update(JSON.stringify([hostname(), ffmpeg, ffmpegVersion, gpus, python()]))
      .digest("hex").slice(0, 20);
    const accelKey = createHash("sha256")
      .update(JSON.stringify([hostname(), ffmpeg, ffmpegVersion, gpus]))
      .digest("hex").slice(0, 20);
    return { ffmpegVersion, gpus, key, accelKey };
  })();
  cachedIdentity = load.catch((error) => {
    if (cachedIdentity === load) cachedIdentity = undefined;
    throw error;
  });
  return cachedIdentity;
}

async function writeCache(cachePath: string, value: unknown): Promise<void> {
  const draft = cachePath + "." + randomUUID();
  try {
    await writeFile(draft, JSON.stringify(value));
    await rename(draft, cachePath);
  } catch {
    // A read-only temp directory should not prevent rendering.
  } finally {
    await rm(draft, { force: true }).catch(() => {});
  }
}

export function detectHardware(opts?: { force?: boolean }): Promise<HardwareReport> {
  const tempDir = tmpdir();
  if (!opts?.force && cachedReport && cachedReport.tempDir === tempDir) {
    const age = Date.now() - Date.parse(cachedReport.report.checkedAt);
    if (age >= 0 && age < maxAgeMs) return Promise.resolve(cachedReport.report);
  }
  if (!opts?.force && pending) return pending;
  pending = checkHardware(Boolean(opts?.force)).then((report) => {
    cachedReport = { tempDir, report };
    return report;
  }).finally(() => { pending = undefined; });
  return pending;
}

async function checkHardware(force: boolean): Promise<HardwareReport> {
  const { ffmpegVersion, gpus, key } = await getIdentity(force);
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
  await writeCache(cachePath, report);
  return report;
}

export function detectVideoAcceleration(opts?: { force?: boolean }): Promise<VideoAccelerationCaps> {
  const tempDir = tmpdir();
  if (!opts?.force && cachedAccel && cachedAccel.tempDir === tempDir) {
    const age = Date.now() - Date.parse(cachedAccel.caps.checkedAt);
    if (age >= 0 && age < maxAgeMs) return Promise.resolve(cachedAccel.caps);
  }
  if (!opts?.force && pendingAccel) return pendingAccel;
  pendingAccel = checkVideoAcceleration(Boolean(opts?.force)).then((caps) => {
    cachedAccel = { tempDir, caps };
    return caps;
  }).finally(() => { pendingAccel = undefined; });
  return pendingAccel;
}

async function checkVideoAcceleration(force: boolean): Promise<VideoAccelerationCaps> {
  const { ffmpegVersion, accelKey } = await getIdentity(force);
  const cachePath = join(tmpdir(), "mos-media-accel-v1-" + accelKey + ".json");
  if (!force) {
    try {
      const parsed = JSON.parse(await readFile(cachePath, "utf8")) as Partial<VideoAccelerationCaps>;
      if (typeof parsed.ffmpegVersion === "string" && typeof parsed.checkedAt === "string" &&
        typeof parsed.cudaDecode === "boolean" && typeof parsed.scaleCuda === "boolean" &&
        typeof parsed.scaleCudaP010 === "boolean") {
        const age = Date.now() - Date.parse(parsed.checkedAt);
        if (age >= 0 && age < maxAgeMs) return parsed as VideoAccelerationCaps;
      }
    } catch { /* Missing or stale cache is safe to rebuild. */ }
  }

  const [hwaccelsOut, filtersOut] = await Promise.all([
    run(ffmpeg, ["-hide_banner", "-hwaccels"], { timeoutMs: 10_000 }).catch(() => ""),
    run(ffmpeg, ["-hide_banner", "-filters"], { timeoutMs: 10_000 }).catch(() => ""),
  ]);
  const hwaccels = new Set(hwaccelsOut.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
  const filters = new Set([...filtersOut.matchAll(/^\s*[.A-Za-z]{2,4}\s+(\S+)\s+\S+->\S+/gm)].map((match) => match[1]));

  const hasCuda = hwaccels.has("cuda");
  const hasScaleCuda = hasCuda && filters.has("scale_cuda") && filters.has("hwupload_cuda") && filters.has("hwdownload");
  const libplacebo = filters.has("libplacebo");
  const tonemapCuda = filters.has("tonemap_cuda");
  const tonemapOpencl = filters.has("tonemap_opencl");

  let scaleCudaP010 = false;
  let scaleCuda = false;
  if (hasScaleCuda) {
    scaleCudaP010 = await run(ffmpeg, [
      ...ffmpegBase, "-init_hw_device", "cuda=cu", "-filter_hw_device", "cu",
      "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=0.1",
      "-vf", "format=p010le,hwupload_cuda,scale_cuda=w=160:h=90:format=p010:interp_algo=lanczos,hwdownload,format=p010",
      "-f", "null", "-",
    ], { timeoutMs: 20_000 }).then(() => true, () => false);
    scaleCuda = scaleCudaP010 || await run(ffmpeg, [
      ...ffmpegBase, "-init_hw_device", "cuda=cu", "-filter_hw_device", "cu",
      "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=0.1",
      "-vf", "format=yuv420p,hwupload_cuda,scale_cuda=w=160:h=90:format=yuv420p:interp_algo=lanczos,hwdownload,format=yuv420p",
      "-f", "null", "-",
    ], { timeoutMs: 20_000 }).then(() => true, () => false);
  }

  const caps: VideoAccelerationCaps = {
    ffmpegVersion,
    cudaDecode: hasCuda,
    scaleCuda,
    scaleCudaP010,
    libplacebo,
    tonemapCuda,
    tonemapOpencl,
    checkedAt: new Date().toISOString(),
  };
  await writeCache(cachePath, caps);
  return caps;
}
