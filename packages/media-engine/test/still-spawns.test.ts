import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EditPlan, EditingPreferences, type MediaAsset, type RenderContext } from "@mos/schemas";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as processMod from "../src/process.ts";
import { makeContactSheet } from "../src/contact-sheet.ts";
import { makeProxy } from "../src/proxy.ts";
import { render } from "../src/render.ts";
import { verify } from "../src/verify.ts";
import { register } from "./fixtures.ts";

describe("single-pass still extraction spawn counts", () => {
  let dir: string;
  let asset: MediaAsset;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "mos-still-spawns-"));
    const clip = join(dir, "clip.mp4");
    await processMod.run(processMod.ffmpeg, [
      ...processMod.ffmpegBase,
      "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=6",
      "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=6",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "2", "-c:a", "aac", "-shortest", clip,
    ]);
    asset = await register(clip);
    // Warm hardware caches before counting per-operation FFmpeg spawns.
    await makeProxy(asset, join(dir, "warmup"));
  }, 30_000);

  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("extracts a 12-frame contact sheet in a single FFmpeg invocation", async () => {
    const spy = vi.spyOn(processMod, "run");
    try {
      const sheet = await makeContactSheet(asset, join(dir, "sheet-12.jpg"), { frames: 12 });
      const ffmpegCalls = spy.mock.calls.filter(([bin]) => bin === processMod.ffmpeg);
      expect(ffmpegCalls).toHaveLength(1);
      expect(sheet.timestamps).toHaveLength(12);
      const meta = await sharp(sheet.path).metadata();
      expect(meta.format).toBe("jpeg");
      expect(meta.width).toBeGreaterThan(0);
    } finally {
      spy.mockRestore();
    }
  }, 20_000);

  it("produces proxy MP4 and poster JPG in a single FFmpeg invocation", async () => {
    const spy = vi.spyOn(processMod, "run");
    try {
      const out = await makeProxy(asset, join(dir, "proxy-single"));
      const ffmpegCalls = spy.mock.calls.filter(([bin]) => bin === processMod.ffmpeg);
      expect(ffmpegCalls).toHaveLength(1);
      const posterMeta = await sharp(out.posterPath).metadata();
      expect(posterMeta.format).toBe("jpeg");
      expect(posterMeta.width).toBe(320);
    } finally {
      spy.mockRestore();
    }
  }, 20_000);

  it("extracts render poster and storyboard frames in-pass with zero extra FFmpeg spawns", async () => {
    const outDir = join(dir, "render-out");
    const plan = EditPlan.parse({
      title: "Spawn count test",
      format: "9:16",
      clips: [{ assetId: asset.id, start: 0, end: 5 }],
      subtitles: { enabled: false },
    });
    const ctx: RenderContext = {
      workspaceDir: dir,
      outDir,
      editing: EditingPreferences.parse({}),
      getAsset: async () => asset,
      getTranscript: async () => null,
    };
    const result = await render(plan, "preview", ctx);
    // commands contains only: audio mix + loudnorm measure(s) + video encode (no separate frameArgs calls)
    const stillCommands = result.commands.filter((argv) => argv.includes("-frames:v") && argv.includes("-update"));
    expect(stillCommands).toHaveLength(0);
    expect(result.storyboardPaths).toHaveLength(3);
    for (const p of [result.posterPath, ...result.storyboardPaths]) {
      const meta = await sharp(p).metadata();
      expect(meta).toMatchObject({ format: "jpeg", width: 720, height: 1280 });
    }
    const qa = await verify(result.outputPath, plan, ctx, "preview");
    expect(qa.passed, JSON.stringify(qa.checks.filter((c) => !c.passed))).toBe(true);
  }, 30_000);
});
