import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import sharp from "sharp";
import type { MediaEngine } from "@mos/schemas";
import { cacheKey, fileFingerprint, lookupDerivativeCache, storeDerivativeCache } from "./derivative-cache.ts";
import { getFfmpegVersion } from "./hardware.ts";
import { requireAbsolute } from "./probe.ts";
import { ffmpeg, ffmpegBase, run } from "./process.ts";
import { checkOutputs, fileInput, frameArgs, original, toneMap, writeOutput } from "./video.ts";

const maxBatchInputsSd = 12;
const maxBatchInputsUhd = 3;

export function sampleTimes(duration: number, count: number): number[] {
  return Array.from({ length: count }, (_, index) => duration * (index + 0.5) / count);
}

function timestamp(time: number): string {
  const ms = Math.floor(time * 1000);
  const minutes = Math.floor(ms / 60_000);
  return String(minutes).padStart(2, "0") + ":" + String(Math.floor(ms / 1000) % 60).padStart(2, "0") +
    "." + String(ms % 1000).padStart(3, "0");
}

function batchExtractArgs(input: string, times: number[], filters: string, outPattern: string): string[] {
  const args = [...ffmpegBase, "-filter_complex_threads", "4"];
  const trimParts: string[] = [];
  const refs: string[] = [];
  for (const [index, time] of times.entries()) {
    args.push("-threads", "2", "-ss", (Math.floor(time * 1e6) / 1e6).toFixed(6), "-an", "-sn", "-dn", ...fileInput, "-i", input);
    trimParts.push("[" + index + ":V:0]trim=end_frame=1,setpts=PTS-STARTPTS[f" + index + "]");
    refs.push("[f" + index + "]");
  }
  const combined = times.length === 1
    ? "[0:V:0]trim=end_frame=1,setpts=PTS-STARTPTS," + filters + "[out]"
    : trimParts.join(";") + ";" + refs.join("") + "concat=n=" + times.length + ":v=1:a=0,settb=1,setpts=N," + filters + "[out]";
  args.push(
    "-filter_complex", combined,
    "-map", "[out]", "-fps_mode", "passthrough", "-f", "image2",
    "-pix_fmt", "yuvj420p", "-color_range", "pc", "-q:v", "2", "-start_number", "0", outPattern,
  );
  return args;
}

export const makeContactSheet: MediaEngine["makeContactSheet"] = async (asset, outPath, opts) => {
  requireAbsolute(outPath);
  const input = original(asset);
  const count = opts?.frames ?? 12;
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new RangeError("El mosaico admite entre 1 y 100 fotogramas.");
  const duration = asset.probe.durationSec;
  if (!duration || !Number.isFinite(duration)) throw new Error("Se requiere la duración del vídeo para crear el mosaico.");
  const cachePath = outPath + ".cache.json";
  await checkOutputs([outPath, cachePath], [input]);
  const [toolVersion, srcFp] = await Promise.all([getFfmpegVersion(), fileFingerprint(input, asset.sha256)]);
  const key = cacheKey({
    op: "contact-sheet-v1",
    toolVersion,
    input: srcFp,
    params: {
      count,
      duration,
      width: asset.probe.width ?? null,
      height: asset.probe.height ?? null,
      hdr: asset.probe.hdr ?? null,
      fps: asset.probe.fps ?? 30,
      rotation: asset.probe.rotation ?? 0,
    },
  });
  const cached = await lookupDerivativeCache<{ timestamps: number[] }>(cachePath, key, toolVersion, { sheet: outPath });
  if (cached && Array.isArray(cached.timestamps) && cached.timestamps.length === count) {
    return { path: outPath, timestamps: cached.timestamps };
  }
  const lastFrame = duration - 1 / (asset.probe.fps ?? 30);
  const timestamps = sampleTimes(duration, count).map((time) => Math.max(0, Math.min(time, lastFrame)));
  const portrait = (asset.probe.width ?? 1) < (asset.probe.height ?? 1);
  const columns = Math.min(count, Math.ceil(Math.sqrt(count * (portrait ? 1.7 : 1))));
  const rows = Math.ceil(count / columns);
  const tileWidth = portrait ? 180 : 256;
  const tileHeight = portrait ? 288 : 160;
  const width = columns * tileWidth;
  const height = rows * tileHeight;
  const scale = "scale=" + tileWidth + ":" + tileHeight + ":force_original_aspect_ratio=decrease:force_divisible_by=2";
  const filters = [scale, ...toneMap(asset.probe.hdr), "setsar=1",
    "pad=" + tileWidth + ":" + tileHeight + ":(ow-iw)/2:(oh-ih)/2"].join(",");
  await mkdir(dirname(outPath), { recursive: true });
  const staging = await mkdtemp(join(dirname(outPath), ".mos-sheet-"));
  try {
    const tiles = timestamps.map((time, index) => ({
      time, input: join(staging, String(index) + ".jpg"),
      left: index % columns * tileWidth,
      top: Math.floor(index / columns) * tileHeight,
    }));

    // Fast path: extract multiple input-seeked frames per FFmpeg invocation with a shared
    // scale/toneMap chain. Cap simultaneous decoders on 4K+ inputs to keep HEVC DPB RSS bounded.
    // If a VFR file ends earlier than its container duration, fall back to per-frame backoff.
    const pixels = (asset.probe.width ?? 0) * (asset.probe.height ?? 0);
    const maxBatchInputs = pixels >= 4_000_000 ? maxBatchInputsUhd : maxBatchInputsSd;
    let batchComplete = true;
    for (let offset = 0; offset < tiles.length; offset += maxBatchInputs) {
      const slice = tiles.slice(offset, offset + maxBatchInputs);
      const batchDir = join(staging, "b" + offset);
      await mkdir(batchDir, { recursive: true });
      try {
        await run(ffmpeg, batchExtractArgs(input, slice.map((tile) => tile.time), filters, join(batchDir, "%03d.jpg")));
        const produced = (await readdir(batchDir)).filter((name) => name.endsWith(".jpg")).sort();
        if (produced.length !== slice.length) {
          batchComplete = false;
          break;
        }
        for (const [idx, tile] of slice.entries()) {
          tile.input = join(batchDir, produced[idx]!);
        }
      } catch {
        batchComplete = false;
        break;
      }
    }

    if (!batchComplete) {
      let previousTime = 0;
      for (const [index, tile] of tiles.entries()) {
        tile.input = join(staging, "fb-" + index + ".jpg");
        tile.time = Math.max(0, Math.min(tile.time, lastFrame));
        for (let backoff = 0.1; ; backoff *= 2) {
          try {
            await run(ffmpeg, frameArgs(input, tile.time, tile.input, filters));
            break;
          } catch (error) {
            // A variable-rate file can end before the last timestamp implied by its nominal FPS.
            if (tile.time === previousTime || !/Output file is empty|nothing was encoded/i.test((error as Error).message)) throw error;
            tile.time = Math.max(previousTime, tile.time - backoff);
          }
        }
        previousTime = tile.time;
      }
    }

    const labels = tiles.map(({ time, left, top }) =>
      '<rect x="' + (left + 6) + '" y="' + (top + tileHeight - 27) + '" width="103" height="21" rx="3" fill="#141414" fill-opacity="0.88"/>' +
      '<text x="' + (left + 12) + '" y="' + (top + tileHeight - 12) + '" font-family="sans-serif" font-size="14" fill="white">' +
      timestamp(time) + "</text>").join("");
    const overlay = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' + labels + "</svg>");
    await writeOutput(outPath, (draft) => sharp({
      create: { width, height, channels: 3, background: "#151515" },
    }).composite([...tiles.map(({ input, left, top }) => ({ input, left, top })), { input: overlay }])
      .jpeg({ quality: 89 }).toFile(draft));
    const finalTimestamps = tiles.map(({ time }) => time);
    await storeDerivativeCache(cachePath, key, toolVersion, { sheet: outPath }, { timestamps: finalTimestamps });
    return { path: outPath, timestamps: finalTimestamps };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
};
