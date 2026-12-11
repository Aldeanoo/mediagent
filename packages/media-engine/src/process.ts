import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { ProgressFn } from "@mos/schemas";

export const ffmpeg = process.env.MOS_FFMPEG ?? "ffmpeg";
export const ffprobe = process.env.MOS_FFPROBE ?? "ffprobe";
export const python = () => process.env.MOS_PYTHON ?? "python";

type ProcessOptions = {
  cwd?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  onLine?: (line: string) => void;
  onErrorLine?: (line: string) => void;
};

export function run(executable: string, args: string[], options: ProcessOptions = {}): Promise<string> {
  const { onLine, onErrorLine, timeoutMs, ...spawnOptions } = options;
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      ...spawnOptions,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let failure: unknown;
    const timeout = timeoutMs === undefined ? undefined : setTimeout(() => {
      failure = new Error(executable + " exceeded its time limit");
      child.kill();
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
