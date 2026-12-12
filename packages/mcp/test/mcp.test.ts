import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { MediaAsset, newId } from "@mos/schemas";
import { Workspace } from "@mos/workspace";

const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);

const hash = async (path: string) => createHash("sha256").update(await readFile(path)).digest("hex");

describe("MCP server", () => {
  it("create_campaign applies the same input rules as the API", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mos-mcp-campaign-"));
    process.env.MOS_WORKSPACES_DIR = dir;
    const ws = await Workspace.create({ business: { slug: "campaign-rules", name: "Campaign rules" } as never }, dir);
    const { createServer } = await import("../src/server.ts");
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer().connect(a);
    const client = new Client({ name: "campaign-test", version: "0" });
    await client.connect(b);
    const create = (title: string) => client.callTool({ name: "create_campaign", arguments: { business: "campaign-rules", title, objective: "Reels" } });
    expect((await create("")).isError).toBe(true);
    expect((await create("   ")).isError).toBe(true);
    expect((await create("x".repeat(121))).isError).toBe(true);
    expect(await ws.campaigns()).toHaveLength(0);
    const ok = await create("  Verano  ");
    expect(ok.isError).toBeFalsy();
    expect((await ws.campaigns())[0]).toMatchObject({ title: "Verano" });
  });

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
    expect(tools).toEqual(expect.arrayContaining(["get_business", "render_preview", "request_changes", "use_revision", "get_panel_snapshot", "get_contact_sheet"]));
    for (const removed of ["approve_revision", "render_final", "reopen_legacy_revision"]) expect(tools).not.toContain(removed);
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

  it("reworks the current version and puts the chosen one in use", async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), "mos-mcp-versions-")));
    process.env.MOS_WORKSPACES_DIR = dir;
    vi.stubEnv("MOS_IMPORT_ROOTS", dir);
    const { createServer } = await import("../src/server.ts");
    const { setEngine } = await import("@mos/core");
    const write = async (path: string) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, "video");
      return path;
    };
    const unused = async (): Promise<never> => { throw new Error("Not used in this test"); };
    setEngine({
      detectHardware: unused, makeProxy: unused, makeContactSheet: unused, transcribe: unused, enhancePhoto: unused, importVersion: unused,
      probe: async (path) => ({ sha256: await hash(path), sizeBytes: 5, kind: "video", probe: { durationSec: 10, hasAudio: false, width: 1080, height: 1920, rotation: 0 } }),
      validatePlan: async () => ({ ok: true, estimatedDurationSec: 5 }),
      render: async (_plan, kind, ctx) => {
        const outputPath = await write(join(ctx.outDir, `${kind}.mp4`));
        return { outputPath, posterPath: await write(join(ctx.outDir, "poster.jpg")), storyboardPaths: [], commands: [],
          deliverable: { kind, location: "local", mime: "video/mp4", width: 720, height: 1280, sizeBytes: 5, sha256: await hash(outputPath) } };
      },
      verify: async (path) => ({ passed: true, fileSha256: await hash(path), checks: [], at: new Date().toISOString() }),
    });
    const server = createServer();
    const client = new Client({ name: "versions-test", version: "0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    await client.connect(b);
    const call = async <T>(name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      const [text] = result.content as Array<{ text: string }>;
      return { error: result.isError ? JSON.parse(text!.text).error.code as string : undefined, data: result.structuredContent as T };
    };
    const finish = async (jobId: string) => {
      const { data } = await call<{ jobs: Array<{ status: string }> }>("wait_for_jobs", { jobIds: [jobId], seconds: 30 });
      expect(data.jobs[0]?.status).toBe("completed");
    };

    await call("create_business", { business: { slug: "versions", name: "Versions", languages: { ui: "es", content: "it" } } });
    const folder = join(dir, "footage");
    await write(join(folder, "take.mov"));
    await call("add_source_folder", { path: folder });
    await finish((await call<{ jobId: string }>("import_media", { folder })).data.jobId);
    const { data: { assets: [asset] } } = await call<{ assets: Array<{ id: string }> }>("list_media");
    const { data: campaign } = await call<{ id: string }>("create_campaign", { title: "Lote", objective: "Reels" });
    const { data: { id: contentId } } = await call<{ id: string }>("create_content", { campaignId: campaign.id, kind: "reel", title: "Horno" });

    type Preview = { jobId: string; revision: { id: string; number: number } };
    const plan = { title: "Horno", clips: [{ assetId: asset!.id, start: 0, end: 5 }] };
    const first = (await call<Preview>("render_preview", { contentId, plan })).data;
    await finish(first.jobId);
    const reworked = (await call<Preview>("render_preview", { contentId, plan: { ...plan, title: "Horno lento" }, mode: "replace" })).data;
    expect(reworked.revision).toEqual(first.revision);
    await finish(reworked.jobId);

    const revisionId = first.revision.id;
    type Chosen = { content: Record<string, unknown>; job?: { jobId: string } };
    const chosen = (await call<Chosen>("use_revision", { contentId, revisionId })).data;
    expect(chosen.content).toMatchObject({ pendingUseRevisionId: revisionId });
    await finish(chosen.job!.jobId);
    const { data: list } = await call<{ contents: unknown[] }>("list_contents");
    expect(list.contents).toEqual([expect.objectContaining({ status: "ready", currentRevisionId: revisionId, inUseRevisionId: revisionId })]);
    expect((await call<Chosen>("use_revision", { contentId, revisionId })).data.job).toBeUndefined();
    expect((await call("render_preview", { contentId, plan, mode: "replace" })).error).toBe("version_in_use");
    await client.close();
    await server.close();
    vi.unstubAllEnvs();
  }, 40_000);

  it("uploads a video from an authorized folder as the next version", async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), "mos-mcp-upload-")));
    process.env.MOS_WORKSPACES_DIR = dir;
    vi.stubEnv("MOS_IMPORT_ROOTS", dir);
    const { createServer } = await import("../src/server.ts");
    const { setEngine } = await import("@mos/core");
    setEngine(null);
    const server = createServer();
    const client = new Client({ name: "upload-test", version: "0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    await client.connect(b);
    const call = async <T>(name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      const [text] = result.content as Array<{ text: string }>;
      return { error: result.isError ? JSON.parse(text!.text).error as { code: string; message: string } : undefined, data: result.structuredContent as T };
    };
    await call("create_business", { business: { slug: "uploads", name: "Uploads", languages: { ui: "es", content: "it" } } });
    const folder = join(dir, "finished");
    await mkdir(folder);
    const path = join(folder, "reel.mp4");
    await promisify(execFile)(process.env.MOS_FFMPEG ?? "ffmpeg", ["-hide_banner", "-loglevel", "error", "-y",
      "-f", "lavfi", "-i", "testsrc2=size=720x1280:rate=30:duration=4", "-f", "lavfi", "-i", "sine=duration=4",
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path]);
    const { data: campaign } = await call<{ id: string }>("create_campaign", { title: "Lote", objective: "Reels" });
    const { data: { id: contentId } } = await call<{ id: string }>("create_content", { campaignId: campaign.id, kind: "reel", title: "Horno" });

    expect((await call("upload_version", { contentId, path })).error?.code).toBe("invalid");
    await call("add_source_folder", { path: folder });
    const { data: queued } = await call<{ jobId: string; type: string; warnings: unknown[] }>("upload_version", { contentId, path });
    expect(queued).toMatchObject({ type: "import_version", warnings: [] });
    const { data: waited } = await call<{ jobs: Array<{ status: string }> }>("wait_for_jobs", { jobIds: [queued.jobId], seconds: 50 });
    expect(waited.jobs[0]?.status).toBe("completed");
    type Detail = { content: { status: string }; revisions: Array<{ id: string; origin: string; upload?: { sha256: string } }>; planBaseBlocker?: { code: string } };
    const { data: detail } = await call<Detail>("get_content", { contentId });
    expect(detail.content.status).toBe("ready");
    expect(detail.revisions).toEqual([expect.objectContaining({ origin: "upload", upload: expect.objectContaining({ sha256: await hash(path) }) })]);
    expect(detail.planBaseBlocker?.code).toBe("no_generated_version");
    const used = await call<{ content: { inUseRevisionId: string }; job?: unknown }>("use_revision", { contentId, revisionId: detail.revisions[0]!.id });
    expect(used.data).toMatchObject({ content: { inUseRevisionId: detail.revisions[0]!.id } });
    expect(used.data.job).toBeUndefined();
    await client.close();
    await server.close();
    vi.unstubAllEnvs();
  }, 60_000);
});
