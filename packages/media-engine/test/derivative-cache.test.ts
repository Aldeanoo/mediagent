import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EditPlan, EditingPreferences, type MediaAsset, type RenderContext } from "@mos/schemas";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { audioCacheDir, cacheKey, lookupDerivativeCache, storeDerivativeCache } from "../src/derivative-cache.ts";
import { makeContactSheet } from "../src/contact-sheet.ts";
import * as processMod from "../src/process.ts";
import { makeProxy } from "../src/proxy.ts";
import { render } from "../src/render.ts";
import { verify } from "../src/verify.ts";
import { register } from "./fixtures.ts";

describe("content-hashed audio mix and derivative reuse", () => {
  let workspaceDir: string;
  let otherWorkspaceDir: string;
  let asset: MediaAsset;

  beforeAll(async () => {
    workspaceDir = await mkdtemp(join(tmpdir(), "mos-cache-ws-a-"));
    otherWorkspaceDir = await mkdtemp(join(tmpdir(), "mos-cache-ws-b-"));
    const clip = join(workspaceDir, "clip.mp4");
    await processMod.run(processMod.ffmpeg, [
      ...processMod.ffmpegBase,
      "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=3",
      "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=3",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "2", "-c:a", "aac", "-shortest", clip,
    ]);
    asset = await register(clip);
    // Warm hardware/version caches before counting spawns.
    await makeProxy(asset, join(workspaceDir, "warmup"));
  }, 30_000);

  afterAll(async () => {
    await Promise.all([
      workspaceDir && rm(workspaceDir, { recursive: true, force: true }),
      otherWorkspaceDir && rm(otherWorkspaceDir, { recursive: true, force: true }),
    ]);
  });

  const makeCtx = (wsDir: string, outDir: string): RenderContext => ({
    workspaceDir: wsDir,
    outDir,
    editing: EditingPreferences.parse({}),
    getAsset: async () => asset,
    getTranscript: async () => null,
  });

  it("honors MOS_DISABLE_DERIVATIVE_CACHE even when a valid entry exists", async () => {
    const output = join(workspaceDir, "escape-hatch.txt");
    const meta = output + ".cache.json";
    await writeFile(output, "verified output");
    const key = cacheKey({ op: "escape-hatch-test" });
    await storeDerivativeCache(meta, key, "test-tool", { output }, { ready: true });
    expect(await lookupDerivativeCache(meta, key, "test-tool", { output })).toEqual({ ready: true });
    vi.stubEnv("MOS_DISABLE_DERIVATIVE_CACHE", "1");
    try {
      expect(await lookupDerivativeCache(meta, key, "test-tool", { output })).toBeNull();
      await storeDerivativeCache(meta, key, "test-tool", { output }, { ready: false });
      expect(await lookupDerivativeCache(meta, key, "test-tool", { output })).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("reuses audio mix and loudness mastering across preview->final and rejects tampered cache", async () => {
    const outDir = join(workspaceDir, "rev1");
    const ctx = makeCtx(workspaceDir, outDir);
    const plan = EditPlan.parse({
      title: "Cache render pair",
      format: "9:16",
      clips: [{ assetId: asset.id, start: 0, end: 2 }],
      subtitles: { enabled: false },
    });

    const preview = await render(plan, "preview", ctx);
    // Preview missed cache: audio mix + loudnorm measure(s) + video encode >= 3 commands
    expect(preview.commands.length).toBeGreaterThanOrEqual(3);

    const final = await render(plan, "final", ctx);
    // Final hit audio mix cache: ONLY the video encode command ran (no mix, no loudnorm)!
    expect(final.commands).toHaveLength(1);
    const qa = await verify(final.outputPath, plan, ctx, "final");
    expect(qa.passed, JSON.stringify(qa.checks.filter((c) => !c.passed))).toBe(true);

    // Visual-only tweak (overlay) still reuses the exact same audio mix
    const overlayPlan = EditPlan.parse({
      ...plan,
      overlays: [{ text: "Promo", start: 0, end: 1, position: "top" }],
    });
    const overlayRender = await render(overlayPlan, "preview", makeCtx(workspaceDir, join(workspaceDir, "rev-overlay")));
    expect(overlayRender.commands).toHaveLength(1);

    // Audio param change (volumeDb) invalidates cache
    const louderPlan = EditPlan.parse({
      ...plan,
      clips: [{ assetId: asset.id, start: 0, end: 2, volumeDb: -6 }],
    });
    const louderRender = await render(louderPlan, "preview", makeCtx(workspaceDir, join(workspaceDir, "rev-louder")));
    expect(louderRender.commands.length).toBeGreaterThanOrEqual(3);

    // Business isolation: a different workspace never reuses workspaceDir's audio cache
    const isolatedRender = await render(plan, "preview", makeCtx(otherWorkspaceDir, join(otherWorkspaceDir, "rev1")));
    expect(isolatedRender.commands.length).toBeGreaterThanOrEqual(3);

    // Integrity check: corrupting a cached WAV must invalidate and rebuild cleanly
    const cacheFolder = audioCacheDir(workspaceDir);
    const wavs = (await readdir(cacheFolder)).filter((name) => name.endsWith(".wav"));
    expect(wavs.length).toBeGreaterThanOrEqual(1);
    for (const wav of wavs) {
      await writeFile(join(cacheFolder, wav), Buffer.from("corrupted-wav-bytes"));
    }
    const rebuilt = await render(plan, "preview", makeCtx(workspaceDir, join(workspaceDir, "rev-rebuilt")));
    expect(rebuilt.commands.length).toBeGreaterThanOrEqual(3);
    const rebuiltQa = await verify(rebuilt.outputPath, plan, makeCtx(workspaceDir, join(workspaceDir, "rev-rebuilt")), "preview");
    expect(rebuiltQa.passed).toBe(true);
  }, 45_000);

  it("reuses compatible proxy and contact sheet via content hashes and rejects tampered outputs", async () => {
    const proxyDir = join(workspaceDir, "proxies");
    const sheetPath = join(workspaceDir, "sheet.jpg");
    await makeProxy(asset, proxyDir);
    await makeContactSheet(asset, sheetPath, { frames: 4 });

    const spy = vi.spyOn(processMod, "run");
    try {
      // 2nd calls hit cache -> 0 FFmpeg spawns
      const hitProxy = await makeProxy(asset, proxyDir);
      const hitSheet = await makeContactSheet(asset, sheetPath, { frames: 4 });
      expect(hitSheet.timestamps).toHaveLength(4);
      expect(spy.mock.calls.filter(([bin]) => bin === processMod.ffmpeg)).toHaveLength(0);

      // Tampering with proxy bytes triggers integrity miss -> rebuilds
      await writeFile(hitProxy.proxyPath, Buffer.from("stale-corrupt-mp4"));
      await makeProxy(asset, proxyDir);
      expect(spy.mock.calls.filter(([bin]) => bin === processMod.ffmpeg)).toHaveLength(1);

      // Tampering with contact-sheet sidecar toolVersion triggers miss -> rebuilds
      const metaPath = sheetPath + ".cache.json";
      const meta = JSON.parse(await readFile(metaPath, "utf8")) as Record<string, unknown>;
      await writeFile(metaPath, JSON.stringify({ ...meta, toolVersion: "ffmpeg 0.0.0-old" }), "utf8");
      await makeContactSheet(asset, sheetPath, { frames: 4 });
      expect(spy.mock.calls.filter(([bin]) => bin === processMod.ffmpeg)).toHaveLength(2);

      // Changing frames param invalidates contact-sheet cache -> rebuilds
      const sixFrames = await makeContactSheet(asset, sheetPath, { frames: 6 });
      expect(sixFrames.timestamps).toHaveLength(6);
      expect(spy.mock.calls.filter(([bin]) => bin === processMod.ffmpeg)).toHaveLength(3);
    } finally {
      spy.mockRestore();
    }

    // Ensure separate workspace folder stays isolated
    await mkdir(join(otherWorkspaceDir, "proxies"), { recursive: true });
    const otherSpy = vi.spyOn(processMod, "run");
    try {
      await makeProxy(asset, join(otherWorkspaceDir, "proxies"));
      expect(otherSpy.mock.calls.filter(([bin]) => bin === processMod.ffmpeg)).toHaveLength(1);
    } finally {
      otherSpy.mockRestore();
    }
  }, 30_000);
});
