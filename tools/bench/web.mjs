import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const lock = path.join(process.env.LOCALAPPDATA ?? "C:/Users/Aldea/AppData/Local", "Temp", "mos-bench.lock");
while (true) {
  try { mkdirSync(lock); break; }
  catch (error) {
    if (error.code !== "EEXIST") throw error;
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
}
writeFileSync(path.join(lock, "owner"), "perf/web-ai\n");
const web = path.join(root, "apps/web");
const dist = ".next-bench";
const restore = new Map();
for (const name of ["next-env.d.ts", "tsconfig.json"]) {
  const file = path.join(web, name);
  restore.set(file, readFileSync(file));
}
try {
  const result = spawnSync("pnpm", ["exec", "next", "build"], {
    cwd: web, stdio: "inherit", env: { ...process.env, NEXT_DIST_DIR: dist }, shell: process.platform === "win32",
  });
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  else {
    const output = path.join(web, dist);
    const manifest = JSON.parse(readFileSync(path.join(output, "build-manifest.json"), "utf8"));
    const common = [...manifest.polyfillFiles, ...manifest.rootMainFiles].filter((file) => file.endsWith(".js"));
    const commonBytes = common.reduce((sum, file) => sum + statSync(path.join(output, file)).size, 0);
    console.log(JSON.stringify({
      distDir: dist,
      commonFirstLoadJsBytes: commonBytes,
      note: "Shared first-load JS from Next build-manifest; route-specific App Router chunks are listed in route diagnostics.",
      routes: ["/", "/en", "/auth/login", "/app", "/app/studio", "/app/analytics", "/app/settings"],
      routeFiles: Object.keys(manifest.pagesChunkGroupBootstrapParams ?? {}),
    }, null, 2));
  }
} finally {
  for (const [file, contents] of restore) writeFileSync(file, contents);
  rmSync(path.join(web, dist), { recursive: true, force: true });
  rmSync(lock, { recursive: true, force: true });
}
