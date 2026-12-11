import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EditingPreferences, EditPlan, Transcript, newId, type MediaAsset, type RenderContext } from "@mos/schemas";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EnginePlanError, mediaEngine } from "../src/index.ts";
import { mediaFacts, readMedia } from "../src/probe.ts";
import { ffmpeg, ffmpegBase, run } from "../src/process.ts";
import { register } from "./fixtures.ts";

describe("local media engine with generated fixtures", () => {
  let workspaceDir: string;
  let source: MediaAsset;
  let stillPath: string;
  let ctx: RenderContext;

  beforeAll(async () => {
    workspaceDir = await mkdtemp(join(tmpdir(), "mos-media-test-"));
    const base = join(workspaceDir, "base.mp4");
    const movie = join(workspaceDir, "rotated.mov");
    stillPath = join(workspaceDir, "cover.jpg");
    await run(ffmpeg, [
      ...ffmpegBase,
      "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=2",
      "-f", "lavfi", "-i", "sine=frequency=480:sample_rate=48000:duration=2",
      "-vf", "format=yuv420p10le,setparams=range=limited:color_trc=arib-std-b67:color_primaries=bt2020:colorspace=bt2020nc",
      "-c:v", "libx264", "-pix_fmt", "yuv420p10le", "-threads", "2",
      "-color_primaries", "bt2020", "-color_trc", "arib-std-b67", "-colorspace", "bt2020nc",
      "-c:a", "aac", "-shortest", base,
    ]);
    await run(ffmpeg, [
      ...ffmpegBase, "-display_rotation:v:0", "-90", "-i", base, "-c", "copy", "-movflags", "use_metadata_tags",
      "-metadata", "com.apple.quicktime.content.identifier=TEST-LIVE-PHOTO",
      "-metadata", "com.apple.quicktime.creationdate=2026-01-02T03:04:05+0100", movie,
    ]);
    await sharp({ create: { width: 120, height: 80, channels: 3, background: "#756453" } })
      .withMetadata({ orientation: 6 }).jpeg().toFile(stillPath);
    source = await register(movie);
    ctx = {
      workspaceDir, outDir: join(workspaceDir, "revision [test], o'clock"),
      getAsset: async (id) => {
        if (id !== source.id) throw new Error("Missing test asset");
        return source;
      },
      getTranscript: async () => Transcript.parse({
        assetId: source.id, language: "it", model: "test fixture", segments: [],
        words: [{ start: .25, end: .45, text: "Pizza" }, { start: .46, end: .69, text: "pronta!" },
          { start: 1.65, end: 1.9, text: "Escluso" }],
        createdAt: new Date().toISOString(),
      }),
      editing: EditingPreferences.parse({}),
      closingCardPath: stillPath,
    };
  }, 20_000);

  afterAll(async () => {
    if (workspaceDir) await rm(workspaceDir, { recursive: true, force: true });
  });

  it("verifies the preferred encoder with real testsrc output", async () => {
    // Other render fixtures may populate the machine cache concurrently.
    vi.stubEnv("TEMP", workspaceDir);
    vi.stubEnv("TMPDIR", workspaceDir);
    try {
      const report = await mediaEngine.detectHardware({ force: true });
      expect(report.encoders.find((entry) => entry.name === report.preferred)?.verified).toBe(true);
      expect(report.encoders.find((entry) => entry.name === "libx264")?.verified).toBe(true);
      expect(await mediaEngine.detectHardware()).toEqual(report);
    } finally {
      vi.unstubAllEnvs();
    }
  }, 30_000);

  it("probes display rotation, HLG and Apple capture tags", () => {
    expect(source.sha256).toMatch(/^[a-f\d]{64}$/);
    expect(source.kind).toBe("live-photo-motion");
    expect(source.probe).toMatchObject({
      width: 180, height: 320, rotation: -90, fps: 30, hdr: "hlg", hasAudio: true,
      appleContentId: "TEST-LIVE-PHOTO", capturedAt: "2026-01-02T02:04:05.000Z",
    });
  });

  it("creates an SDR proxy with a poster and a timestamped contact sheet", async () => {
    const progress: number[] = [];
    const result = await mediaEngine.makeProxy(source, join(workspaceDir, "proxy"), (value) => progress.push(value));
    const facts = mediaFacts(await readMedia(result.proxyPath));
    expect(facts).toMatchObject({ width: 180, height: 320, fps: 30, hdr: null, hasAudio: true, videoCodec: "h264" });
    expect((await sharp(result.posterPath).metadata()).width).toBe(180);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
    expect(progress.toSorted((a, b) => a - b)).toEqual(progress);
    const sheet = await mediaEngine.makeContactSheet(source, join(workspaceDir, "contact.jpg"), { frames: 4 });
    expect(sheet.timestamps).toEqual([.25, .75, 1.25, 1.75]);
    expect(await sharp(sheet.path).metadata()).toMatchObject({ width: 540, height: 576, format: "jpeg" });
    const sparseTail = { ...source, probe: { ...source.probe, durationSec: 2.3 } };
    const recovered = await mediaEngine.makeContactSheet(sparseTail, join(workspaceDir, "contact-tail.jpg"), { frames: 4 });
    expect(recovered.timestamps).toHaveLength(4);
    expect(recovered.timestamps.at(-1)).toBeLessThan(2);
    expect(recovered.timestamps.toSorted((a, b) => a - b)).toEqual(recovered.timestamps);
  }, 30_000);

  it("reports all independent plan errors and protects the original", async () => {
    const plan = EditPlan.parse({
      title: "Invalid fixture", clips: [
        { assetId: source.id, start: 0, end: 5, crop: { x: .6, y: .1, w: .6, h: .8 } },
        { assetId: newId("asset"), start: 0, end: 1 },
      ],
      overlays: [{ text: "Test", start: 1, end: .5 }],
      music: { source: "local", trackRef: "missing.wav" }, closingCard: { enabled: true },
    });
    const invalidCtx = { ...ctx, closingCardPath: undefined };
    const result = await mediaEngine.validatePlan(plan, invalidCtx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toHaveLength(6);
    await expect(mediaEngine.render(plan, "preview", invalidCtx)).rejects.toBeInstanceOf(EnginePlanError);
    const photo = await register(stillPath);
    await expect(mediaEngine.enhancePhoto(photo, stillPath, { aspect: "4:5" })).rejects.toThrow("original");
    const enhanced = await mediaEngine.enhancePhoto(photo, join(workspaceDir, "enhanced.jpg"), { aspect: "4:5" });
    expect(enhanced).toMatchObject({ width: 80, height: 100 });
    expect((await register(stillPath)).sha256).toBe(photo.sha256);
  });

  it("renders used ranges, karaoke, overlays, ducked music and a closing card", async () => {
    const plan = EditPlan.parse({
      title: "Fixture cut", clips: [
        { assetId: source.id, start: .1, end: .95, speed: 1.25, crop: { x: .1, y: .05, w: .8, h: .9 } },
        { assetId: source.id, start: .87, end: 1.44, keepAudio: false, speed: .8, crop: "auto" },
      ],
      subtitles: { style: "karaoke", position: "middle", activeWordColor: "#E53935", language: "it" },
      overlays: [{ text: "Test, {overlay}: 100%\\\\Test", start: 0, end: .6, position: "top" }],
      music: { source: "epidemic", trackRef: "test-track", gainDb: -21, duckUnderVoiceDb: -12 },
      closingCard: { enabled: true, durationSec: .5 },
      colorProfile: "warm-natural",
    });
    const renderCtx = { ...ctx, musicPath: join(workspaceDir, "base.mp4") };
    const result = await mediaEngine.render(plan, "preview", renderCtx);
    expect(result.deliverable).toMatchObject({ width: 720, height: 1280, kind: "preview" });
    expect(result.deliverable.durationSec).toBeCloseTo(1.9, 1);
    expect(result.commands.some((args) => args.includes("-/filter_complex") && args.includes("-progress"))).toBe(true);
    expect(result.storyboardPaths.length).toBeGreaterThan(0);
    const captions = await readFile(join(ctx.outDir, "preview.ass"), "utf8");
    expect(captions).toContain("{\\1c&H3539E5&}Pizza");
    expect(captions).toContain("{\\1c&H3539E5&}pronta!");
    expect(captions).not.toContain("Escluso");
    expect(await readFile(join(ctx.outDir, "preview-audio.ffgraph"), "utf8")).toContain("sidechaincompress");
    const report = await mediaEngine.verify(result.outputPath, plan, renderCtx);
    expect(report.passed, JSON.stringify(report.checks.filter(({ passed }) => !passed))).toBe(true);
    expect(report.fileSha256).toBe(result.deliverable.sha256);
    const assPath = join(ctx.outDir, "preview.ass");
    await writeFile(assPath, captions.replaceAll("Pizza", "Pasta"));
    const wrongText = await mediaEngine.verify(result.outputPath, plan, renderCtx);
    expect(wrongText.checks).toContainEqual(expect.objectContaining({ name: "subtitle_content", passed: false }));
    await writeFile(assPath, captions.replace(/(Dialogue: [^,]*,[^,]*),[^,]*(,Subtitles,)/, "$1,0:00:04.00$2"));
    const wrongTime = await mediaEngine.verify(result.outputPath, plan, renderCtx);
    expect(wrongTime.checks).toContainEqual(expect.objectContaining({ name: "subtitle_timeline", passed: false }));
    await writeFile(assPath, captions);
    const withoutCaptions = await mediaEngine.render({ ...plan, subtitles: { ...plan.subtitles, enabled: false } }, "preview",
      { ...renderCtx, outDir: join(workspaceDir, "no-captions") });
    await copyFile(withoutCaptions.outputPath, result.outputPath);
    const wrongVideo = await mediaEngine.verify(result.outputPath, plan, renderCtx);
    expect(wrongVideo.checks).toContainEqual(expect.objectContaining({ name: "subtitle_content", passed: true }));
    expect(wrongVideo.checks).toContainEqual(expect.objectContaining({ name: "render_provenance", passed: false }));
    const previewStoryboard = await readFile(result.storyboardPaths[0]!);
    const final = await mediaEngine.render(plan, "final", renderCtx);
    expect(final.storyboardPaths[0]).toBe(join(ctx.outDir, "final-storyboard", "01.jpg"));
    expect(await readFile(result.storyboardPaths[0]!)).toEqual(previewStoryboard);
    expect((await register(source.originalPath!)).sha256).toBe(source.sha256);
    const corrupt = join(ctx.outDir, "corrupt.mp4");
    await writeFile(corrupt, Buffer.from("not an mp4"));
    expect((await mediaEngine.verify(corrupt, plan, ctx)).passed).toBe(false);
  }, 60_000);

  it("renders a 4:5 final with silent AAC when source audio is muted", async () => {
    const outDir = join(workspaceDir, "final");
    await mkdir(outDir);
    const finalCtx = { ...ctx, outDir };
    const plan = EditPlan.parse({
      title: "Final fixture", format: "4:5", clips: [{ assetId: source.id, start: .25, end: .36, keepAudio: false }],
    });
    const result = await mediaEngine.render(plan, "final", finalCtx);
    expect(result.deliverable).toMatchObject({ width: 1080, height: 1350, kind: "final" });
    expect(result.posterPath).toBe(join(outDir, "poster.jpg"));
    expect(result.storyboardPaths).toEqual([join(outDir, "storyboard", "01.jpg")]);
    expect((await mediaEngine.verify(result.outputPath, plan, finalCtx)).passed).toBe(true);
  }, 30_000);
});
