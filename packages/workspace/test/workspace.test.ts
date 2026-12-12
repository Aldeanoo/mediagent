import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MediaAsset, newId } from "@mos/schemas";
import { Workspace, WorkspaceError, ensureInside, tryDiskLock } from "../src/index.ts";

async function fresh() {
  const root = await mkdtemp(join(tmpdir(), "mos-ws-"));
  const ws = await Workspace.create({ business: { slug: "fuoco-lento", name: "Pizzeria Fuoco Lento", isExample: true } as never }, root);
  return { root, ws };
}

describe("Workspace", () => {
  it("creates and reopens by slug and id", async () => {
    const { root, ws } = await fresh();
    const b = await ws.business();
    expect((await Workspace.open(b.id, root)).slug).toBe("fuoco-lento");
    expect((await Workspace.list(root)).length).toBe(1);
  });

  it("rejects path escapes", () => {
    expect(() => ensureInside("/a/b", "../c")).toThrow(WorkspaceError);
  });

  it("detects version conflicts", async () => {
    const { ws } = await fresh();
    await ws.updateBusiness((b) => ({ ...b, sector: "pizzeria" }), 1);
    await expect(ws.updateBusiness((b) => ({ ...b, sector: "x" }), 1)).rejects.toMatchObject({ code: "version_conflict" });
  });

  it("createCampaign trims the input and rejects what the API rejects", async () => {
    const { ws } = await fresh();
    expect(await ws.createCampaign({ title: "  Verano  ", objective: " Abrir la terraza " })).toMatchObject({ title: "Verano", objective: "Abrir la terraza" });
    for (const input of [
      { title: "", objective: "Reels" },
      { title: "   ", objective: "Reels" },
      { title: "x".repeat(121), objective: "Reels" },
      { title: "Lote", objective: "  " },
      { title: "Lote", objective: "x".repeat(1001) },
    ]) await expect(ws.createCampaign(input)).rejects.toMatchObject({ code: "invalid" });
    await expect(ws.createCampaign({ title: "x".repeat(120), objective: "x".repeat(1000) })).resolves.toBeDefined();
    expect(await ws.campaigns()).toHaveLength(2);
  });

  it("content → revisions never overwrite and rules are learned", async () => {
    const { ws } = await fresh();
    const cmp = await ws.createCampaign({ title: "Lote", objective: "Reels" });
    const c = await ws.createContent({ campaignId: cmp.id, kind: "reel", title: "Horno" });
    const r1 = await ws.createRevision(c.id, {});
    const r2 = await ws.createRevision(c.id, {});
    expect([r1.revision.number, r2.revision.number]).toEqual([1, 2]);
    expect(await ws.content(c.id)).toMatchObject({ currentRevisionId: r2.revision.id, status: "draft" });
    const rule = await ws.addRule({ text: "Subtítulos abajo", scope: "video", source: { kind: "correction", contentId: c.id, revisionId: r1.revision.id, feedback: "subtítulos abajo" } });
    expect((await ws.activeRules("video")).map((r) => r.id)).toContain(rule.id);
  });

  it("reads contents approved before versions in use and writes them back in the current shape", async () => {
    const { ws } = await fresh();
    const campaign = await ws.createCampaign({ title: "Lote", objective: "Reels" });
    const content = await ws.createContent({ campaignId: campaign.id, kind: "reel", title: "Horno" });
    const { revision } = await ws.createRevision(content.id, {});
    const file = join(ws.contentDir(campaign.id, content.id), "content.json");
    const { inUseRevisionId: _inUse, ...stored } = await ws.content(content.id);
    await writeFile(file, JSON.stringify({ ...stored, status: "final_ready", approvedRevisionId: revision.id }));

    expect(await ws.content(content.id)).toMatchObject({ status: "ready", inUseRevisionId: revision.id });
    expect((await ws.contents())[0]).toMatchObject({ status: "ready", inUseRevisionId: revision.id });
    await ws.updateContent(content.id, (item) => ({ ...item, title: "Horno de leña" }));
    const saved = JSON.parse(await readFile(file, "utf8"));
    expect(saved).toMatchObject({ status: "ready", inUseRevisionId: revision.id });
    expect(saved).not.toHaveProperty("approvedRevisionId");
  });

  it("jobs are idempotent and transitions validated", async () => {
    const { ws } = await fresh();
    const a = await ws.createJob({ type: "proxy", input: { assetId: "x" } });
    const b = await ws.createJob({ type: "proxy", input: { assetId: "x" } });
    expect(b.created).toBe(false);
    expect(b.job.id).toBe(a.job.id);
    await ws.updateJob(a.job.id, { status: "processing" });
    await ws.updateJob(a.job.id, { status: "completed" });
    await expect(ws.updateJob(a.job.id, { status: "processing" })).rejects.toMatchObject({ code: "invalid_transition" });
  });

  it("authorizes only registered source folders", async () => {
    const { root, ws } = await fresh();
    const src = join(root, "src");
    await mkdir(src);
    await ws.addSource(src);
    expect(await ws.isAuthorizedSourcePath(join(src, "a.mov"))).toBe(true);
    expect(await ws.isAuthorizedSourcePath(join(root, "other.mov"))).toBe(false);
  });

  it("uses a process-wide filesystem lock and releases it on worker exit", async () => {
    const { ws } = await fresh();
    const path = ws.p(".runner.sqlite");
    const script = `const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync(process.argv[1]);
      db.exec("BEGIN IMMEDIATE");
      console.log("ready");
      setInterval(() => {}, 1000);`;
    const child = spawn(process.execPath, ["-e", script, path], { stdio: ["ignore", "pipe", "ignore"] });
    const closed = once(child, "close");
    try {
      await Promise.race([once(child.stdout, "data"), closed.then(() => { throw new Error("Lock worker exited early"); })]);
      expect(await tryDiskLock(path, async () => true)).toBeUndefined();
    } finally {
      child.kill();
      await closed;
    }
    expect(await tryDiskLock(path, async () => true)).toEqual({ value: true });
  });

  it("links both sides of Live Photos after an incremental import with stable IDs", async () => {
    const { ws } = await fresh();
    const businessId = (await ws.business()).id;
    const make = (kind: "photo" | "video", hash: string) => MediaAsset.parse({
      id: newId("asset"), businessId, sha256: hash.repeat(64), sizeBytes: 123, kind,
      fileName: hash, probe: { appleContentId: "apple-123" }, importedAt: new Date().toISOString(),
    });
    const photo = make("photo", "a");
    const mov = make("video", "b");
    await ws.upsertAssets([photo]);
    expect((await ws.asset(photo.id)).pairedAssetId).toBeUndefined();
    await ws.upsertAssets([mov]);
    await ws.upsertAssets([make("photo", "a")]);
    expect(await ws.asset(photo.id)).toMatchObject({ pairedAssetId: mov.id });
    expect(await ws.asset(mov.id)).toMatchObject({ kind: "live-photo-motion", pairedAssetId: photo.id });
    await ws.upsertAssets([make("video", "c")]);
    expect((await ws.asset(mov.id)).pairedAssetId).toBeUndefined();
    expect((await ws.asset(photo.id)).pairedAssetId).toBeUndefined();
  });

  it("validates calendar identity, the version in use and calendar versions and retains colliding report titles", async () => {
    const { ws } = await fresh();
    const cmp = await ws.createCampaign({ title: "Lote", objective: "Reels" });
    const content = await ws.createContent({ campaignId: cmp.id, kind: "reel", title: "Horno" });
    const entry = { date: "2026-12-10T12:00:00+01:00", contentId: content.id, platform: "instagram", format: "9:16", status: "confirmed" } as const;
    const initial = await ws.calendar();
    await expect(ws.setCalendar([{ ...entry, contentId: newId("content"), status: "proposed" }], initial.version)).rejects.toMatchObject({ code: "invalid" });
    await expect(ws.setCalendar([entry], initial.version)).rejects.toMatchObject({ code: "invalid" });
    await expect(ws.setCalendar([{ ...entry, status: "published" }], initial.version)).rejects.toMatchObject({ code: "invalid" });
    const { revision } = await ws.createRevision(content.id, {});
    // A finished preview, or a choice still rendering in HQ, is not a version in use.
    await ws.updateContent(content.id, (item) => ({ ...item, status: "ready", pendingUseRevisionId: revision.id }));
    await expect(ws.setCalendar([entry], initial.version)).rejects.toThrow("versión en uso");
    await ws.updateContent(content.id, (item) => ({ ...item, status: "draft", inUseRevisionId: revision.id }));
    const writes = await Promise.allSettled([ws.setCalendar([entry], initial.version), ws.setCalendar([], initial.version)]);
    expect(writes.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(writes.find(({ status }) => status === "rejected")).toMatchObject({ reason: { code: "version_conflict" } });
    expect((await ws.calendar()).version).toBe(initial.version + 1);
    const first = await ws.writeReport("Informe", "Primera versión");
    const second = await ws.writeReport("Informe", "Segunda versión");
    expect(first.id).not.toBe(second.id);
    expect((await ws.reports()).map(({ id }) => id)).toEqual(expect.arrayContaining([first.id, second.id]));
    expect(await readFile(ws.p(first.markdownPath), "utf8")).toBe("Primera versión");
    expect(await readFile(ws.p(second.markdownPath), "utf8")).toBe("Segunda versión");
  });

  it("copies rule image attachments into rules/attachments without altering originals", async () => {
    const { ws, root } = await fresh();
    const tinyPng = Buffer.from(
      "89504e470d0a1a0a0000000d4948445200000002000000030806000000f478d4fa0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
      "hex"
    );
    const src = join(root, "ref-horno.png");
    await writeFile(src, tinyPng);
    const rule = await ws.addRule({ text: "Mostrar el horno encendido", scope: "video", source: { kind: "manual" } });
    const att = await ws.attachRuleImage(rule.id, { sourcePath: src, kind: "do", caption: "Plano de fuego ideal" });
    expect(att.localPath).toMatch(/^rules\/attachments\/att_[0-9A-HJKMNP-TV-Z]{26}\.png$/);
    expect(att.width).toBe(2);
    expect(att.height).toBe(3);
    expect(att.kind).toBe("do");
    expect(await readFile(ws.p(att.localPath!))).toEqual(tinyPng);
    expect(await readFile(src)).toEqual(tinyPng);

    const edited = await ws.updateRuleAttachment(rule.id, att.id, { kind: "reference", caption: "Encuadre cálido" });
    expect(edited.kind).toBe("reference");
    expect(edited.caption).toBe("Encuadre cálido");

    const afterRemove = await ws.removeRuleAttachment(rule.id, att.id);
    expect(afterRemove.attachments).toEqual([]);
  });
});
