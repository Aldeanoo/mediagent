import { tmpdir } from "node:os";
import { join } from "node:path";
import { EditPlan, EditingPreferences, Job, MediaAsset, Transcript, newId } from "@mos/schemas";
import { mediaEngine } from "@mos/media-engine";
import { expect, it, vi } from "vitest";
import { runJob, UnsupportedLocalJobError } from "../src/index.ts";

it("dispatches each media job with validated inputs and maps QA to the deliverable", async () => {
  const workspaceDir = join(tmpdir(), "mos-worker-fixture");
  const now = new Date().toISOString();
  const businessId = newId("business");
  const assetId = newId("asset");
  const asset = MediaAsset.parse({
    id: assetId, businessId, sha256: "0".repeat(64), sizeBytes: 0, kind: "video",
    originalPath: join(workspaceDir, "source.mp4"), fileName: "source.mp4", probe: {}, importedAt: now,
  });
  const transcript = Transcript.parse({ assetId, language: "it", model: "large-v3", words: [], segments: [], createdAt: now });
  const job = (type: Job["type"], input: Record<string, unknown> = {}) => Job.parse({
    id: newId("job"), businessId, type, status: "queued", input,
    idempotencyKey: type + ":worker-test", createdAt: now, updatedAt: now,
  });
  const plan = EditPlan.parse({ title: "Worker test", clips: [{ assetId, start: 0, end: 1 }] });
  const outDir = join(workspaceDir, "revision");
  const engine = {
    ...mediaEngine,
    makeProxy: vi.fn().mockResolvedValue({ proxyPath: "proxy", posterPath: "poster" }),
    makeContactSheet: vi.fn().mockResolvedValue({ path: "sheet", timestamps: [.5] }),
    transcribe: vi.fn().mockResolvedValue(transcript),
    enhancePhoto: vi.fn().mockResolvedValue({ path: "enhanced", width: 4, height: 5 }),
    render: vi.fn().mockImplementation(async (_, kind) => ({
      outputPath: join(outDir, kind + ".mp4"), posterPath: "poster", storyboardPaths: [], commands: [],
      deliverable: { kind },
    })),
    verify: vi.fn().mockResolvedValue({ passed: true, checks: [], at: now }),
  };
  const getAsset = async () => asset;
  const deps = {
    engine, workspaceDir, getAsset,
    getRenderContext: async () => ({
      workspaceDir, outDir, getAsset, getTranscript: async () => transcript, editing: EditingPreferences.parse({}),
    }),
  };
  expect(await runJob(job("proxy", { assetId }), deps)).toHaveProperty("proxyPath");
  expect(engine.makeProxy).toHaveBeenCalledWith(asset, join(workspaceDir, "inventory", "proxies"), undefined);
  expect(await runJob(job("contact_sheet", { assetId, frames: 1 }), deps)).toHaveProperty("timestamps", [.5]);
  expect(engine.makeContactSheet).toHaveBeenCalledWith(asset, expect.stringContaining(assetId), { frames: 1 });
  expect(await runJob(job("transcribe", { assetId, language: "it" }), deps)).toHaveProperty("transcript.language", "it");
  expect(await runJob(job("photo_enhance", { assetId, aspect: "4:5" }), deps)).toHaveProperty("width", 4);
  expect(await runJob(job("render_preview", { plan }), deps)).toHaveProperty("deliverable.qa.passed", true);
  expect(await runJob(job("render_final", { plan }), deps)).toHaveProperty("deliverable.kind", "final");
  expect(engine.verify).toHaveBeenCalledTimes(2);
  await expect(runJob(job("report"), deps)).rejects.toBeInstanceOf(UnsupportedLocalJobError);
  await expect(runJob(job("proxy", { assetId: "../other" }), deps)).rejects.toThrow("invalid asset id");
});
