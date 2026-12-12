import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const [kind = "ai", ...args] = process.argv.slice(2);
if (!["ai", "web", "build"].includes(kind)) throw new Error("Choose ai, web or build.");
const lock = "C:/Users/Aldea/AppData/Local/Temp/mos-bench.lock";
while (true) {
  try {
    mkdirSync(lock);
    writeFileSync(path.join(lock, "owner.txt"), `perf/web-ai ${kind}\n`);
    break;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
}
try {
  if (kind === "build") {
    const result = spawnSync("pnpm", ["--filter", "@mos/web", "build"], {
      cwd: process.cwd(), stdio: "inherit", shell: process.platform === "win32",
      env: { ...process.env, NEXT_PUBLIC_API_MOCK: "1" },
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } else {
    const command = kind === "ai" ? ["--import", "tsx", "tools/bench/ai.mjs", ...args] : ["tools/bench/web.mjs"];
    const result = spawnSync(process.execPath, command, { cwd: process.cwd(), stdio: "inherit", env: process.env });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
} finally {
  rmSync(lock, { recursive: true, force: true });
}
