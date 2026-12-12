import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const web = path.join(root, "apps/web");
const dist = ".next-bench";
const port = await new Promise((resolve, reject) => {
  const listener = createServer();
  listener.once("error", reject);
  listener.listen(0, "127.0.0.1", () => {
    const assigned = listener.address().port;
    listener.close((error) => error ? reject(error) : resolve(assigned));
  });
});
const baseURL = `http://127.0.0.1:${port}`;
const routes = ["/", "/auth/login", "/app", "/app/studio", "/app/analytics", "/app/settings"];
const restore = new Map();
let server;
for (const name of ["next-env.d.ts", "tsconfig.json"]) {
  const file = path.join(web, name);
  restore.set(file, readFileSync(file));
}
const env = { ...process.env, NEXT_DIST_DIR: dist, NEXT_PUBLIC_API_MOCK: "1", NEXT_TELEMETRY_DISABLED: "1" };
const run = (command, args, options) => {
  const result = spawnSync(command, args, { stdio: "inherit", shell: process.platform === "win32", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed with status ${result.status}`);
};
try {
  rmSync(path.join(web, dist), { recursive: true, force: true });
  run("pnpm", ["exec", "next", "build"], { cwd: web, env });
  server = spawn("pnpm", ["exec", "next", "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: web, env, stdio: "ignore", shell: process.platform === "win32", windowsHide: true,
  });
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    try { const response = await fetch(baseURL); if (response.ok) { ready = true; break; } } catch {}
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error("Production Next server did not become ready.");

  const requireE2E = createRequire(new URL("../../tests/e2e/package.json", import.meta.url));
  const { chromium } = requireE2E("@playwright/test");
  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    for (const route of routes) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.addInitScript(() => {
        window.__bench = { lcp: null, longTasks: 0 };
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) window.__bench.lcp = entry.startTime;
        }).observe({ type: "largest-contentful-paint", buffered: true });
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) window.__bench.longTasks += Math.max(0, entry.duration - 50);
        }).observe({ type: "longtask", buffered: true });
      });
      const response = await page.goto(baseURL + route, { waitUntil: "load", timeout: 45_000 });
      if (!response?.ok()) throw new Error(`${route} returned ${response?.status() ?? "no response"}`);
      await page.waitForTimeout(1200);
      const data = await page.evaluate(() => {
        const resources = performance.getEntriesByType("resource")
          .filter((entry) => entry.name.includes("/_next/") && /\.js(?:\?|$)/.test(entry.name))
          .map((entry) => ({ url: new URL(entry.name).pathname, transfer: entry.transferSize,
            encoded: entry.encodedBodySize, decoded: entry.decodedBodySize }));
        const unique = [...new Map(resources.map((entry) => [entry.url, entry])).values()];
        return { resources: unique, lcp_ms: window.__bench.lcp, tbt_ms: window.__bench.longTasks };
      });
      const appPath = route === "/" ? "page" : `${route.slice(1)}/page`;
      const manifestPath = path.join(web, dist, "server", "app", appPath, "build-manifest.json");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      const pageKey = Object.keys(manifest.pagesChunkGroupBootstrapParams ?? {}).find((key) => key === `/${appPath}`);
      const manifestFiles = [...new Set([
        ...(manifest.polyfillFiles ?? []), ...(manifest.rootMainFiles ?? []),
        ...(pageKey ? manifest.pagesChunkGroupBootstrapParams[pageKey].otherChunks : []),
      ].filter((file) => file.endsWith(".js")))];
      const manifestBytes = manifestFiles.reduce((sum, file) => sum + statSync(path.join(web, dist, file)).size, 0);
      const moduleHints = data.resources.map(({ url }) => {
        const file = path.join(web, dist, url.replace(/^\/_next\//, ""));
        const source = readFileSync(file, "utf8");
        return { url, modules: [...new Set(source.match(/(?:apps\/web|packages\/[^/]+)\/[A-Za-z0-9_./-]+\.(?:tsx?|jsx?)/g) ?? [])].slice(0, 20) };
      });
      const largestChunks = [...data.resources].sort((a, b) => b.decoded - a.decoded).slice(0, 8);
      results.push({ route, status: response.status(), manifest_first_load: {
        js_bytes: manifestBytes, js_kb: Math.round(manifestBytes / 1024 * 10) / 10, files: manifestFiles,
      }, js: {
        resource_count: data.resources.length,
        transfer_bytes: data.resources.reduce((sum, item) => sum + item.transfer, 0),
        encoded_bytes: data.resources.reduce((sum, item) => sum + item.encoded, 0),
        decoded_bytes: data.resources.reduce((sum, item) => sum + item.decoded, 0),
        largest_chunks: largestChunks.map((chunk) => ({ ...chunk,
          modules: moduleHints.find((item) => item.url === chunk.url)?.modules ?? [],
        })),
      }, lcp_ms: data.lcp_ms, tbt_ms: data.tbt_ms });
      await context.close();
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({ distDir: dist, baseURL, routes: results }, null, 2));
} finally {
  if (server) {
    server.kill();
    if (process.platform === "win32" && server.pid) spawnSync("taskkill", ["/pid", String(server.pid), "/t", "/f"], { stdio: "ignore" });
  }
  for (const [file, contents] of restore) writeFileSync(file, contents);
  rmSync(path.join(web, dist), { recursive: true, force: true });
}
