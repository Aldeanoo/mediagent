import assert from "node:assert/strict";
import { access, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "@mos/mcp";
import { captureWebsite } from "../packages/website/src/screenshot.ts";
import type { LocalWebsiteBuildResult, SiteModel } from "../packages/website/src/types.ts";

const business = process.argv[2] ?? "fuoco-lento";
const server = createServer();
const client = new Client({ name: "e2e-website", version: "1" });
const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();

async function call<T>(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: { business, ...args } }, undefined, { timeout: 55_000 });
  assert(!result.isError && result.structuredContent, `${name}: ${JSON.stringify(result.content)}`);
  return result.structuredContent as T;
}

await server.connect(serverTransport);
await client.connect(clientTransport);
try {
  const started = performance.now();
  const { jobId } = await call<{ jobId: string }>("generate_website");
  let built: LocalWebsiteBuildResult & { processingSeconds: number };
  for (;;) {
    const { done, jobs } = await call<{ done: boolean; jobs: {
      status: string; error?: { message: string }; result?: typeof built;
    }[] }>("wait_for_jobs", { jobIds: [jobId], seconds: 45 });
    if (!done) continue;
    const job = jobs[0]!;
    assert(job.status === "completed" && job.result, job.error?.message);
    built = job.result;
    break;
  }
  const buildWallSeconds = (performance.now() - started) / 1000;
  const site = JSON.parse(await readFile(join(built.projectDir, "src", "data", "site.json"), "utf8")) as SiteModel;
  const video = site.hero.media;
  assert(video?.videoSrc && video.posterSrc && !site.gallery.usingPlaceholders);
  assert(site.gallery.items.some((item) => item.imageSrc && !item.isPlaceholder));
  const { url } = await call<{ url: string }>("preview_website");
  const html = await fetch(url);
  assert(html.ok && (await html.text()).includes('id="hero-reel"'));
  const range = await fetch(new URL(video.videoSrc, url), { headers: { Range: "bytes=0-127" } });
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 128);
  const videoBytes = (await stat(join(built.distDir, video.videoSrc))).size;
  assert(videoBytes <= 8_000_000);
  const panel = await call<{ setWebsite: { posterFile?: string; localPath: string; status: string } }>("get_panel_snapshot");
  assert(panel.setWebsite.posterFile && panel.setWebsite.status === "completed");
  await access(join(process.env.MOS_PANEL_DIR!, panel.setWebsite.posterFile));

  const screenshots = [];
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 1400 }]) {
    const path = join(built.projectDir, `site-${viewport.width}.png`);
    const captureStarted = performance.now();
    const { scrollWidth } = await captureWebsite(built.distDir, path, viewport);
    const png = await readFile(path);
    assert.equal(png.readUInt32BE(16), viewport.width);
    assert.equal(png.readUInt32BE(20), viewport.height);
    assert.equal(scrollWidth, viewport.width, "La página se desborda horizontalmente");
    screenshots.push({ ...viewport, path, seconds: (performance.now() - captureStarted) / 1000 });
  }
  const report = {
    ...built, buildWallSeconds, videoBytes, screenshots, galleryImages: site.gallery.items.length, panel: panel.setWebsite,
  };
  await writeFile(join(built.projectDir, "website-evidence.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await client.close();
  await server.close();
}
