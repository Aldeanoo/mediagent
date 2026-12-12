import { spawn, type ChildProcessByStdio } from "node:child_process";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import type { ProgressFn } from "@mos/schemas";
import { python } from "./process.ts";

const workerDir = fileURLToPath(new URL("../../../workers/local/python/", import.meta.url));

export type WhisperModelKey = { model: string; device: string; computeType: string };

export type WhisperServerStats = {
  pid: number;
  jobs: number;
  loads: number;
  models: WhisperModelKey[];
  rssMb: number | null;
  peakRssMb: number | null;
  lastDevice: string | null;
  vramUsedMb?: number | null;
  vramTotalMb?: number | null;
  vramModelMb?: number | null;
};

export type WhisperClientStats = {
  spawns: number;
  restarts: number;
  recycles: number;
  totalJobs: number;
  totalLoads: number;
  activePid: number | null;
  lastServerStats: WhisperServerStats | null;
};

export type WhisperClientOptions = {
  executable?: string;
  args?: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  maxJobs?: number;
  maxRssMb?: number;
  maxVramMb?: number;
  idleUnloadSec?: number;
  maxModels?: number;
  startupTimeoutMs?: number;
  shutdownTimeoutMs?: number;
};

type ServerMessage =
  | { event: "ready"; pid: number; protocol: number }
  | { id?: string | null; event: "progress"; progress: number; label: string }
  | { id?: string | null; event: "result"; result: unknown; stats?: WhisperServerStats }
  | { id?: string | null; event: "error"; error: string; type?: string; stats?: WhisperServerStats };

class WorkerCrashedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkerCrashedError";
  }
}

type ActiveProcess = {
  child: ChildProcessByStdio<Writable, Readable, Readable>;
  stderr: string;
  closed: Promise<void>;
  exited: boolean;
  loads: number;
  onMessage?: (msg: ServerMessage) => void;
  onCrash?: (error: WorkerCrashedError) => void;
};

function parsePositiveNumber(value: string | undefined, fallback: number): number {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function setProcessRef(proc: ActiveProcess, ref: boolean): void {
  const toggle = (handle: unknown) => {
    const obj = handle as { ref?: () => void; unref?: () => void } | null | undefined;
    if (ref) obj?.ref?.();
    else obj?.unref?.();
  };
  toggle(proc.child);
  toggle(proc.child.stdin);
  toggle(proc.child.stdout);
  toggle(proc.child.stderr);
}

export class WhisperWorkerClient {
  private proc: ActiveProcess | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private queuedCount = 0;
  private nextId = 1;
  private spawns = 0;
  private restarts = 0;
  private recycles = 0;
  private totalJobs = 0;
  private archivedLoads = 0;
  private lastServerStats: WhisperServerStats | null = null;
  private readonly options: WhisperClientOptions;

  constructor(options: WhisperClientOptions = {}) {
    this.options = options;
  }

  private maxJobs(): number {
    return this.options.maxJobs ?? parsePositiveNumber(process.env.MOS_WHISPER_MAX_JOBS, 25);
  }

  private maxRssMb(): number {
    return this.options.maxRssMb ?? parsePositiveNumber(process.env.MOS_WHISPER_MAX_RSS_MB, 4096);
  }

  private maxVramMb(): number {
    return this.options.maxVramMb ?? parsePositiveNumber(process.env.MOS_WHISPER_MAX_VRAM_MB, 5120);
  }

  private startupTimeoutMs(): number {
    return this.options.startupTimeoutMs ?? 30_000;
  }

  private shutdownTimeoutMs(): number {
    return this.options.shutdownTimeoutMs ?? 5_000;
  }

  getStats(): WhisperClientStats {
    return {
      spawns: this.spawns,
      restarts: this.restarts,
      recycles: this.recycles,
      totalJobs: this.totalJobs,
      totalLoads: this.archivedLoads + (this.proc?.loads ?? 0),
      activePid: this.proc && !this.proc.exited ? (this.proc.child.pid ?? null) : null,
      lastServerStats: this.lastServerStats,
    };
  }

  private shouldRecycle(stats: WhisperServerStats): string | null {
    const maxJobs = this.maxJobs();
    if (maxJobs > 0 && stats.jobs >= maxJobs) return "max_jobs";
    const maxRss = this.maxRssMb();
    if (maxRss > 0 && stats.rssMb !== null && stats.rssMb >= maxRss) return "max_rss";
    const maxVram = this.maxVramMb();
    if (maxVram > 0 && stats.vramModelMb != null && stats.vramModelMb >= maxVram) return "max_vram";
    return null;
  }

  private async ensureProcess(): Promise<ActiveProcess> {
    if (this.proc && !this.proc.exited) {
      setProcessRef(this.proc, true);
      return this.proc;
    }
    const executable = this.options.executable ?? python();
    const args = this.options.args ?? ["-B", "-m", "mos_worker", "whisper-server"];
    const env: NodeJS.ProcessEnv = { ...process.env, ...this.options.env };
    if (this.options.idleUnloadSec !== undefined) env.MOS_WHISPER_IDLE_UNLOAD_SEC = String(this.options.idleUnloadSec);
    if (this.options.maxModels !== undefined) env.MOS_WHISPER_MAX_MODELS = String(this.options.maxModels);

    const child = spawn(executable, args, {
      cwd: this.options.cwd ?? workerDir,
      env,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.spawns += 1;

    let resolveClosed!: () => void;
    const closed = new Promise<void>((resolve) => { resolveClosed = resolve; });
    const proc: ActiveProcess = { child, stderr: "", closed, exited: false, loads: 0 };

    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      proc.stderr = (proc.stderr + chunk).slice(-16_384);
    });
    child.stdin.on("error", () => { /* handled via child close */ });

    let readyResolved = false;
    let resolveReady!: () => void;
    let rejectReady!: (error: Error) => void;
    const ready = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    const startupTimer = setTimeout(() => {
      if (readyResolved) return;
      readyResolved = true;
      child.kill();
      rejectReady(new WorkerCrashedError("El proceso de Faster-Whisper no respondió a tiempo al iniciar."));
    }, this.startupTimeoutMs());

    const rl = createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let message: ServerMessage;
      try {
        message = JSON.parse(trimmed) as ServerMessage;
      } catch {
        return;
      }
      if (!readyResolved && message.event === "ready") {
        readyResolved = true;
        clearTimeout(startupTimer);
        resolveReady();
        return;
      }
      proc.onMessage?.(message);
    });

    const markDead = (reason: string) => {
      if (proc.exited) return;
      proc.exited = true;
      clearTimeout(startupTimer);
      rl.close();
      this.archivedLoads += proc.loads;
      proc.loads = 0;
      if (this.proc === proc) this.proc = null;
      const tail = proc.stderr.trim();
      const err = new WorkerCrashedError(tail ? `${reason}\n${tail}` : reason);
      if (!readyResolved) {
        readyResolved = true;
        rejectReady(err);
      }
      proc.onCrash?.(err);
      resolveClosed();
    };

    child.once("error", (error) => markDead(`Error al iniciar Faster-Whisper: ${error.message}`));
    child.once("close", (code, signal) => {
      const detail = signal ? `señal ${signal}` : `código ${code ?? "desconocido"}`;
      markDead(`El proceso de Faster-Whisper terminó inesperadamente (${detail}).`);
    });

    this.proc = proc;
    await ready;
    return proc;
  }

  private async stopProcess(graceful: boolean): Promise<void> {
    const proc = this.proc;
    if (!proc || proc.exited) return;
    setProcessRef(proc, true);
    if (graceful && !proc.child.stdin.destroyed) {
      const id = String(this.nextId++);
      const done = new Promise<void>((resolve) => {
        proc.onMessage = (msg) => {
          if (msg.event !== "ready" && msg.id === id && (msg.event === "result" || msg.event === "error")) {
            if (msg.stats) {
              proc.loads = msg.stats.loads;
              this.lastServerStats = msg.stats;
            }
            resolve();
          }
        };
        proc.onCrash = () => resolve();
      });
      try {
        proc.child.stdin.write(JSON.stringify({ id, op: "shutdown" }) + "\n");
        proc.child.stdin.end();
      } catch { /* ignore */ }
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.all([done, proc.closed]),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, this.shutdownTimeoutMs());
            timer.unref?.();
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
      proc.onMessage = undefined;
      proc.onCrash = undefined;
    }
    if (!proc.exited) {
      try { proc.child.stdin.end(); } catch { /* ignore */ }
      proc.child.kill();
      let killTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          proc.closed,
          new Promise<void>((resolve) => {
            killTimer = setTimeout(resolve, 1_500);
            killTimer.unref?.();
          }),
        ]);
      } finally {
        if (killTimer) clearTimeout(killTimer);
      }
    }
  }

  private sendOnce(
    proc: ActiveProcess,
    payload: Record<string, unknown>,
    options?: { onProgress?: ProgressFn; signal?: AbortSignal },
  ): Promise<{ result: unknown; stats?: WhisperServerStats }> {
    const id = String(this.nextId++);
    let progress = 0;
    let previousLabel = "";

    return new Promise((resolve, reject) => {
      const cleanup = () => {
        proc.onMessage = undefined;
        proc.onCrash = undefined;
        options?.signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        cleanup();
        proc.child.kill();
        reject(options?.signal?.reason ?? new Error("Transcripción cancelada."));
      };
      if (options?.signal?.aborted) {
        onAbort();
        return;
      }
      options?.signal?.addEventListener("abort", onAbort, { once: true });

      proc.onCrash = (error) => {
        cleanup();
        reject(error);
      };

      proc.onMessage = (msg) => {
        if (msg.event === "ready" || msg.id !== id) return;
        if (msg.event === "progress") {
          if (!options?.onProgress) return;
          const next = Math.max(progress, Math.min(1, msg.progress));
          if (next !== progress || previousLabel !== msg.label) {
            progress = next;
            previousLabel = msg.label;
            options.onProgress(progress, previousLabel);
          }
          return;
        }
        if (msg.event === "result") {
          cleanup();
          if (msg.stats) {
            proc.loads = msg.stats.loads;
            this.lastServerStats = msg.stats;
          }
          resolve({ result: msg.result, stats: msg.stats });
          return;
        }
        if (msg.event === "error") {
          cleanup();
          if (msg.stats) {
            proc.loads = msg.stats.loads;
            this.lastServerStats = msg.stats;
          }
          reject(new Error(msg.error));
        }
      };

      try {
        proc.child.stdin.write(JSON.stringify({ id, ...payload }) + "\n");
      } catch (error) {
        cleanup();
        reject(new WorkerCrashedError(`No se pudo escribir al proceso de Faster-Whisper: ${(error as Error).message}`));
      }
    });
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    this.queuedCount += 1;
    const run = this.queue.then(fn, fn);
    this.queue = run.then(() => undefined, () => undefined);
    return run.finally(() => {
      this.queuedCount -= 1;
      if (this.queuedCount === 0 && this.proc && !this.proc.exited) {
        setProcessRef(this.proc, false);
      }
    });
  }

  async transcribe(
    params: { input: string; assetId: string; language?: string; model?: string; computeType?: string; device?: string },
    options?: { onProgress?: ProgressFn; signal?: AbortSignal },
  ): Promise<unknown> {
    return this.enqueue(async () => {
      let attempt = 0;
      for (;;) {
        options?.signal?.throwIfAborted();
        const proc = await this.ensureProcess();
        try {
          const { result, stats } = await this.sendOnce(proc, { op: "transcribe", ...params }, options);
          this.totalJobs += 1;
          if (stats && this.shouldRecycle(stats)) {
            this.recycles += 1;
            await this.stopProcess(true);
          }
          return result;
        } catch (error) {
          if (error instanceof WorkerCrashedError && attempt === 0 && !options?.signal?.aborted) {
            attempt += 1;
            this.restarts += 1;
            await this.stopProcess(false);
            continue;
          }
          if (!(error instanceof WorkerCrashedError) && this.lastServerStats && this.shouldRecycle(this.lastServerStats)) {
            this.recycles += 1;
            await this.stopProcess(true);
          }
          throw error;
        }
      }
    });
  }

  async unload(): Promise<WhisperServerStats | null> {
    return this.enqueue(async () => {
      if (!this.proc || this.proc.exited) return null;
      setProcessRef(this.proc, true);
      const { stats } = await this.sendOnce(this.proc, { op: "unload" });
      return stats ?? null;
    });
  }

  async queryStats(): Promise<WhisperServerStats | null> {
    return this.enqueue(async () => {
      if (!this.proc || this.proc.exited) return null;
      setProcessRef(this.proc, true);
      const { stats } = await this.sendOnce(this.proc, { op: "stats" });
      return stats ?? null;
    });
  }

  async shutdown(): Promise<void> {
    return this.enqueue(async () => {
      await this.stopProcess(true);
    });
  }

  forceKill(): void {
    const proc = this.proc;
    if (!proc || proc.exited) return;
    try { proc.child.stdin.end(); } catch { /* ignore */ }
    proc.child.kill();
  }
}

let defaultClient: WhisperWorkerClient | null = null;
let exitHookInstalled = false;

export function getDefaultWhisperClient(): WhisperWorkerClient {
  if (!defaultClient) {
    defaultClient = new WhisperWorkerClient();
    if (!exitHookInstalled) {
      exitHookInstalled = true;
      process.once("exit", () => {
        defaultClient?.forceKill();
      });
    }
  }
  return defaultClient;
}

export function getWhisperWorkerStats(): WhisperClientStats | null {
  return defaultClient ? defaultClient.getStats() : null;
}

export async function shutdownMediaWorkers(): Promise<void> {
  if (defaultClient) await defaultClient.shutdown();
}
