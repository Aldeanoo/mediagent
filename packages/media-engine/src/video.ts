import { randomUUID } from "node:crypto";
import { mkdir, realpath, rename, rm } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, sep } from "node:path";
import type { MediaAsset, MediaProbe } from "@mos/schemas";
import { detectHardware } from "./hardware.ts";
import { requireAbsolute } from "./probe.ts";
import { ffmpeg, ffmpegBase, run } from "./process.ts";
import { mediaInput } from "./media-input.ts";

export function original(asset: MediaAsset): string {
  if (!asset.originalPath) throw new Error("Falta el original del recurso " + asset.id);
  requireAbsolute(asset.originalPath);
  return asset.originalPath;
}

export const fileInput = mediaInput;
export const colorTags = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"];
export const colorParams = "setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709";
export const aac = ["-c:a", "aac", "-b:a", "192k", "-ar", "48000"];
export const mp4 = ["-map_metadata", "-1", "-map_chapters", "-1", "-movflags", "+faststart"];
export const videoThreads = ["-threads", "4"];
export const cudaDecode = ["-hwaccel", "cuda"];
export const cudaVideo = (codec: string | undefined) => codec === "hevc" || codec === "h264" || codec === "av1";

export function toneMap(hdr: MediaProbe["hdr"]): string[] {
  if (!hdr) return [];
  const transfer = hdr === "hlg" ? "arib-std-b67" : "smpte2084";
  return [
    "zscale=tin=" + transfer + ":pin=bt2020:min=bt2020nc:t=linear:npl=100",
    "format=gbrpf32le", "tonemap=tonemap=hable:desat=2",
    "zscale=p=bt709:t=bt709:m=bt709:r=limited:dither=error_diffusion", "format=yuv420p",
  ];
}

export function videoFilters(hdr: MediaProbe["hdr"], width: string | number, height: string | number) {
  const scale = "scale=w=" + width + ":h=" + height + ":flags=lanczos";
  return [
    hdr ? scale : scale + ":out_color_matrix=bt709:out_range=tv",
    ...toneMap(hdr), "format=yuv420p", "setsar=1", colorParams,
  ];
}

/**
 * Peak video bitrate (bits/s) of a file that must stay under `maxBytes`. The VBV buffer is one second of it, so the
 * file holds at most `maxrate × (duration + 1)` of video; 3% is left for the container.
 */
export function bitrateCap(durationSec: number, maxBytes: number, audioBitsPerSecond: number): number {
  return Math.floor((maxBytes * 8 * 0.97 - audioBitsPerSecond * durationSec) / (durationSec + 1));
}

/** Below this peak no H.264 picture of a vertical video at 720×1280 or more is worth publishing. */
export const MIN_CAPPED_BITRATE = 1_000_000;

/**
 * H.264 levels a published vertical video lands on (ITU-T H.264 Table A-1): macroblocks per second, macroblocks per
 * frame and MaxBR in kbit/s. 4.1 holds 1080×1920 at 30 fps, 4.2 at 60 fps, 5.1 and 5.2 hold 4K.
 */
const H264_LEVELS = [
  { macroblocksPerSecond: 245_760, frameMacroblocks: 8_192, maxKbps: 50_000 },
  { macroblocksPerSecond: 522_240, frameMacroblocks: 8_704, maxKbps: 50_000 },
  { macroblocksPerSecond: 983_040, frameMacroblocks: 36_864, maxKbps: 240_000 },
  { macroblocksPerSecond: 2_073_600, frameMacroblocks: 36_864, maxKbps: 240_000 },
] as const;

/** Highest bitrate (bits/s) the High profile allows (1.25 × MaxBR) at the lowest level above that holds this picture. */
export function levelPeakBitrate(width: number, height: number, fps: number): number {
  const frame = Math.ceil(width / 16) * Math.ceil(height / 16);
  const level = H264_LEVELS.find((item) => frame <= item.frameMacroblocks && frame * fps <= item.macroblocksPerSecond) ?? H264_LEVELS.at(-1)!;
  return level.maxKbps * 1250;
}

/**
 * Average a capped VBR encode aims at, in bits per pixel and frame: about 15.5 Mbit/s at 1080×1920 and 30 fps, above
 * what the networks recommend for an upload of that size.
 */
const TARGET_BITS_PER_PIXEL = 0.25;

/** Rates of an encode bounded by a file size: `peak` is the VBV of every encoder, `target` the average of QSV and AMF. */
export interface BitrateLimit {
  peak: number;
  target: number;
}

/**
 * Rates of a conversion that must stay under `maxBytes`. The peak is the lower of the size cap (`bitrateCap`) and the
 * H.264 level of the picture, so a short clip does not get a size-driven peak no decoder level allows; the average of
 * the encoders without a capped quality mode follows the picture, not the size.
 */
export function cappedBitrate(
  video: { durationSec: number; width: number; height: number; fps?: number }, maxBytes: number, audioBitsPerSecond: number,
): BitrateLimit {
  // An unknown or odd rate is read as 30 fps: the level and the average then stay at what most uploads need.
  const fps = video.fps !== undefined && video.fps > 0 && video.fps <= 120 ? video.fps : 30;
  const peak = Math.min(bitrateCap(video.durationSec, maxBytes, audioBitsPerSecond), levelPeakBitrate(video.width, video.height, fps));
  return { peak, target: Math.min(Math.floor(peak * 0.8), Math.floor(video.width * video.height * fps * TARGET_BITS_PER_PIXEL)) };
}

/** `limit` keeps the quality target but bounds the peak (VBV); encoders without a capped quality mode aim at its average. */
export function encodeFlags(encoder: string, preview: boolean, limit?: BitrateLimit): string[] {
  const cap = limit ? ["-maxrate", String(limit.peak), "-bufsize", String(limit.peak)] : [];
  const options: Record<string, string[]> = {
    h264_nvenc: ["-preset", preview ? "p3" : "p5", "-rc", "vbr", "-cq", preview ? "23" : "18", "-b:v", "0", ...cap],
    h264_qsv: limit
      ? ["-preset", "fast", "-b:v", String(limit.target), ...cap]
      : ["-preset", "fast", "-global_quality", preview ? "23" : "18"],
    h264_amf: limit
      ? ["-quality", "balanced", "-rc", "vbr_peak", "-b:v", String(limit.target), ...cap]
      : ["-quality", preview ? "speed" : "balanced", "-rc", "cqp", "-qp_i", preview ? "22" : "17", "-qp_p", preview ? "24" : "19"],
    libx264: ["-preset", preview ? "veryfast" : "fast", "-crf", preview ? "23" : "18", ...cap, "-threads", "8"],
  };
  return ["-c:v", encoder, ...(options[encoder] ?? []), "-pix_fmt", "yuv420p", ...colorTags];
}

export async function encodeH264(
  args: (gpuDecode: boolean) => string[],
  tail: string[],
  options: {
    preview: boolean; signal?: AbortSignal; onLine?: (line: string) => void; commands?: string[][];
    /** rates of an encode bounded by a file size, see `cappedBitrate` */
    bitrate?: BitrateLimit;
    /** use this encoder instead of the preferred one of this device */
    encoder?: string;
  },
): Promise<string> {
  const preferred = options.encoder ?? (await detectHardware()).preferred;
  const encode = async (encoder: string) => {
    const command = [...args(encoder === "h264_nvenc"), ...encodeFlags(encoder, options.preview, options.bitrate), ...tail];
    options.commands?.push(command);
    await run(ffmpeg, command, options);
    return encoder;
  };
  options.signal?.throwIfAborted();
  try {
    return await encode(preferred);
  } catch (error) {
    if (preferred === "libx264" || options.signal?.aborted) throw error;
    try {
      return await encode("libx264");
    } catch (fallbackError) {
      throw new AggregateError([error, fallbackError], "Fallaron " + preferred + " y libx264 al codificar.");
    }
  }
}

export function inside(root: string, path: string): string {
  requireAbsolute(root);
  requireAbsolute(path);
  const local = relative(root, path);
  if (local === ".." || local.startsWith(".." + sep) || isAbsolute(local)) {
    throw new Error("La salida debe estar dentro del espacio de trabajo: " + path);
  }
  return local.split(sep).join("/");
}

export async function checkOutputs(paths: string[], sources: string[]): Promise<void> {
  const normalize = (path: string) => process.platform === "win32" ? path.toLowerCase() : path;
  const originals = new Set(await Promise.all(sources.map(async (path) => normalize(await realpath(path)))));
  for (const path of paths) {
    requireAbsolute(path);
    const actual = await realpath(path).catch(async (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      const parent = await realpath(dirname(path)).catch(() => dirname(path));
      return join(parent, path.slice(dirname(path).length + 1));
    });
    if (originals.has(normalize(actual))) throw new Error("La salida coincide con un original: " + path);
  }
}

export function draftPath(path: string): string {
  const ext = extname(path);
  return path.slice(0, path.length - ext.length) + "." + randomUUID() + ".part" + ext;
}

export async function writeOutput<T>(path: string, write: (draft: string) => Promise<T>): Promise<T> {
  requireAbsolute(path);
  await mkdir(dirname(path), { recursive: true });
  const draft = draftPath(path);
  try {
    const result = await write(draft);
    await rename(draft, path);
    return result;
  } finally {
    await rm(draft, { force: true });
  }
}

export function frameArgs(input: string, time: number, output: string, filters?: string): string[] {
  return [
    ...ffmpegBase, "-abort_on", "empty_output", "-filter_threads", "2", ...videoThreads,
    "-ss", (Math.floor(time * 1e6) / 1e6).toFixed(6), ...fileInput, "-i", input,
    "-map", "0:V:0", "-frames:v", "1",
    ...(filters ? ["-vf", filters] : []),
    "-pix_fmt", "yuvj420p", "-color_range", "pc", "-q:v", "2", "-threads", "1", "-update", "1", output,
  ];
}
