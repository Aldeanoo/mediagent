import { execFile } from "node:child_process";
import { rm, stat } from "node:fs/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const ffmpeg = (args: string[]) => run(process.env.MOS_FFMPEG ?? "ffmpeg", [
  "-hide_banner", "-nostdin", "-loglevel", "error", "-y", ...args,
], { timeout: 180_000, windowsHide: true });

/** Re-encode the verified SDR master for HTML video, with audio when available. */
export async function encodeWebsiteVideo(source: string, output: string, maxBytes: number) {
  const { stdout } = await run(process.env.MOS_FFPROBE ?? "ffprobe", [
    "-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", source,
  ], { timeout: 15_000, windowsHide: true });
  const probe = JSON.parse(stdout) as { format?: { duration?: string }; streams?: { codec_type: string }[] };
  const duration = Number(probe.format?.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Duración del reel no disponible.");
  const audioRate = probe.streams?.some((stream) => stream.codec_type === "audio") ? 96_000 : 0;
  const rate = Math.min(3_000_000, Math.floor(maxBytes * 8 * 0.88 / duration) - audioRate);
  if (rate < 40_000) throw new Error("El reel supera el presupuesto de vídeo web.");

  try {
    await ffmpeg([
      "-i", source, "-map", "0:V:0", "-map", "0:a:0?",
      "-vf", "scale=w='min(iw,720)':h='min(ih,1280)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
      "-c:v", "libx264", "-threads", "4", "-preset", "fast", "-crf", "23",
      "-maxrate", String(rate), "-bufsize", String(Math.floor(rate / 2)), "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", output,
    ]);
    if ((await stat(output)).size > maxBytes) throw new Error("El reel supera el presupuesto de vídeo web.");
  } catch (error) {
    await rm(output, { force: true });
    throw error;
  }
}

export async function extractWebsitePoster(source: string, output: string): Promise<void> {
  await ffmpeg(["-i", source, "-map", "0:V:0", "-frames:v", "1", "-q:v", "3", output]);
}
