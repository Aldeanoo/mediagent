import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { AssetId, type MediaAsset, type MediaEngine } from "@mos/schemas";
import { cacheKey, fileFingerprint, lookupDerivativeCache, storeDerivativeCache } from "./derivative-cache.ts";
import { detectHardware, detectVideoAcceleration, type VideoAccelerationCaps } from "./hardware.ts";
import { requireAbsolute } from "./probe.ts";
import { ffmpeg, ffmpegBase, progressReader, run } from "./process.ts";
import {
  aac, checkOutputs, colorParams, cudaDecode, cudaVideo, draftPath, encodeFlags, encodeH264,
  fileInput, frameArgs, mp4, original, toneMap, videoFilters, videoThreads,
} from "./video.ts";

export function rotationFilters(rotation: number | undefined): string[] | null {
  const normalized = (((rotation ?? 0) % 360) + 360) % 360;
  if (normalized === 0) return [];
  if (normalized === 270) return ["transpose=1"];
  if (normalized === 90) return ["transpose=2"];
  if (normalized === 180) return ["hflip", "vflip"];
  return null;
}

function proxyFilterGraph(filters: string[], posterFrame: number): string {
  return "[0:V:0]" + filters.join(",") + ",split=2[vmp4][vimg];[vimg]select='eq(n\\," + posterFrame + ")',setpts=PTS-STARTPTS[poster]";
}

function posterOutputArgs(posterDraft: string): string[] {
  return ["-map", "[poster]", "-frames:v", "1", "-pix_fmt", "yuvj420p", "-color_range", "pc", "-q:v", "2", "-update", "1", posterDraft];
}

export function buildGpuProxyArgs(
  asset: MediaAsset,
  input: string,
  short: number,
  caps: VideoAccelerationCaps,
  posterFrame = 0,
): string[] | null {
  if (process.env.MOS_DISABLE_GPU_PROXY === "1") return null;
  if (!caps.cudaDecode) return null;
  const hdr = asset.probe.hdr;
  if (hdr ? !caps.scaleCudaP010 : !caps.scaleCuda) return null;
  const codec = asset.probe.videoCodec;
  if (!cudaVideo(codec)) return null;
  // NVIDIA NVDEC does not support 10-bit H.264 (High 10 Profile); let CPU decode handle it.
  if (hdr && codec === "h264") return null;
  const width = asset.probe.width;
  const height = asset.probe.height;
  if (!width || !height) return null;
  const rotFilters = rotationFilters(asset.probe.rotation);
  if (rotFilters === null) return null;

  const normalizedRot = (((asset.probe.rotation ?? 0) % 360) + 360) % 360;
  const swapped = normalizedRot === 90 || normalizedRot === 270;
  const targetW = width >= height ? Math.max(2, 2 * Math.round((width * short / height) / 2)) : short;
  const targetH = width >= height ? short : Math.max(2, 2 * Math.round((height * short / width) / 2));
  const scaleW = swapped ? targetH : targetW;
  const scaleH = swapped ? targetW : targetH;

  // Keep decode + 4K->540p scaling in VRAM (scale_cuda), then download the 16x smaller frame for
  // transpose and exact zscale/hable SDR tone-mapping (SSIM ~0.989 vs full-CPU zscale).
  const filters = hdr
    ? [
        "fps=30",
        "scale_cuda=w=" + scaleW + ":h=" + scaleH + ":format=p010:interp_algo=lanczos",
        "hwdownload",
        "format=p010",
        ...rotFilters,
        ...toneMap(hdr),
        "format=yuv420p",
        "setsar=1",
        colorParams,
      ]
    : [
        "fps=30",
        "scale_cuda=w=" + scaleW + ":h=" + scaleH + ":format=yuv420p:interp_algo=lanczos",
        "hwdownload",
        "format=yuv420p",
        ...rotFilters,
        "setsar=1",
        colorParams,
      ];

  return [
    ...ffmpegBase, "-filter_complex_threads", "4", "-progress", "pipe:1", ...videoThreads,
    ...(normalizedRot !== 0 ? ["-display_rotation:v:0", "0"] : []),
    "-hwaccel", "cuda", "-hwaccel_output_format", "cuda",
    ...fileInput, "-i", input,
    "-filter_complex", proxyFilterGraph(filters, posterFrame),
    "-map", "[vmp4]", "-map", "0:a:0?",
  ];
}

export const makeProxy: MediaEngine["makeProxy"] = async (asset, outDir, onProgress) => {
  requireAbsolute(outDir);
  const input = original(asset);
  const id = AssetId.parse(asset.id);
  const proxyPath = join(outDir, id + ".mp4");
  const posterPath = join(outDir, id + ".jpg");
  const cachePath = proxyPath + ".cache.json";
  await checkOutputs([proxyPath, posterPath, cachePath], [input]);
  const short = Math.max(2, 2 * Math.floor(Math.min(540, asset.probe.width ?? 540, asset.probe.height ?? 540) / 2));
  const cpuFilters = [
    "fps=30",
    ...videoFilters(asset.probe.hdr, "'if(gte(iw,ih),-2," + short + ")'", "'if(gte(iw,ih)," + short + ",-2)'"),
  ];
  const duration = asset.probe.durationSec ?? 0;
  const posterFrame = Math.max(0, Math.floor(Math.min(1, duration / 4) * 30));
  let progress = 0;
  onProgress?.(0, "Codificando proxy");
  const report = progressReader(duration, (value, label) => {
    if (value > progress) onProgress?.(progress = value, label);
  }, "Codificando proxy");

  const [hw, accel, srcFp] = await Promise.all([
    detectHardware(),
    detectVideoAcceleration(),
    fileFingerprint(input, asset.sha256),
  ]);
  const gpuArgs = hw.preferred === "h264_nvenc" ? buildGpuProxyArgs(asset, input, short, accel, posterFrame) : null;
  const toolVersion = hw.ffmpegVersion ?? accel.ffmpegVersion ?? "unknown";
  const key = cacheKey({
    op: "proxy-v1",
    toolVersion,
    input: srcFp,
    params: {
      short,
      hdr: asset.probe.hdr ?? null,
      rotation: asset.probe.rotation ?? 0,
      width: asset.probe.width ?? null,
      height: asset.probe.height ?? null,
      durationSec: asset.probe.durationSec ?? null,
      hasAudio: asset.probe.hasAudio ?? false,
      fps: 30,
      posterFrame,
      gpuMode: Boolean(gpuArgs),
    },
  });
  const cached = await lookupDerivativeCache(cachePath, key, toolVersion, { proxy: proxyPath, poster: posterPath });
  if (cached !== null) {
    onProgress?.(1, "Proxy listo");
    return { proxyPath, posterPath };
  }

  await mkdir(dirname(proxyPath), { recursive: true });
  const proxyDraft = draftPath(proxyPath);
  const posterDraft = draftPath(posterPath);
  try {
    const tail = [...aac, ...mp4, proxyDraft, ...posterOutputArgs(posterDraft)];
    let gpuSucceeded = false;
    if (gpuArgs) {
      try {
        await run(ffmpeg, [...gpuArgs, ...encodeFlags("h264_nvenc", true), ...tail], { onLine: report });
        gpuSucceeded = true;
      } catch {
        // Automatic fallback to the CPU zscale/scale pipeline (which still tries NVENC -> libx264).
      }
    }
    if (!gpuSucceeded) {
      await encodeH264((accelerate) => [
        ...ffmpegBase, "-filter_complex_threads", "4", "-progress", "pipe:1", ...videoThreads,
        ...(accelerate && cudaVideo(asset.probe.videoCodec) ? cudaDecode : []),
        ...fileInput, "-i", input,
        "-filter_complex", proxyFilterGraph(cpuFilters, posterFrame),
        "-map", "[vmp4]", "-map", "0:a:0?",
      ], tail, { preview: true, onLine: report });
    }
    // Safety net if a very short clip had fewer frames than posterFrame.
    const posterReady = await stat(posterDraft).then((info) => info.size > 0, () => false);
    if (!posterReady) {
      await run(ffmpeg, frameArgs(proxyDraft, 0, posterDraft));
    }
    await rename(posterDraft, posterPath);
    await rename(proxyDraft, proxyPath);
    await storeDerivativeCache(cachePath, key, toolVersion, { proxy: proxyPath, poster: posterPath }, {});
  } finally {
    await Promise.all([rm(proxyDraft, { force: true }), rm(posterDraft, { force: true })]);
  }
  onProgress?.(1, "Proxy listo");
  return { proxyPath, posterPath };
};
