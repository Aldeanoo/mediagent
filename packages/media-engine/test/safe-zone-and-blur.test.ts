import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EditingPreferences, EditPlan, Transcript, type MediaAsset, type RenderContext } from "@mos/schemas";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mediaEngine, subtitleSafeMargins } from "../src/index.ts";
import { ffmpeg, ffmpegBase, run } from "../src/process.ts";
import { register } from "./fixtures.ts";

describe("subtitle safe zone and keyframed blur masks", () => {
  let workspaceDir: string;
  let solidBlue: MediaAsset;
  let movingLogo: MediaAsset;

  beforeAll(async () => {
    workspaceDir = await mkdtemp(join(tmpdir(), "mos-safe-blur-"));
    const bluePath = join(workspaceDir, "blue.mp4");
    await run(ffmpeg, [
      ...ffmpegBase,
      "-f", "lavfi", "-i", "color=c=#102040:s=360x640:r=30:d=1.5",
      "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1.5",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "2", "-c:a", "aac", "-shortest", bluePath,
    ]);
    solidBlue = await register(bluePath);

    // Dark shirt background with a sharp moving magenta logo square (40x40 on 360x640)
    // Moves linearly from x=60 (0.167) at t=0 to x=240 (0.667) at t=1.5, at y=280 (0.4375)
    const logoPath = join(workspaceDir, "moving-logo.mp4");
    await run(ffmpeg, [
      ...ffmpegBase,
      "-f", "lavfi", "-i", "color=c=#101010:s=360x640:r=30:d=1.8",
      "-f", "lavfi", "-i", "color=c=#FF00B8:s=36x36:r=30:d=1.8",
      "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1.8",
      "-filter_complex", "[0:v][1:v]overlay=x='60+120*min(t,1.5)':y='280':shortest=1,format=yuv420p[v]",
      "-map", "[v]", "-map", "2:a",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "2", "-c:a", "aac", "-shortest", logoPath,
    ]);
    movingLogo = await register(logoPath);
  }, 30_000);

  afterAll(async () => {
    if (workspaceDir) await rm(workspaceDir, { recursive: true, force: true });
  });

  const makeCtx = (outDir: string, asset: MediaAsset, editing = EditingPreferences.parse({})): RenderContext => ({
    workspaceDir,
    outDir,
    editing,
    getAsset: async () => asset,
    getTranscript: async () => Transcript.parse({
      assetId: asset.id,
      language: "it",
      model: "test fixture",
      segments: [],
      words: [
        { start: 0.1, end: 0.6, text: "Pizza" },
        { start: 0.6, end: 1.2, text: "napoletana" },
      ],
      createdAt: new Date().toISOString(),
    }),
  });

  it("keeps bottom subtitles above the 320 px UI band by default and respects overrides", async () => {
    const outDir = join(workspaceDir, "safe-zone-default");
    const plan = EditPlan.parse({
      title: "Safe zone reel",
      format: "9:16",
      clips: [{ assetId: solidBlue.id, start: 0, end: 1.3 }],
      subtitles: { enabled: true, language: "it", style: "karaoke", position: "bottom", activeWordColor: "#E53935" },
      overlays: [{ text: "Forno a legna", start: 0, end: 1.0, position: "top" }],
    });
    const ctx = makeCtx(outDir, solidBlue);

    // Check computed margins at both 1080x1920 and 720x1280
    const m1080 = subtitleSafeMargins(plan, ctx, { width: 1080, height: 1920 });
    expect(m1080.minBottomPx).toBe(320);
    expect(m1080.marginBottom).toBeGreaterThanOrEqual(320);
    expect(m1080.minTopPx).toBe(180);
    expect(m1080.marginTop).toBeGreaterThanOrEqual(180);
    expect(m1080.marginR).toBeGreaterThanOrEqual(120);

    // Check override precedence: plan.subtitles.safeZone overrides editing.subtitles.safeZone
    const customCtx = makeCtx(outDir, solidBlue, EditingPreferences.parse({
      subtitles: { safeZone: { bottomPx: 380, topPx: 210, leftPx: 100, rightPx: 140 } },
    }));
    const customPlan = EditPlan.parse({
      ...plan,
      subtitles: { ...plan.subtitles, safeZone: { bottomPx: 440, topPx: 220, leftPx: 100, rightPx: 150 } },
    });
    expect(subtitleSafeMargins(plan, customCtx, { width: 1080, height: 1920 }).minBottomPx).toBe(380);
    expect(subtitleSafeMargins(customPlan, customCtx, { width: 1080, height: 1920 }).minBottomPx).toBe(440);

    // Render real 1080x1920 final and inspect actual rendered pixels!
    const result = await mediaEngine.render(plan, "final", ctx);
    expect(result.deliverable).toMatchObject({ width: 1080, height: 1920 });

    const qa = await mediaEngine.verify(result.outputPath, plan, ctx, "final");
    expect(qa.passed, JSON.stringify(qa.checks.filter((c) => !c.passed))).toBe(true);
    expect(qa.checks).toContainEqual(expect.objectContaining({ name: "subtitle_safe_zone", passed: true }));

    // Extract frame at t=0.4s and verify zero subtitle pixels inside the bottom 320px (y >= 1600)
    // and zero top overlay pixels inside the top 180px (y < 180)
    const framePath = join(outDir, "check-04.png");
    await run(ffmpeg, [
      ...ffmpegBase, "-ss", "0.4", "-i", result.outputPath,
      "-frames:v", "1", "-threads", "1", "-update", "1", framePath,
    ]);
    const { data, info } = await sharp(framePath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(info.width).toBe(1080);
    expect(info.height).toBe(1920);

    const countBrightPixels = (yStart: number, yEnd: number) => {
      let bright = 0;
      for (let y = yStart; y < yEnd; y++) {
        for (let x = 0; x < info.width; x++) {
          const i = (y * info.width + x) * 3;
          // Background is #102040 (R=16,G=32,B=64); white/red text has R > 150
          if (data[i]! > 150) bright++;
        }
      }
      return bright;
    };
    expect(countBrightPixels(1600, 1920)).toBe(0); // Bottom 320px strictly clean!
    expect(countBrightPixels(1300, 1599)).toBeGreaterThan(500); // Subtitles visible above safe line!
    expect(countBrightPixels(0, 180)).toBe(0); // Top 180px strictly clean!
    expect(countBrightPixels(180, 380)).toBeGreaterThan(300); // Top overlay visible in safe area!

    // Tampering ASS MarginV below 320px must fail subtitle_safe_zone QA check
    const assPath = join(outDir, "final.ass");
    const originalAss = await readFile(assPath, "utf8");
    const tampered = originalAss.replace(/(Style: Subtitles,.*),\d+,1$/m, "$1,200,1");
    await writeFile(assPath, tampered, "utf8");
    const badQa = await mediaEngine.verify(result.outputPath, plan, ctx, "final");
    expect(badQa.checks).toContainEqual(expect.objectContaining({ name: "subtitle_safe_zone", passed: false }));
    await writeFile(assPath, originalAss, "utf8");
  }, 45_000);

  it("tracks and blurs a moving region with gaussian and pixelate masks and validates bounds", async () => {
    const outDir = join(workspaceDir, "blur-track");
    const ctx = makeCtx(outDir, movingLogo);

    // Invalid blur mask checks
    const invalidPlan = EditPlan.parse({
      title: "Invalid masks",
      clips: [{ assetId: movingLogo.id, start: 0, end: 1.5 }],
      blurMasks: [
        { start: 0.2, end: 2.5, x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
        { start: 0.1, end: 1.0, x: 0.9, y: 0.1, w: 0.2, h: 0.2 },
        { start: 0.2, end: 0.8, w: 0.1, h: 0.1, keyframes: [{ t: 1.1, x: 0.2, y: 0.2 }] },
      ],
    });
    const validation = await mediaEngine.validatePlan(invalidPlan, ctx);
    expect(validation.ok).toBe(false);
    if (!validation.ok) expect(validation.errors.length).toBeGreaterThanOrEqual(3);

    // Valid keyframed gaussian blur tracking the moving magenta square during [0.0, 1.2]
    // Plus a pixelate mask at [1.2, 1.5]
    // At t=0: x_center = (60+18)/360 = 0.217; at t=1.2: x_center = (60+144+18)/360 = 0.617; y_center = (280+18)/640 = 0.466
    const plan = EditPlan.parse({
      title: "Tracked blur fixture",
      format: "9:16",
      clips: [{ assetId: movingLogo.id, start: 0, end: 1.7 }],
      subtitles: { enabled: false },
      blurMasks: [
        {
          start: 0.0,
          end: 1.2,
          mode: "gaussian",
          strength: 65,
          w: 0.22,
          h: 0.14,
          keyframes: [
            { t: 0.0, x: 0.11, y: 0.40 },
            { t: 0.6, x: 0.31, y: 0.40 },
            { t: 1.2, x: 0.51, y: 0.40 },
          ],
          note: "moving logo gaussian blur",
        },
        {
          start: 1.2,
          end: 1.5,
          mode: "pixelate",
          strength: 60,
          x: 0.54,
          y: 0.40,
          w: 0.26,
          h: 0.14,
          note: "moving logo pixelate",
        },
      ],
    });

    const result = await mediaEngine.render(plan, "preview", ctx);
    const qa = await mediaEngine.verify(result.outputPath, plan, ctx, "preview");
    expect(qa.passed, JSON.stringify(qa.checks.filter((c) => !c.passed))).toBe(true);

    // Measure peak magenta intensity in frame: unblurred magenta square has R > 220, B > 150, G < 40.
    // Blurred square spreads over dark surround so pure vivid magenta pixels (R > 190 & B > 120 & G < 45) drop sharply.
    const countVividMagenta = async (time: number, label: string) => {
      const p = join(outDir, `${label}.png`);
      await run(ffmpeg, [
        ...ffmpegBase, "-ss", String(time), "-i", result.outputPath,
        "-frames:v", "1", "-threads", "1", "-update", "1", p,
      ]);
      const { data, info } = await sharp(p).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      let vivid = 0;
      for (let i = 0; i < info.width * info.height * 3; i += 3) {
        if (data[i]! > 190 && data[i + 1]! < 50 && data[i + 2]! > 120) vivid++;
      }
      return vivid;
    };

    const atStart = await countVividMagenta(0.2, "t02");
    const atMid = await countVividMagenta(0.7, "t07");
    const atPix = await countVividMagenta(1.35, "t135");
    const afterMask = await countVividMagenta(1.6, "t16");

    // Unmasked square on 720x1280 is 72x72 = ~5184 vivid magenta pixels
    expect(afterMask).toBeGreaterThan(3500);
    // Gaussian blur with strength=65 smears logo into dark surround so vivid magenta drops dramatically
    expect(atStart).toBeLessThan(afterMask * 0.2);
    expect(atMid).toBeLessThan(afterMask * 0.2);
    // Pixelate averages the 72x72 logo into coarse dark/magenta blocks (still noticeably reduced vs sharp)
    expect(atPix).toBeLessThan(afterMask * 0.9);
  }, 45_000);
});
