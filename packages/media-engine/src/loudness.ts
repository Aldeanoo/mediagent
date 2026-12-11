import { ffmpeg, run } from "./process.ts";

type FfmpegRunner = (argv: string[], onErrorLine?: (line: string) => void) => Promise<unknown>;
const targetLufs = -14;
const limiter = "aresample=192000,alimiter=limit=0.82:attack=1:release=18:level=false:latency=true,aresample=48000";

async function measure(path: string, execute: FfmpegRunner, prefilter?: string) {
  const meter = "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json";
  let stderr = "";
  await execute([
    "-hide_banner", "-nostdin", "-i", path, "-map", "0:a:0", "-vn",
    "-af", prefilter ? prefilter + "," + meter : meter, "-f", "null", "-",
  ], (line) => { stderr += line + "\n"; });
  const stats = JSON.parse(stderr.slice(stderr.lastIndexOf("{"), stderr.lastIndexOf("}") + 1)) as {
    input_i: string; input_tp: string;
  };
  return { lufs: Number(stats.input_i), peak: Number(stats.input_tp) };
}

export async function masterFilter(path: string, commands: string[][], signal?: AbortSignal): Promise<string> {
  const execute: FfmpegRunner = (argv, onErrorLine) => {
    commands.push(argv);
    return run(ffmpeg, argv, { signal, onErrorLine });
  };
  const raw = await measure(path, execute);
  if (!Number.isFinite(raw.lufs)) return "anull";

  const clamp = (gain: number) => Math.max(-60, Math.min(30, gain));
  let gain = clamp(targetLufs - raw.lufs);
  if (raw.peak + gain <= -1.75) return "volume=" + gain + "dB";
  let best = "";
  let bestError = Infinity;
  for (let attempt = 0; attempt < 4; attempt++) {
    const filter = "volume=" + gain + "dB," + limiter;
    const mastered = await measure(path, execute, filter);
    const difference = targetLufs - mastered.lufs;
    if (Math.abs(difference) < bestError) {
      bestError = Math.abs(difference);
      best = filter;
    }
    if (bestError <= .65 || gain >= 30 && difference > 0) break;
    const next = clamp(gain + difference * 1.8);
    if (!Number.isFinite(next) || Math.abs(next - gain) < .05) break;
    gain = next;
  }
  return best || limiter;
}
