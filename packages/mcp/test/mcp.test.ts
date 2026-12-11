import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

describe("MCP server", () => {
  it("lists tools and runs onboarding → rules", async () => {
    process.env.MOS_WORKSPACES_DIR = await mkdtemp(join(tmpdir(), "mos-mcp-"));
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
    const got = await client.callTool({ name: "get_business", arguments: {} });
    const data = got.structuredContent as { activeRules: unknown[]; business: { socialLinks: Record<string, string> } };
    expect(data.activeRules).toHaveLength(1);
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
