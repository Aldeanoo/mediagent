import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StyleReference, newId } from "@mos/schemas";
import { Workspace, writeJson } from "@mos/workspace";
import { importFiles } from "@mos/core";

const visual = {
  framing: "Primer plano", cameraMovement: "Mano", subtitleStyle: { style: "none" },
  structure: { hook: "Abrir en acción", development: "Mostrar proceso", closing: "Mostrar resultado" },
  colorGrade: "Cálido", music: "Sin música", summary: "Breve y cálido",
};

test("style tools verify local inspection paths, version edits, attachment and deletion", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mos-style-tools-"));
  vi.stubEnv("MOS_WORKSPACES_DIR", dir);
  vi.stubEnv("MOS_IMPORT_ROOTS", dir);
  const business = "test-styles";
  const ws = await Workspace.create({ business: { slug: business, name: "Estilos" } as never }, dir);
  const { createServer } = await import("../src/server.ts");
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "style-test", version: "1" });
  const server = createServer();
  await server.connect(a);
  await client.connect(b);
  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: { business, ...args } });
  try {
    expect((await call("add_style_reference", { filePath: "bad.mp4", url: "https://youtu.be/abcdefghijk", userBrief: "Ritmo" })).isError).toBe(true);
    expect((await call("add_style_reference", { url: "http://localhost/a.mp4", userBrief: "Ritmo" })).isError).toBe(true);

    // Precomputed metrics fixture isolates MCP behavior from FFmpeg and Whisper.
    const referenceId = newId("styleReference");
    const path = "references/" + referenceId + "/fixture";
    const frame = path + "/frame-001.jpg";
    const sheet = path + "/contact.jpg";
    await mkdir(ws.p(path), { recursive: true });
    const now = new Date().toISOString();
    await writeJson(ws.p("references", referenceId, "reference.json"), StyleReference.parse({
      id: referenceId, businessId: (await ws.business()).id, source: { kind: "link", url: "https://youtu.be/abcdefghijk", platform: "youtube" },
      status: "awaiting_visual", userBrief: "Imita el ritmo", createdAt: now, updatedAt: now,
      metrics: { schemaVersion: 1, shotStats: { count: 1, cutsPerMin: 0, meanShotSec: 1.2, medianShotSec: 1.2, p10ShotSec: 1.2, p90ShotSec: 1.2 } },
      contactSheetPath: sheet, keyframes: [{ path: frame, shotIndex: 0, reason: "shot", atSec: .6 }],
    }));
    expect((await call("record_style_analysis", { referenceId, visual })).isError).toBe(true);
    await writeFile(ws.p(frame), "test fixture");
    await ws.addSource(dir);
    const intake = await importFiles(ws, [ws.p(frame)]);
    expect(intake.imported).toEqual([]);
    expect(intake.skipped[0]?.reason).toMatch(/privados/);
    await writeFile(ws.p(sheet), "test fixture");
    const result = await call("get_style_reference", { referenceId });
    expect(result.structuredContent).toMatchObject({ status: "awaiting_visual", visualFilesAvailable: true,
      keyframes: [{ path: frame, absolutePath: ws.p(frame) }] });
    const recorded = (await call("record_style_analysis", { referenceId, visual, name: "Cocina" })).structuredContent!;
    expect(recorded).toMatchObject({ status: "ready", version: 2 });
    expect((await call("update_style_profile", { styleReferenceId: referenceId, profile: recorded.profile, expectedVersion: 1 })).isError).toBe(true);
    expect((await call("update_style_profile", { styleReferenceId: referenceId, profile: recorded.profile, expectedVersion: 2 })).structuredContent)
      .toMatchObject({ version: 3 });
    const saved = (await call("save_business_style", { referenceId, name: "Cocina" })).structuredContent!;
    expect(saved).toMatchObject({ name: "Cocina", referenceIds: [referenceId] });
    expect((await call("list_styles")).structuredContent).toMatchObject({ styles: [{ id: saved.id }] });
    const campaign = await ws.createCampaign({ title: "Lote", objective: "Probar" });
    const piece = await ws.createContent({ campaignId: campaign.id, title: "Reel", kind: "reel" });
    expect((await call("apply_style_to_content", { contentId: piece.id, styleId: saved.id })).structuredContent).toMatchObject({ styleId: saved.id });
    expect((await call("get_content", { contentId: piece.id })).structuredContent).toMatchObject({ style: { profile: { name: "Cocina" } } });
    expect((await call("delete_style_reference", { referenceId })).structuredContent).toEqual({ deleted: true });
    expect((await call("get_style_reference", { referenceId })).isError).toBe(true);
    await expect(access(ws.p("references", referenceId))).rejects.toMatchObject({ code: "ENOENT" });
    expect((await call("list_styles")).structuredContent).toMatchObject({ styles: [{ id: saved.id, referenceIds: [] }], references: [] });
  } finally {
    await client.close();
    await server.close();
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});
