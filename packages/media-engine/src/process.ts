import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { ProgressFn } from "@mos/schemas";

export const ffmpeg = process.env.MOS_FFMPEG ?? "ffmpeg";
export const ffprobe = process.env.MOS_FFPROBE ?? "ffprobe";
export const python = () => process.env.MOS_PYTHON ?? "python";

/** A media tool ran past its time limit: the file was not judged, this device was too slow or the tool hung. */
export class MediaTimeout extends Error {
  readonly code = "media_timeout";

  /** `setting`: the environment variable that sets `timeoutMs`, for a message that does not carry the executable's path. */
  constructor(executable: string, readonly timeoutMs: number, readonly setting?: string) {
    super(`${executable} no terminó en ${Math.ceil(timeoutMs / 1000)} s` + (setting ? `; amplía ${setting} si el equipo es lento.` : "."));
    this.name = "MediaTimeout";
  }
}

function timeoutSetting(name: string, fallbackMs: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallbackMs;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} debe ser un número de milisegundos mayor que 0.`);
  return value;
}

/** Time limits of the media tools, read on each call so a change in the environment applies at once. */
export const mediaTimeouts = {
  /** ffprobe of one file; it only reads headers. */
  probe: () => ({ ms: timeoutSetting("MOS_PROBE_TIMEOUT_MS", 60_000), setting: "MOS_PROBE_TIMEOUT_MS" }),
  /** Decoding every frame of a video, up to a 500 MB 4K upload on a slow device. */
  decode: () => ({ ms: timeoutSetting("MOS_DECODE_TIMEOUT_MS", 20 * 60_000), setting: "MOS_DECODE_TIMEOUT_MS" }),
};

type ProcessOptions = {
  cwd?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  abortThroughStdin?: boolean;
  /** the environment variable that sets `timeoutMs`, named in the timeout error */
  timeoutSetting?: string;
  onLine?: (line: string) => void;
  onErrorLine?: (line: string) => void;
};

export function run(executable: string, args: string[], options: ProcessOptions = {}): Promise<string> {
  const { onLine, onErrorLine, timeoutMs, timeoutSetting: setting, abortThroughStdin, cwd, signal } = options;
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn(executable, args, {
      cwd, signal: abortThroughStdin ? undefined : signal,
      windowsHide: true,
      stdio: [abortThroughStdin ? "pipe" : "ignore", "pipe", "pipe"],
    });
    if (!child.stdout || !child.stderr) {
      child.kill();
      throw new Error("No se pudieron abrir los canales del proceso.");
    }
    let stdout = "";
    let stderr = "";
    let failure: unknown;
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      if (!abortThroughStdin) {
        child.kill();
        return;
      }
      child.stdin?.end();
      fallback ??= setTimeout(() => child.kill(), 3000).unref();
    };
    const abort = () => {
      failure ??= signal?.reason;
      stop();
    };
    if (abortThroughStdin) {
      child.stdin?.on("error", () => {});
      signal?.addEventListener("abort", abort, { once: true });
    }
    const timeout = timeoutMs === undefined ? undefined : setTimeout(() => {
      failure ??= new MediaTimeout(executable, timeoutMs, setting);
      stop();
    }, timeoutMs);
    child.once("error", (error) => { failure ??= error; });
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-16_384);
    });
    const watch = (input: NodeJS.ReadableStream, handler?: (line: string) => void) => {
      if (handler) createInterface({ input }).on("line", (line) => {
        try {
          handler(line);
        } catch (error) {
          failure = error;
          child.kill();
        }
      });
    };
    watch(child.stdout, onLine);
    watch(child.stderr, onErrorLine);
    child.once("close", (code) => {
      clearTimeout(timeout);
      clearTimeout(fallback);
      if (abortThroughStdin) signal?.removeEventListener("abort", abort);
      if (failure) reject(failure);
      else if (code !== 0) reject(new Error(executable + " exited with " + code + "\n" + stderr.trim()));
      else resolve(stdout);
    });
  });
}

export const ffmpegBase = ["-hide_banner", "-nostdin", "-loglevel", "error", "-y"];

export function progressReader(duration: number, callback?: ProgressFn, label?: string) {
  let last = 0;
  return (line: string) => {
    if (!callback || !line.startsWith("out_time_us=") || duration <= 0) return;
    const value = Math.min(0.99, Number(line.slice("out_time_us=".length)) / 1e6 / duration);
    if (Number.isFinite(value) && value > last) {
      last = value;
      callback(last, label);
    }
  };
}
