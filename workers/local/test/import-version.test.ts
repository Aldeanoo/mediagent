import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { hashFile, mediaFacts, readMedia } from "@mos/media-engine";
import { Job, UPLOAD_BLOCKERS, newId, type ImportedVersion } from "@mos/schemas";
import { afterAll, beforeAll, expect, it } from "vitest";
import { runJob } from "../src/index.ts";

let workspaceDir: string;

async function clip(name: string, video: string[]) {
  const path = join(workspaceDir, "sources", name);
  await promisify(execFile)(process.env.MOS_FFMPEG ?? "ffmpeg", [
    "-hide_banner", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=720x1280:rate=30:duration=4",
    "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=4", ...video, "-c:a", "aac", "-shortest", path,
  ], { windowsHide: true });
  return path;
}

beforeAll(async () => {
  workspaceDir = await mkdtemp(join(tmpdir(), "mos-worker-import-"));
  await mkdir(join(workspaceDir, "sources"));
});

afterAll(async () => {
  if (workspaceDir) await rm(workspaceDir, { recursive: true, force: true });
});

async function importVersion(sourcePath: string, maxFinalBytes?: number) {
  const now = new Date().toISOString();
  const job = Job.parse({
    id: newId("job"), businessId: newId("business"), type: "import_version", status: "processing", attempts: 1,
    input: {
      contentId: newId("content"), source: { location: "local", path: sourcePath }, fileName: "fixture.mp4",
      sizeBytes: 1, sha256: await hashFile(sourcePath), maxFinalBytes,
    },
    idempotencyKey: "import:" + sourcePath, createdAt: now, updatedAt: now,
  });
  const outDir = join(workspaceDir, "jobs", job.id, "1");
  await mkdir(outDir, { recursive: true });
  const result = await runJob(job, {
    workspaceDir, getAsset: async () => { throw new Error("no assets"); }, getVersionSource: async () => ({ sourcePath, outDir }),
  }) as ImportedVersion;
  return { result, outDir };
}

it("keeps an H.264 upload as is and converts an HEVC one to H.264 on the worker", async () => {
  const h264 = await clip("h264.mp4", ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"]);
  const kept = await importVersion(h264);
  if (!kept.result.ok) throw new Error(JSON.stringify(kept.result.blockers));
  expect(kept.result).toMatchObject({ converted: false, sha256: await hashFile(h264) });
  expect(kept.result.final.outputPath).toBe(h264);
  expect(kept.result.preview.outputPath).toBe(join(kept.outDir, "preview.mp4"));
  expect(kept.result.preview.deliverable.qa?.passed).toBe(true);

  const hevc = await clip("hevc.mp4", ["-c:v", "libx265", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-tag:v", "hvc1", "-x265-params", "log-level=error"]);
  const converted = await importVersion(hevc, 3_000_000);
  if (!converted.result.ok) throw new Error(JSON.stringify(converted.result.blockers));
  expect(converted.result).toMatchObject({ converted: true, probe: { videoCodec: "hevc" } });
  expect(converted.result.final.outputPath).toBe(join(converted.outDir, "final.mp4"));
  expect(converted.result.final.deliverable.qa?.passed).toBe(true);
  expect(converted.result.final.deliverable.sizeBytes).toBeLessThanOrEqual(3_000_000);
  expect(mediaFacts(await readMedia(converted.result.final.outputPath))).toMatchObject({ videoCodec: "h264", width: 720, height: 1280 });
}, 120_000);

it("refuses a file that cannot be decoded and leaves no output", async () => {
  const broken = join(workspaceDir, "sources", "broken.mp4");
  await writeFile(broken, "not a video");
  const { result } = await importVersion(broken);
  expect(result).toMatchObject({ ok: false, blockers: [UPLOAD_BLOCKERS.damaged] });
});

it("refuses a source outside the workspace", async () => {
  const now = new Date().toISOString();
  const job = Job.parse({
    id: newId("job"), businessId: newId("business"), type: "import_version", status: "processing", input: {},
    idempotencyKey: "outside", createdAt: now, updatedAt: now,
  });
  await expect(runJob(job, {
    workspaceDir, getAsset: async () => { throw new Error("no assets"); },
    getVersionSource: async () => ({ sourcePath: join(tmpdir(), "elsewhere.mp4"), outDir: join(workspaceDir, "jobs") }),
  })).rejects.toThrow("Falta el vídeo subido");
});
