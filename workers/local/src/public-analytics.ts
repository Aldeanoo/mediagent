import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { AnalyticsIngestBatch, ExtensionProfile, type Job } from "@mos/schemas";
import { z } from "zod";
import type { LocalWorkerDeps } from "./index.ts";

const pythonDir = fileURLToPath(new URL("../python/", import.meta.url));

export async function collectPublicAnalytics(job: Job, deps: LocalWorkerDeps) {
  const { profiles } = z.object({ profiles: z.array(ExtensionProfile).max(50) }).parse(job.input);
  const enabled = profiles.filter((profile) => profile.enabled);
  deps.onProgress?.(0, "Leyendo perfiles públicos");
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = execFile(
      process.env.MOS_PYTHON || "python",
      ["-B", "-m", "mos_worker.public_analytics"],
      { cwd: pythonDir, maxBuffer: 8 * 1024 ** 2, signal: deps.signal, windowsHide: true },
      (error, output) => error ? reject(new Error("Falló el lector público del trabajador local.", { cause: error })) : resolve(output),
    );
    child.stdin?.on("error", reject);
    child.stdin?.end(JSON.stringify(enabled) + "\n");
  });
  const result = z.object({ batches: z.array(AnalyticsIngestBatch).max(2) }).parse(JSON.parse(stdout));
  deps.onProgress?.(1, "Lectura pública terminada");
  return result;
}
