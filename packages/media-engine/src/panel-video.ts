import { stat } from "node:fs/promises";
import { mediaFacts, readMedia } from "./probe.ts";
import { ffmpeg, ffmpegBase, run } from "./process.ts";
import { aac, checkOutputs, colorTags, fileInput, mp4, videoThreads, writeOutput } from "./video.ts";

/** Makes a size-budgeted playback copy from an already verified SDR deliverable. */
export async function makePanelVideo(input: string, output: string, maxBytes: number): Promise<number> {
  const { durationSec } = mediaFacts(await readMedia(input));
  if (!durationSec || maxBytes < 512_000) throw new Error("No hay presupuesto para una copia de reproducción.");
  await checkOutputs([output], [input]);
  const bitrate = Math.floor(maxBytes * 8 * 0.9 / durationSec) - 128_000;
  if (bitrate < 150_000) throw new Error("No hay presupuesto para una copia de reproducción.");
  let bytes = 0;
  await writeOutput(output, async (draft) => {
    await run(ffmpeg, [...ffmpegBase, ...videoThreads, ...fileInput, "-i", input, "-map", "0:V:0", "-map", "0:a:0",
      "-vf", "scale=w='min(iw,720)':h='min(ih,1280)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
      "-c:v", "libx264", "-preset", "fast", "-b:v", String(bitrate), "-maxrate", String(bitrate),
      "-bufsize", String(Math.floor(bitrate / 2)), "-pix_fmt", "yuv420p", ...colorTags,
      ...aac, "-b:a", "128k", ...mp4, draft]);
    bytes = (await stat(draft)).size;
    if (bytes > maxBytes) throw new Error("La copia de reproducción excede el presupuesto.");
  });
  return bytes;
}
