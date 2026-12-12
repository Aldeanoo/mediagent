import { mkdtemp, readFile, writeFile, mkdir, truncate, readdir, utimes, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { MediaAsset, newId, type MediaEngine, type PanelSnapshot } from "@mos/schemas";
import { Workspace, tryDiskLock } from "@mos/workspace";
import { hashFile } from "@mos/media-engine";
import { setEngine, importFiles, proposeRevision, kickRunner, runOne, retryLocalJob, requestChanges, approveRevision, queueFinalRender, reopenLegacyRevision, buildPanelSnapshot, toPanelTransport } from "../src/index.ts";

function fakeEngine(): MediaEngine {
  const write = async (p: string) => { await mkdir(join(p, ".."), { recursive: true }); await writeFile(p, "x".repeat(2048)); return p; };
  return {
    detectHardware: async () => ({ ffmpegVersion: "test", gpus: [], encoders: [], preferred: "libx264", hasCudaWhisper: false, checkedAt: new Date().toISOString() }),
    probe: async (p) => ({ sha256: await hashFile(p), sizeBytes: 2048, kind: "video", probe: { durationSec: 30, width: 2160, height: 3840, rotation: 0, hasAudio: true, hdr: "hlg" } }),
    makeProxy: async (a, out) => ({ proxyPath: await write(join(out, `${a.id}.mp4`)), posterPath: await write(join(out, `${a.id}.jpg`)) }),
    makeContactSheet: async (_a, out) => ({ path: await write(out), timestamps: [0, 1] }),
    transcribe: async (a, options) => ({ assetId: a.id, language: options.language!, model: options.model!, words: [], segments: [] }),
    validatePlan: async () => ({ ok: true, estimatedDurationSec: 6 }),
    render: async (_plan, kind, ctx) => {
      const out = await write(join(ctx.outDir, `${kind}.mp4`));
      return { outputPath: out, posterPath: await write(join(ctx.outDir, "poster.jpg")), storyboardPaths: [await write(join(ctx.outDir, "storyboard", "01.jpg"))], commands: [["ffmpeg"]], deliverable: { kind, location: "local", mime: "video/mp4", width: 720, height: 1280, durationSec: 6, sizeBytes: 2048, sha256: await hashFile(out), encoder: "fake" } };
    },
    verify: async (path) => ({ passed: true, fileSha256: await hashFile(path), checks: [{ name: "duration", passed: true, severity: "blocker" }], at: new Date().toISOString() }),
    enhancePhoto: async (_a, out) => ({ path: await write(out), width: 1, height: 1 }),
  };
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "mos-audit-"));
  const ws = await Workspace.create({ business: { slug: "fixture", name: "Fixture", languages: { ui: "es", content: "it" } } as never }, root);
  const source = join(root, "source");
  await mkdir(source);
  const original = join(source, "original.mov");
  await writeFile(original, "original");
  await ws.addSource(source);
  const { imported: [asset] } = await importFiles(ws, [original]);
  const campaign = await ws.createCampaign({ title: "Lote", objective: "Reels" });
  const content = await ws.createContent({ campaignId: campaign.id, kind: "reel", title: "Prueba" });
  return { ws, content, asset: asset!, original, plan: { title: "Reel", clips: [{ assetId: asset!.id, start: 0, end: 6 }] } };
}

it("reuses cached probe metadata only after verifying the original content hash", async () => {
  const root = await mkdtemp(join(tmpdir(), "mos-import-cache-"));
  const priorImportRoots = process.env.MOS_IMPORT_ROOTS;
  process.env.MOS_IMPORT_ROOTS = root;
  try {
  const source = join(root, "source");
  await mkdir(source);
  const original = join(source, "clip.mov");
  await writeFile(original, "a".repeat(2048));
  const ws = await Workspace.create({ business: { slug: "import-cache", name: "Import cache" } as never }, root);
  await ws.addSource(source);
  const engine = fakeEngine();
  const probe = engine.probe.bind(engine);
  let probes = 0;
  engine.probe = async (path) => { probes++; return probe(path); };

  const first = await importFiles(ws, [original], undefined, { engine, validatePath: true });
  expect(first.skipped).toEqual([]);
  const warm = await importFiles(ws, [original], undefined, { engine, validatePath: true });
  expect(probes).toBe(1);
  expect(warm.imported[0]?.id).toBe(first.imported[0]?.id);
  expect(await readFile(ws.p("inventory", "import-metadata.json"), "utf8")).toContain(first.imported[0]!.sha256);

  await writeFile(original, "b".repeat(2048));
  await utimes(original, new Date("2024-01-02T00:00:00Z"), new Date("2024-01-02T00:00:00Z"));
  const changed = await importFiles(ws, [original], undefined, { engine, validatePath: true });
  expect(probes).toBe(2);
  expect(changed.imported[0]?.sha256).not.toBe(first.imported[0]?.sha256);
  expect(await ws.assets()).toHaveLength(2);
  } finally {
    if (priorImportRoots === undefined) delete process.env.MOS_IMPORT_ROOTS;
    else process.env.MOS_IMPORT_ROOTS = priorImportRoots;
    await rm(root, { recursive: true, force: true });
  }
});

it("keeps Deska panel inventory counts complete without an API page limit", async () => {
  const root = await mkdtemp(join(tmpdir(), "mos-panel-inventory-"));
  try {
    const ws = await Workspace.create({ business: { slug: "panel-inventory", name: "Panel inventory" } as never }, root);
    const businessId = (await ws.business()).id;
    await ws.upsertAssets(Array.from({ length: 101 }, (_, index) => MediaAsset.parse({
      id: newId("asset"), businessId, sha256: index.toString(16).padStart(64, "0"), kind: "video",
      fileName: `clip-${index}.mov`, sizeBytes: 120, probe: { durationSec: 10 }, importedAt: new Date().toISOString(),
    })));
    const snapshot = await buildPanelSnapshot(ws, { publishMedia: false });
    expect(snapshot.inventory.videos).toBe(101);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("bounds concurrent probes, isolates file errors, and preserves input order", async () => {
  const root = await mkdtemp(join(tmpdir(), "mos-import-concurrency-"));
  const priorImportRoots = process.env.MOS_IMPORT_ROOTS;
  process.env.MOS_IMPORT_ROOTS = root;
  try {
    const source = join(root, "source");
    await mkdir(source);
    const paths = ["a.mov", "b.mov", "bad.mov", "d.mov"].map((name) => join(source, name));
    for (const [index, path] of paths.entries()) await writeFile(path, Buffer.alloc(2048, index));
    const ws = await Workspace.create({ business: { slug: "import-concurrency", name: "Import concurrency" } as never }, root);
    await ws.addSource(source);
    const engine = fakeEngine();
    const probe = engine.probe.bind(engine);
    let active = 0;
    let peak = 0;
    engine.probe = async (path) => {
      active++;
      peak = Math.max(peak, active);
      try {
        await delay(15);
        if (path.endsWith("bad.mov")) throw new Error("probe failed");
        return await probe(path);
      } finally { active--; }
    };
    const progress: number[] = [];
    const result = await importFiles(ws, paths, (value) => progress.push(value), { engine, validatePath: true, concurrency: 2 });
    expect(peak).toBe(2);
    expect(result.imported.map(({ fileName }) => fileName)).toEqual(["a.mov", "b.mov", "d.mov"]);
    expect(result.skipped).toEqual([{ path: paths[2], reason: "probe failed" }]);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  } finally {
    if (priorImportRoots === undefined) delete process.env.MOS_IMPORT_ROOTS;
    else process.env.MOS_IMPORT_ROOTS = priorImportRoots;
    await rm(root, { recursive: true, force: true });
  }
});

it("cancels a concurrent import before persisting its partial results", async () => {
  const root = await mkdtemp(join(tmpdir(), "mos-import-cancel-"));
  const priorImportRoots = process.env.MOS_IMPORT_ROOTS;
  process.env.MOS_IMPORT_ROOTS = root;
  try {
    const source = join(root, "source");
    await mkdir(source);
    const files = [join(source, "a.mov"), join(source, "b.mov")];
    for (const path of files) await writeFile(path, "x".repeat(2048));
    const ws = await Workspace.create({ business: { slug: "import-cancel", name: "Import cancel" } as never }, root);
    await ws.addSource(source);
    const engine = fakeEngine();
    const controller = new AbortController();
    engine.probe = async (path) => {
      await delay(10);
      controller.abort();
      return { sha256: await hashFile(path), sizeBytes: 2048, kind: "video", probe: { durationSec: 1 } };
    };
    await expect(importFiles(ws, files, undefined, { engine, signal: controller.signal, concurrency: 2 })).rejects.toMatchObject({ name: "AbortError" });
    expect(await ws.assets()).toEqual([]);
  } finally {
    if (priorImportRoots === undefined) delete process.env.MOS_IMPORT_ROOTS;
    else process.env.MOS_IMPORT_ROOTS = priorImportRoots;
    await rm(root, { recursive: true, force: true });
  }
});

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
  }, 15_000);

  it("uses the same settings, transcripts, card and music after workspace edits, and rejects changed originals", async () => {
    const engine = fakeEngine();
    const seen: Array<unknown> = [];
    setEngine({ ...engine, render: async (plan, kind, ctx) => {
      seen.push({
        editing: ctx.editing, transcript: await ctx.getTranscript(plan.clips[0]!.assetId),
        card: await readFile(ctx.closingCardPath!, "utf8"), music: await readFile(ctx.musicPath!, "utf8"),
      });
      return engine.render(plan, kind, ctx);
    } });
    const { ws, content, asset, original, plan } = await fixture();
    await ws.updatePreferences((p) => ({ ...p, editing: { ...p.editing, closingCard: { ...p.editing.closingCard, assetPath: "brand/card.mov" } } }));
    await writeFile(ws.p("brand", "card.mov"), "original card");
    await writeFile(ws.p("music", "track.wav"), "original music");
    const legacy = ws.p("inventory", "transcripts", asset.id + ".json");
    await writeFile(legacy, JSON.stringify({
      assetId: asset.id, language: "it", model: "large-v3", words: [{ start: 1, end: 2, text: "pizza" }], segments: [], createdAt: new Date().toISOString(),
    }));
    const { revision, job } = await proposeRevision(ws, content.id, {
      ...plan, subtitles: { enabled: true }, closingCard: { enabled: true }, music: { source: "local", trackRef: "music/track.wav" },
    });
    await ws.updatePreferences((p) => ({ ...p, editing: { ...p.editing, finalResolution: "2160p" } }));
    await writeFile(ws.p("brand", "card.mov"), "replacement card");
    await writeFile(ws.p("music", "track.wav"), "replacement music");
    await writeFile(legacy, "{}");
    expect((await runOne(ws, job)).status).toBe("completed");
    await approveRevision(ws, content.id, revision.id);
    await ws.updatePreferences((p) => ({
      ...p, editing: { ...p.editing, previewResolution: "1080p", closingCard: { ...p.editing.closingCard, assetPath: "brand/other.mov" } },
    }));
    const final = await queueFinalRender(ws, content.id);
    await writeFile(original, "changed");
    expect((await runOne(ws, final)).error?.code).toBe("render_input_changed");
    expect((await ws.content(content.id)).status).toBe("approved");
    await writeFile(original, "original");
    expect((await runOne(ws, await retryLocalJob(ws, final.id))).status).toBe("completed");
    expect(seen).toHaveLength(2);
    expect(seen[0]).toEqual(seen[1]);
    expect(seen[1]).toMatchObject({
      editing: { finalResolution: "1080p" }, transcript: { words: [{ text: "pizza" }] }, card: "original card", music: "original music",
    });
    expect((await ws.job(final.id)).attempts).toBe(2);
  });

  it("rejects a revision whose frozen snapshot no longer matches the approved preview", async () => {
    setEngine(fakeEngine());
    const { ws, content, plan } = await fixture();
    const { revision, job } = await proposeRevision(ws, content.id, plan);
    await runOne(ws, job);
    await approveRevision(ws, content.id, revision.id);
    await ws.updateRevision(content.id, revision.id, (current) => ({
      ...current, renderInputs: { ...current.renderInputs!, preferencesVersion: current.renderInputs!.preferencesVersion + 1 },
    }));

    const final = await queueFinalRender(ws, content.id);
    expect(await runOne(ws, final)).toMatchObject({ status: "failed", error: { code: "invalid_render_inputs", retryable: false } });
    expect((await ws.revision(content.id, revision.id)).final).toBeUndefined();
  });

  it("recovers an abandoned claim once and unlocks exhausted and orphaned previews", async () => {
    const engine = fakeEngine();
    let renders = 0;
    setEngine({ ...engine, render: async (...args) => { renders++; return engine.render(...args); } });
    const { ws, content, plan } = await fixture();
    const { job } = await proposeRevision(ws, content.id, plan);
    await ws.updateJob(job.id, { status: "processing", attempts: 1, claimedBy: "local-v2:123:dead", leaseUntil: new Date(Date.now() + 60_000).toISOString() });
    await Promise.all([kickRunner(ws), runOne(ws, job), runOne(ws, job)]);
    expect(renders).toBe(1);
    expect(await ws.job(job.id)).toMatchObject({ status: "completed", attempts: 2 });
    const next = await proposeRevision(ws, content.id, plan);
    await ws.updateJob(next.job.id, { status: "processing", attempts: next.job.maxAttempts, leaseUntil: new Date(0).toISOString() });
    await kickRunner(ws);
    expect((await ws.job(next.job.id)).error).toMatchObject({ code: "job_abandoned", retryable: false });
    expect((await ws.content(content.id)).status).toBe("draft");
    await ws.createRevision(content.id, {});
    await ws.setContentStatus(content.id, "rendering");
    await kickRunner(ws);
    expect((await ws.content(content.id)).status).toBe("draft");
  });

  it("waits for the local queue owner to release the lock and then drains queued work", async () => {
    setEngine(fakeEngine());
    const { ws, content, plan } = await fixture();
    const { job } = await proposeRevision(ws, content.id, plan);
    const { promise: locked, resolve: signalLocked } = Promise.withResolvers<void>();
    const { promise: release, resolve: unlock } = Promise.withResolvers<void>();
    const holder = tryDiskLock(ws.p(".runner.sqlite"), async () => {
      signalLocked();
      await release;
    });
    await Promise.race([locked, holder.then(() => { throw new Error("Missing runner lock"); })]);
    const runner = kickRunner(ws);
    try {
      expect((await ws.job(job.id)).status).toBe("queued");
    } finally {
      unlock();
      await holder;
    }
    await runner;
    expect((await ws.job(job.id)).status).toBe("completed");
  });

  it("finishes an interrupted final job on its last attempt using the committed deliverable", async () => {
    setEngine(fakeEngine());
    const { ws, content, plan } = await fixture();
    const { revision, job: preview } = await proposeRevision(ws, content.id, plan);
    await runOne(ws, preview);
    await approveRevision(ws, content.id, revision.id);
    const final = await queueFinalRender(ws, content.id);
    await ws.updateJob(final.id, { attempts: final.maxAttempts - 1 });
    const commit = ws.updateJob.bind(ws);
    const interrupted = new Proxy(ws, {
      get(target, property, receiver) {
        if (property !== "updateJob") return Reflect.get(target, property, receiver);
        return (id: string, patch: Parameters<Workspace["updateJob"]>[1], expected: Parameters<Workspace["updateJob"]>[2]) => {
          if (patch.status === "completed" || patch.status === "failed") throw new Error("Interrupted after recording the deliverable");
          return commit(id, patch, expected);
        };
      },
    });
    await expect(runOne(interrupted, final)).rejects.toThrow("Interrupted");
    const delivered = (await ws.revision(content.id, revision.id)).final!;
    expect(delivered.qa?.passed).toBe(true);
    expect(await ws.job(final.id)).toMatchObject({ status: "processing", attempts: final.maxAttempts });
    setEngine({ ...fakeEngine(), render: async () => { throw new Error("Unexpected duplicate render"); } });

    await kickRunner(ws);
    expect(await ws.job(final.id)).toMatchObject({
      status: "completed", attempts: final.maxAttempts, result: { deliverableId: delivered.id, path: delivered.path },
    });
    expect((await ws.revision(content.id, revision.id)).final).toEqual(delivered);
  });

  it("keeps legacy approvals readable and requires explicit re-review before rendering", async () => {
    setEngine(fakeEngine());
    const { ws, content, plan } = await fixture();
    const { revision } = await ws.createRevision(content.id, {});
    await ws.updateContent(content.id, (item) => ({ ...item, approvedRevisionId: revision.id, status: "approved" }));
    await expect(queueFinalRender(ws, content.id)).rejects.toMatchObject({ code: "render_inputs_missing" });
    await reopenLegacyRevision(ws, content.id, revision.id);
    const replacement = await proposeRevision(ws, content.id, plan);
    expect(replacement.revision.number).toBe(2);
    expect(await ws.revision(content.id, revision.id)).toEqual(revision);
  });

  it("can approve a fresh demo reel with pinned inputs while preserving its historical approval", async () => {
    setEngine(fakeEngine());
    const { ws, content, plan } = await fixture();
    const { revision: legacy } = await ws.createRevision(content.id, {});
    await ws.updateContent(content.id, (item) => ({ ...item, approvedRevisionId: legacy.id, status: "approved" }));
    const historical = await ws.content(content.id);

    const demo = await ws.createContent({ campaignId: content.campaignId, kind: "reel", title: content.title });
    const { revision, job } = await proposeRevision(ws, demo.id, plan);
    await kickRunner(ws);
    expect(await ws.job(job.id)).toMatchObject({ status: "completed" });
    expect((await ws.revision(demo.id, revision.id)).renderInputs).toBeDefined();
    expect(await approveRevision(ws, demo.id, revision.id)).toMatchObject({ approvedRevisionId: revision.id });
    expect(await ws.content(content.id)).toEqual(historical);
    expect(await ws.revision(content.id, legacy.id)).toEqual(legacy);
  });

  it("preserves transcript variants, calendar entries and reports across reimports and revisions", async () => {
    setEngine(fakeEngine());
    const { ws, asset, content, original, plan } = await fixture();
    const calendar = await ws.setCalendar([{
      date: "2026-12-10T12:00:00+01:00", contentId: content.id, platform: "instagram", format: "9:16", status: "proposed",
    }], (await ws.calendar()).version);
    const variants = [{ language: "it", model: "large-v3" }, { language: "it", model: "small" }, { language: "es", model: "small" }];
    const jobs = await Promise.all(variants.map((variant) => ws.createJob({ type: "transcribe", input: { assetId: asset.id, ...variant } })));
    await kickRunner(ws);
    const paths = [];
    for (const [index, { job }] of jobs.entries()) {
      const state = await ws.job(job.id);
      expect(state.status).toBe("completed");
      paths.push(state.result?.transcriptPath);
      expect(await ws.transcript(asset.id, variants[index])).toMatchObject(variants[index]!);
    }
    expect(new Set(paths).size).toBe(3);
    expect(await ws.transcript(asset.id, { language: "es", model: "large-v3" })).toBeNull();

    const transcriptLinks = paths.map((path) => String(path));
    const firstReport = await ws.writeReport("Informe del lote", transcriptLinks.join("\n"));
    const copy = join(original, "..", "copy.mov");
    await writeFile(copy, await readFile(original));
    const reimport = await importFiles(ws, [copy]);
    expect(reimport.imported[0]).toMatchObject({ id: asset.id, originalPath: copy, derived: { transcriptPath: expect.any(String) } });
    expect(await ws.assets()).toHaveLength(1);
    for (const [index, path] of transcriptLinks.entries()) {
      expect(JSON.parse(await readFile(ws.p(path), "utf8"))).toMatchObject({ assetId: asset.id, ...variants[index] });
    }
    const firstPreview = await proposeRevision(ws, content.id, plan);
    await runOne(ws, firstPreview.job);
    const nextPreview = await proposeRevision(ws, content.id, plan);
    expect(nextPreview.revision.number).toBe(firstPreview.revision.number + 1);
    expect(await ws.calendar()).toEqual(calendar);
    const nextReport = await ws.writeReport("Informe del lote", "Segunda versión");
    expect(nextReport.markdownPath).not.toBe(firstReport.markdownPath);
    expect(await readFile(ws.p(firstReport.markdownPath), "utf8")).toBe(transcriptLinks.join("\n"));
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
