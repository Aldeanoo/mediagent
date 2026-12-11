import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import sharp from "sharp";
import type { MediaEngine } from "@mos/schemas";
import { requireAbsolute } from "./probe.ts";
import { ffmpeg, ffmpegBase, run } from "./process.ts";
import { aspects } from "./timeline.ts";
import { checkOutputs, draftPath, fileInput, original, writeOutput } from "./video.ts";

async function mildLevels(input: Buffer) {
  const { data } = await sharp(input).resize({
    width: 256, height: 256, fit: "inside", withoutEnlargement: true,
  }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const histogram = new Uint32Array(256);
  for (let index = 0; index < data.length; index += 3) {
    const luminance = Math.round(0.2126 * data[index]! + 0.7152 * data[index + 1]! + 0.0722 * data[index + 2]!);
    histogram[luminance] = histogram[luminance]! + 1;
  }
  function percentile(fraction: number) {
    let count = 0;
    for (let index = 0; index < histogram.length; index++) {
      count += histogram[index]!;
      if (count >= fraction * data.length / 3) return index;
    }
    return 255;
  }
  const dark = percentile(0.01);
  const light = percentile(0.99);
  const gain = Math.min(1.08, Math.max(0.98, 234 / Math.max(1, light - dark)));
  return { gain, bias: Math.min(5, Math.max(-5, 9 - dark * gain)) };
}

export const enhancePhoto: MediaEngine["enhancePhoto"] = async (asset, outPath, opts) => {
  requireAbsolute(outPath);
  const input = original(asset);
  if (asset.kind !== "photo") throw new Error("Se requiere el original de una foto.");
  await checkOutputs([outPath], [input]);
  await mkdir(dirname(outPath), { recursive: true });

  const decode = async (path: string, orient: boolean) => {
    const pipeline = sharp(path);
    const metadata = await pipeline.metadata();
    const { width, height } = orient ? metadata.autoOrient : metadata;
    if (!width || !height) throw new Error("La foto no tiene dimensiones válidas.");
    if (orient) pipeline.autoOrient();
    if (opts.aspect !== "original") {
      const [aspectWidth, aspectHeight] = aspects[opts.aspect];
      const factor = Math.floor(Math.min(width / aspectWidth, height / aspectHeight));
      if (factor < 1) throw new Error("La foto es demasiado pequeña para este formato.");
      const cropWidth = factor * aspectWidth;
      const cropHeight = factor * aspectHeight;
      pipeline.extract({
        left: Math.floor((width - cropWidth) / 2), top: Math.floor((height - cropHeight) / 2),
        width: cropWidth, height: cropHeight,
      });
    }
    return pipeline.flatten({ background: "white" }).toColourspace("srgb").png({ compressionLevel: 1 }).toBuffer();
  };

  let pixels: Buffer;
  try {
    pixels = await decode(input, true);
  } catch (error) {
    if (asset.probe.container !== "heif" && !/\.hei[cf]$/i.test(input)) throw error;
    const decoded = draftPath(join(dirname(outPath), "heic-decoded.png"));
    try {
      // Automatic stream selection assembles the primary HEIC tile grid and applies its display matrix.
      await run(ffmpeg, [
        ...ffmpegBase, ...fileInput, "-i", input, "-an", "-frames:v", "1",
        "-map_metadata", "-1", "-threads", "1", "-update", "1", decoded,
      ]);
      pixels = await decode(decoded, false);
    } finally {
      await rm(decoded, { force: true });
    }
  }

  const { gain, bias } = await mildLevels(pixels);
  const result = await writeOutput(outPath, (draft) => sharp(pixels)
    .linear(gain, bias).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toFile(draft));
  return { path: outPath, width: result.width, height: result.height };
};
