import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MediaEngine } from "@mos/schemas";
import { Workspace } from "@mos/workspace";
import { hashFile } from "@mos/media-engine";
import { importFiles } from "../src/index.ts";

export function fakeEngine(): MediaEngine {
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
    importVersion: async () => { throw new Error("The fake engine cannot check uploaded videos."); },
    enhancePhoto: async (_a, out) => ({ path: await write(out), width: 1, height: 1 }),
  };
}

export async function fixture() {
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
