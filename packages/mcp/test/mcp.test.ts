import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { MediaAsset, newId } from "@mos/schemas";
import { Workspace } from "@mos/workspace";

const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);

describe("MCP server", () => {
  it("returns complete media, content, and job lists unless a media limit is requested", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mos-mcp-lists-"));
    process.env.MOS_WORKSPACES_DIR = dir;
    const ws = await Workspace.create({ business: { slug: "full-lists", name: "Full lists" } as never }, dir);
    const businessId = (await ws.business()).id;
    await ws.upsertAssets(Array.from({ length: 101 }, (_, index) => MediaAsset.parse({
      id: newId("asset"), businessId, sha256: index.toString(16).padStart(64, "0"), kind: "video",
      fileName: `clip-${index}.mov`, sizeBytes: 120, probe: { width: 720, height: 1280 }, importedAt: new Date().toISOString(),
    })));
    const campaign = await ws.createCampaign({ title: "Lote", objective: "Pruebas" });
    for (let index = 0; index < 3; index++) await ws.createContent({ campaignId: campaign.id, kind: "reel", title: `Pieza ${index}` });
    const jobs: string[] = [];
    for (let index = 0; index < 31; index++) {
      const { job } = await ws.createJob({ type: "proxy", input: { index }, idempotencyKey: `full-list-${index}` });
      await ws.updateJob(job.id, { status: "processing" });
      await ws.updateJob(job.id, { status: "completed", result: { ok: true } });
      jobs.push(job.id);
    }

    const { createServer } = await import("../src/server.ts");
    const [a, b] = InMemoryTransport.createLinkedPair();
    const server = createServer();
    await server.connect(a);
    const client = new Client({ name: "list-test", version: "0" });
    await client.connect(b);
    const media = await client.callTool({ name: "list_media", arguments: { business: "full-lists" } });
    expect((media.structuredContent as { assets: unknown[] }).assets).toHaveLength(101);
    const limited = await client.callTool({ name: "list_media", arguments: { business: "full-lists", limit: 25 } });
    expect((limited.structuredContent as { assets: unknown[] }).assets).toHaveLength(25);
    const contents = await client.callTool({ name: "list_contents", arguments: { business: "full-lists" } });
    expect((contents.structuredContent as { contents: unknown[] }).contents).toHaveLength(3);
    const statuses = await client.callTool({ name: "get_job_status", arguments: { business: "full-lists" } });
    expect((statuses.structuredContent as { jobs: unknown[] }).jobs).toHaveLength(31);
    const waited = await client.callTool({ name: "wait_for_jobs", arguments: { business: "full-lists", jobIds: jobs, seconds: 1 } });
    expect((waited.structuredContent as { jobs: unknown[] }).jobs).toHaveLength(31);
    await client.close();
    await server.close();
  }, 30_000);

  it("lists tools and runs onboarding → rules with image attachments", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mos-mcp-"));
    process.env.MOS_WORKSPACES_DIR = dir;
    const { createServer } = await import("../src/server.ts");
    const [a, b] = InMemoryTransport.createLinkedPair();
    const server = createServer();
    await server.connect(a);
    const client = new Client({ name: "test", version: "0" });
    await client.connect(b);
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toEqual(expect.arrayContaining(["get_business", "render_preview", "request_changes", "get_panel_snapshot", "get_contact_sheet"]));
    const created = await client.callTool({ name: "create_business", arguments: { business: { slug: "fuoco-lento", name: "Pizzeria Fuoco Lento", isExample: true, languages: { ui: "es", content: "it" } }, rules: [{ text: "El pizzaiolo aparece y habla", scope: "video" }] } });
    expect(created.isError).toBeFalsy();

    const refImage = join(dir, "ref-do.png");
    await writeFile(refImage, TINY_PNG);
    const added = await client.callTool({
      name: "add_rule",
      arguments: {
        text: "Encuadrar la pala entrando al horno",
        scope: "video",
        attachments: [{ sourcePath: refImage, kind: "do", caption: "Así sí: llama visible" }],
      },
    });
    expect(added.isError).toBeFalsy();
    const addedData = added.structuredContent as { attachments: Array<{ localPath?: string; absolutePath?: string; kind: string }> };
    expect(addedData.attachments).toHaveLength(1);
    expect(addedData.attachments[0]?.localPath).toMatch(/^rules\/attachments\/att_/);
    expect(addedData.attachments[0]?.absolutePath).toContain("rules");

    const got = await client.callTool({ name: "get_business", arguments: {} });
    const data = got.structuredContent as {
      activeRules: Array<{ attachments: Array<{ localPath?: string; absolutePath?: string; kind: string }> }>;
      contextMarkdown: string;
    };
    expect(data.activeRules).toHaveLength(2);
    expect(data.activeRules[1]?.attachments[0]?.localPath).toMatch(/^rules\/attachments\/att_/);
    expect(data.activeRules[1]?.attachments[0]?.absolutePath).toContain("rules");
    expect(data.contextMarkdown).toContain("Imagen (así sí)");

    const updated = await client.callTool({
      name: "update_business",
      arguments: { social_links: { instagram: "@fuocolento", youtube: "@FuocoLentoTV", website: "fuocolento.example" } },
    });
    expect(updated.isError).toBeFalsy();
    const afterUpdate = await client.callTool({ name: "get_business", arguments: {} });
    const updatedData = afterUpdate.structuredContent as { business: { socialLinks: Record<string, string> } };
    expect(updatedData.business.socialLinks).toMatchObject({
      instagram: "https://instagram.com/fuocolento",
      youtube: "https://youtube.com/@FuocoLentoTV",
      website: "https://fuocolento.example",
    });
    const bad = await client.callTool({ name: "import_media", arguments: { folder: "C:/not-authorized" } });
    expect(bad.isError).toBe(true);
  });
});
