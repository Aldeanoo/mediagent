import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it, vi } from "vitest";
import { createServer } from "../src/server.ts";

it("queues a website build, reports its files, and reuses the served preview over MCP", async () => {
  const root = await mkdtemp(join(tmpdir(), "mos-mcp-website-"));
  vi.stubEnv("MOS_WORKSPACES_DIR", root);
  vi.stubEnv("MOS_WEBSITE_BROWSER", join(root, "browser-not-installed"));
  const server = createServer();
  const client = new Client({ name: "website-test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  const call = (name: string, args: Record<string, unknown> = {}) =>
    client.callTool({ name, arguments: args }, undefined, { timeout: 55_000 });

  try {
    expect((await client.listTools()).tools.map(({ name }) => name)).toEqual(expect.arrayContaining([
      "generate_website", "preview_website",
    ]));
    const business = { slug: "web-mcp", name: "Obrador MCP", languages: { ui: "es", content: "it" } };
    expect((await call("create_business", { business })).isError).toBeFalsy();
    expect((await call("preview_website")).isError).toBe(true);
    expect((await call("generate_website", { outDir: "inventory" })).isError).toBe(true);

    const options = { outDir: "website/edition", locale: "es", themeVariant: "modern", siteUrl: "https://obrador.example" };
    const queued = await call("generate_website", options);
    expect(queued.structuredContent).toMatchObject({ type: "build_website", status: "queued" });
    const jobId = queued.structuredContent?.jobId;
    const waited = await call("wait_for_jobs", { jobIds: [jobId], seconds: 45 });
    const distDir = join(root, business.slug, "website", "edition", "dist");
    const previewPath = join(distDir, "index.html");
    expect(waited.structuredContent).toMatchObject({
      done: true,
      jobs: [{ jobId, status: "completed", result: {
        distDir, previewPath, pages: ["/"], sizeBytes: expect.any(Number), warnings: expect.any(Array), builtAt: expect.any(String),
      } }],
    });
    expect(await readFile(previewPath, "utf8")).toContain("https://obrador.example");
    const preview = await call("preview_website");
    const { url, port } = preview.structuredContent as { url: string; port: number };
    expect(preview.structuredContent).toMatchObject({ url: `http://127.0.0.1:${port}`, distDir });
    expect((await call("preview_website", { port })).structuredContent).toEqual(preview.structuredContent);
    expect(await (await fetch(url)).text()).toContain("Obrador MCP");

    const rebuilt = await call("generate_website", { ...options, waitSeconds: 30 });
    expect(rebuilt.structuredContent).toMatchObject({ status: "completed", previewPath, pages: ["/"], sizeBytes: expect.any(Number) });
    expect(rebuilt.structuredContent?.jobId).not.toBe(jobId);
  } finally {
    await client.close();
    await server.close();
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
}, 90_000);
