import { mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Workspace, WorkspaceError, ensureInside } from "../src/index.ts";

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

  it("content → revisions never overwrite and rules are learned", async () => {
    const { ws } = await fresh();
    const cmp = await ws.createCampaign({ title: "Lote", objective: "Reels" });
    const c = await ws.createContent({ campaignId: cmp.id, kind: "reel", title: "Horno" });
    const r1 = await ws.createRevision(c.id, {});
    const r2 = await ws.createRevision(c.id, {});
    expect([r1.revision.number, r2.revision.number]).toEqual([1, 2]);
    expect((await ws.content(c.id)).currentRevisionId).toBe(r2.revision.id);
    const rule = await ws.addRule({ text: "Subtítulos abajo", scope: "video", source: { kind: "correction", contentId: c.id, revisionId: r1.revision.id, feedback: "subtítulos abajo" } });
    expect((await ws.activeRules("video")).map((r) => r.id)).toContain(rule.id);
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
});
