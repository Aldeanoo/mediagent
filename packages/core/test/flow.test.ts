import { mkdtemp, writeFile, mkdir, truncate, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newId, type MediaEngine, type PanelSnapshot } from "@mos/schemas";
import { Workspace } from "@mos/workspace";
import { setEngine, importFiles, proposeRevision, kickRunner, requestChanges, approveRevision, queueFinalRender, buildPanelSnapshot, toPanelTransport } from "../src/index.ts";

const sha = (s: string) => s.padEnd(64, "0").slice(0, 64);
function fakeEngine(): MediaEngine {
  const write = async (p: string) => { await mkdir(join(p, ".."), { recursive: true }); await writeFile(p, "x".repeat(2048)); return p; };
  return {
    detectHardware: async () => ({ ffmpegVersion: "test", gpus: [], encoders: [], preferred: "libx264", hasCudaWhisper: false, checkedAt: new Date().toISOString() }),
    probe: async (p) => ({ sha256: sha(Buffer.from(p).toString("hex")), sizeBytes: 2048, kind: "video", probe: { durationSec: 30, width: 2160, height: 3840, rotation: 0, hasAudio: true, hdr: "hlg" } }),
    makeProxy: async (a, out) => ({ proxyPath: await write(join(out, `${a.id}.mp4`)), posterPath: await write(join(out, `${a.id}.jpg`)) }),
    makeContactSheet: async (_a, out) => ({ path: await write(out), timestamps: [0, 1] }),
    transcribe: async (a) => ({ assetId: a.id, language: "it", model: "fake", words: [], segments: [] }),
    validatePlan: async () => ({ ok: true, estimatedDurationSec: 6 }),
    render: async (_plan, kind, ctx) => {
      const out = await write(join(ctx.outDir, `${kind}.mp4`));
      return { outputPath: out, posterPath: await write(join(ctx.outDir, "poster.jpg")), storyboardPaths: [await write(join(ctx.outDir, "storyboard", "01.jpg"))], commands: [["ffmpeg"]], deliverable: { kind, location: "local", mime: "video/mp4", width: 720, height: 1280, durationSec: 6, sizeBytes: 2048, sha256: sha("ab"), encoder: "fake" } };
    },
    verify: async () => ({ passed: true, checks: [{ name: "duration", passed: true, severity: "blocker" }], at: new Date().toISOString() }),
    enhancePhoto: async (_a, out) => ({ path: await write(out), width: 1, height: 1 }),
  };
}

describe("local review loop", () => {
  it("import → preview → changes (rule learned) → new revision → approve → final → panel", async () => {
    setEngine(fakeEngine());
    const root = await mkdtemp(join(tmpdir(), "mos-core-"));
    process.env.MOS_PANEL_DIR = join(root, "panel");
    const src = join(root, "footage");
    await mkdir(src);
    await writeFile(join(src, "IMG_1.MOV"), "x".repeat(4096));
    const ws = await Workspace.create({ business: { slug: "fuoco-lento", name: "Pizzeria Fuoco Lento", isExample: true } as never }, root);
    await ws.addSource(src);
    const { imported } = await importFiles(ws, [join(src, "IMG_1.MOV"), join(root, "outside.mov")]);
    expect(imported).toHaveLength(1);
    const assetId = imported[0]!.id;

    const cmp = await ws.createCampaign({ title: "Lote cocina", objective: "Reels" });
    const content = await ws.createContent({ campaignId: cmp.id, kind: "reel", title: "El horno" });
    const r1 = await proposeRevision(ws, content.id, { title: "El horno", clips: [{ assetId, start: 1, end: 7 }] });
    await kickRunner(ws);
    expect((await ws.job(r1.job.id)).status).toBe("completed");
    expect((await ws.content(content.id)).status).toBe("in_review");

    const correction = { contentId: content.id, revisionId: r1.revision.id, feedback: "El pizzaiolo debe aparecer hablando al principio" };
    const { rule } = await requestChanges(ws, correction);
    expect(rule?.source.kind).toBe("correction");
    expect((await requestChanges(ws, correction)).rule?.id).toBe(rule?.id);
    await expect(proposeRevision(ws, content.id, { title: "El horno v2", clips: [{ assetId, start: 0, end: 6 }] })).rejects.toThrow("rulesApplied");
    const r2 = await proposeRevision(ws, content.id, { title: "El horno v2", clips: [{ assetId, start: 0, end: 6 }], rulesApplied: [rule!.id] });
    await kickRunner(ws);
    expect(r2.revision.number).toBe(2);
    await expect(approveRevision(ws, content.id, r1.revision.id)).rejects.toThrow("revisión actual");
    await expect(requestChanges(ws, correction)).rejects.toThrow("revisión actual");

    await approveRevision(ws, content.id, r2.revision.id);
    const fj = await queueFinalRender(ws, content.id);
    await kickRunner(ws);
    expect((await ws.job(fj.id)).status).toBe("completed");
    expect((await ws.content(content.id)).status).toBe("final_ready");

    const mediaDir = join(root, "panel", "media");
    await mkdir(mediaDir, { recursive: true });
    const old = newId("content");
    const newer = newId("content");
    for (const id of [old, newer]) {
      const path = join(mediaDir, `${id}-r1.mp4`);
      await writeFile(path, "old video");
      await truncate(path, 11_000_000);
      await writeFile(join(mediaDir, `${id}-r1-poster.jpg`), "old poster");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const snap = await buildPanelSnapshot(ws);
    expect(snap.contents[0]!.videoFile).toMatch(/^media\/cnt_.*-r2-final\.mp4$/);
    expect(snap.rules).toHaveLength(1);
    expect((await readdir(mediaDir)).filter((name) => name.startsWith(old))).toEqual([]);
    expect((await readdir(mediaDir)).filter((name) => name.startsWith(newer))).toHaveLength(2);

    setEngine({ ...fakeEngine(), verify: async () => ({
      passed: false, checks: [{ name: "duration", passed: false, severity: "blocker" }], at: new Date().toISOString(),
    }) });
    const blocked = await ws.createContent({ campaignId: cmp.id, kind: "reel", title: "QA bloqueado" });
    const draft = await proposeRevision(ws, blocked.id, { title: "QA bloqueado", clips: [{ assetId, start: 0, end: 6 }], rulesApplied: [rule!.id] });
    await kickRunner(ws);
    expect((await ws.job(draft.job.id)).error?.code).toBe("qa_failed");
    expect((await ws.revision(blocked.id, draft.revision.id)).preview?.qa?.passed).toBe(false);
    await expect(approveRevision(ws, blocked.id, draft.revision.id)).rejects.toThrow("QA superado");
  });

  it("bounds the encoded response even when large arrays contain non-ASCII text", () => {
    const now = new Date().toISOString();
    const focus = newId("content");
    const snapshot: PanelSnapshot = {
      business: { id: newId("business"), name: "Test", isExample: true },
      inventory: { videos: 0, photos: 0, analyzed: 0, totalMinutes: 0 },
      contents: Array.from({ length: 50 }, (_, index) => ({
        contentId: index ? newId("content") : focus, title: "Test", revision: 1, status: "in_review",
        caption: "🍕".repeat(1000), storyboardFiles: ["media/storyboard.jpg"], updatedAt: now,
      })),
      jobs: [],
      calendar: [],
      rules: Array.from({ length: 50 }, () => ({ id: newId("rule"), text: "🍕".repeat(150), source: "correction" })),
      updatedAt: now,
    };
    const transport = toPanelTransport(snapshot);
    const envelope = { content: [{ type: "text", text: JSON.stringify(transport) }], structuredContent: transport };
    expect(Buffer.byteLength(JSON.stringify(envelope))).toBeLessThanOrEqual(64_000);
    expect(transport.upsertContents.length + 2).toBeLessThanOrEqual(16);
    expect(transport.setSnapshot.contents[0]?.contentId).toBe(focus);
  });
});
