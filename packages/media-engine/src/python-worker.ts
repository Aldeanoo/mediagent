import { fileURLToPath } from "node:url";
import { python, run } from "./process.ts";

const workerDir = fileURLToPath(new URL("../../../workers/local/python/", import.meta.url));

export function runPython(args: string[], options?: { signal?: AbortSignal; onErrorLine?: (line: string) => void }) {
  return run(python(), ["-B", "-m", "mos_worker", ...args], { cwd: workerDir, ...options });
}
