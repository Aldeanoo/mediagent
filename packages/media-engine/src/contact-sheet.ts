import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import sharp from "sharp";
import type { MediaEngine } from "@mos/schemas";
import { requireAbsolute } from "./probe.ts";
import { ffmpeg, run } from "./process.ts";
import { checkOutputs, frameArgs, original, toneMap, writeOutput } from "./video.ts";

export function sampleTimes(duration: number, count: number): number[] {
  return Array.from({ length: count }, (_, index) => duration * (index + 0.5) / count);
}

function timestamp(time: number): string {
  const ms = Math.floor(time * 1000);
  const minutes = Math.floor(ms / 60_000);
  return String(minutes).padStart(2, "0") + ":" + String(Math.floor(ms / 1000) % 60).padStart(2, "0") +
    "." + String(ms % 1000).padStart(3, "0");
}

export const makeContactSheet: MediaEngine["makeContactSheet"] = async (asset, outPath, opts) => {
  requireAbsolute(outPath);
  const input = original(asset);
  const count = opts?.frames ?? 12;
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new RangeError("El mosaico admite entre 1 y 100 fotogramas.");
  const duration = asset.probe.durationSec;
  if (!duration || !Number.isFinite(duration)) throw new Error("Se requiere la duración del vídeo para crear el mosaico.");
  await checkOutputs([outPath], [input]);
  const timestamps = sampleTimes(duration, count);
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
    let previousTime = 0;
    for (const tile of tiles) {
      const lastFrame = duration - 1 / (asset.probe.fps ?? 30);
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
    const labels = tiles.map(({ time, left, top }) =>
      '<rect x="' + (left + 6) + '" y="' + (top + tileHeight - 27) + '" width="103" height="21" rx="3" fill="#141414" fill-opacity="0.88"/>' +
      '<text x="' + (left + 12) + '" y="' + (top + tileHeight - 12) + '" font-family="sans-serif" font-size="14" fill="white">' +
      timestamp(time) + "</text>").join("");
    const overlay = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' + labels + "</svg>");
    await writeOutput(outPath, (draft) => sharp({
      create: { width, height, channels: 3, background: "#151515" },
    }).composite([...tiles.map(({ input, left, top }) => ({ input, left, top })), { input: overlay }])
      .jpeg({ quality: 89 }).toFile(draft));
    return { path: outPath, timestamps: tiles.map(({ time }) => time) };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
};
