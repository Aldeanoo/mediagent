import { join } from "node:path";
import { AssetId, type MediaEngine } from "@mos/schemas";
import { requireAbsolute } from "./probe.ts";
import { ffmpeg, ffmpegBase, progressReader, run } from "./process.ts";
import { aac, checkOutputs, encodeH264, fileInput, frameArgs, mp4, original, videoFilters, videoThreads, writeOutput } from "./video.ts";

export const makeProxy: MediaEngine["makeProxy"] = async (asset, outDir, onProgress) => {
  requireAbsolute(outDir);
  const input = original(asset);
  const id = AssetId.parse(asset.id);
  const proxyPath = join(outDir, id + ".mp4");
  const posterPath = join(outDir, id + ".jpg");
  await checkOutputs([proxyPath, posterPath], [input]);
  const short = Math.max(2, 2 * Math.floor(Math.min(540, asset.probe.width ?? 540, asset.probe.height ?? 540) / 2));
  const filters = [
    "fps=30",
    ...videoFilters(asset.probe.hdr, "'if(gte(iw,ih),-2," + short + ")'", "'if(gte(iw,ih)," + short + ",-2)'"),
  ];
  const duration = asset.probe.durationSec ?? 0;
  let progress = 0;
  onProgress?.(0, "Codificando proxy");
  const report = progressReader(duration, (value, label) => {
    if (value > progress) onProgress?.(progress = value, label);
  }, "Codificando proxy");

  await writeOutput(proxyPath, (draft) => encodeH264([
    ...ffmpegBase, "-filter_threads", "4", "-progress", "pipe:1", ...videoThreads,
    ...fileInput, "-i", input, "-map", "0:V:0", "-map", "0:a:0?", "-vf", filters.join(","),
  ], [...aac, ...mp4, draft], { preview: true, onLine: report }));
  await writeOutput(posterPath, (draft) => run(ffmpeg, frameArgs(proxyPath, Math.min(1, duration / 4), draft)));
  onProgress?.(1, "Proxy listo");
  return { proxyPath, posterPath };
};
