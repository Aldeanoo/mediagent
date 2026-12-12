import { execFile } from "node:child_process";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { hashFile, mediaEngine } from "@mos/media-engine";
import { buildPanelSnapshot, proposeRevision, retryLocalJob, runOne, setEngine, uploadVersion, useRevision } from "../src/index.ts";
import { fakeEngine, fixture } from "./support.ts";

const run = promisify(execFile);
// Test folders live in the temp folder, which the default local-path rule protects.
process.env.MOS_IMPORT_ROOTS = tmpdir();
const ffmpeg = process.env.MOS_FFMPEG ?? "ffmpeg";

/** A real MP4 test pattern inside the authorized source folder. */
async function video(dir: string, name: string, options: { size?: string; seconds?: number; fps?: number; audio?: boolean; codec?: string[] } = {}) {
  const path = join(dir, name);
  const seconds = options.seconds ?? 4;
  const audio = options.audio !== false;
  await run(ffmpeg, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", `testsrc2=size=${options.size ?? "720x1280"}:rate=${options.fps ?? 30}:duration=${seconds}`,
    ...(audio ? ["-f", "lavfi", "-i", `sine=frequency=440:sample_rate=48000:duration=${seconds}`] : []),
    ...(options.codec ?? ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"]),
    ...(audio ? ["-c:a", "aac", "-shortest"] : []), "-movflags", "+faststart", path,
  ]);
  return path;
}

/** Workspace with an authorized source folder; renders of plans are fake, uploaded videos go through the real engine. */
async function setup() {
  setEngine(fakeEngine());
  const base = await fixture();
  const fake = fakeEngine();
  setEngine({ ...fake, probe: mediaEngine.probe, importVersion: mediaEngine.importVersion });
  const { ws, content } = base;
  const id = content.id;
  const source = join(ws.dir, "..", "source");
  return {
    ...base, id, source,
    state: () => ws.content(id),
    plan: (title: string) => ({ ...base.plan, title }),
    generate: async (title: string) => {
      const { revision, job } = await proposeRevision(ws, id, { ...base.plan, title });
      expect((await runOne(ws, job)).status).toBe("completed");
      return revision.id;
    },
    upload: async (path: string) => {
      const { job, warnings } = await uploadVersion(ws, id, path);
      expect((await ws.content(id)).status).toBe("rendering");
      return { job: await runOne(ws, job), warnings };
    },
  };
}

describe("a video uploaded as a version", () => {
  it("becomes version n+1 with the uploaded bytes as its file and a 720p preview, and leaves the original alone", async () => {
    const t = await setup();
    const v1 = await t.generate("v1");
    const path = await video(t.source, "final cut.mp4", { size: "1080x1920" });
    const before = await stat(path);
    const sha256 = await hashFile(path);

    const { job, warnings } = await t.upload(path);
    expect(job.status).toBe("completed");
    expect(warnings).toEqual([]);
    const content = await t.state();
    const uploaded = await t.ws.revision(t.id, 2);
    expect(content).toMatchObject({ status: "ready", currentRevisionId: uploaded.id });
    expect(content.inUseRevisionId).toBeUndefined();
    expect(uploaded).toMatchObject({
      origin: "upload", upload: { fileName: "final cut.mp4", sha256, converted: false, sourceCodec: "h264", warnings: [], jobId: job.id },
      final: { kind: "final", sha256, width: 1080, height: 1920, qa: { passed: true } },
      preview: { kind: "preview", width: 720, height: 1280, qa: { passed: true } },
    });
    expect(uploaded.editPlan).toBeUndefined();
    const dir = await t.ws.revisionDirOf(t.id, uploaded.id);
    expect(t.ws.p(uploaded.final!.path!)).toBe(join(dir, "final.mp4"));
    expect(await hashFile(t.ws.p(uploaded.final!.path!))).toBe(sha256);
    expect(await hashFile(t.ws.p(uploaded.preview!.path!))).toBe(uploaded.preview!.sha256);
    expect(uploaded.posterPath).toBeDefined();
    expect(uploaded.storyboardPaths).toHaveLength(2);
    const after = await stat(path);
    expect([await hashFile(path), after.mtimeMs, after.size]).toEqual([sha256, before.mtimeMs, before.size]);
    expect((await t.ws.revision(t.id, v1)).origin).toBe("generated");
  }, 60_000);

  it("is in use at once with its own file, and is never reworked or rendered", async () => {
    const t = await setup();
    await t.generate("v1");
    await t.upload(await video(t.source, "upload.mp4"));
    const uploaded = await t.ws.revision(t.id, 2);

    const used = await useRevision(t.ws, t.id, uploaded.id);
    expect(used.job).toBeUndefined();
    expect(used.content).toMatchObject({ inUseRevisionId: uploaded.id });
    expect(used.content.pendingUseRevisionId).toBeUndefined();
    expect((await t.ws.jobs()).filter(({ type }) => type === "render_final")).toEqual([]);

    await expect(proposeRevision(t.ws, t.id, t.plan("bis"), { mode: "replace" }))
      .rejects.toMatchObject({ code: "version_in_use" });
    expect((await t.ws.revision(t.id, 2)).final).toEqual(uploaded.final);
  }, 60_000);

  it("refuses to rework an uploaded version that is not in use", async () => {
    const t = await setup();
    await t.generate("v1");
    await t.upload(await video(t.source, "upload.mp4"));
    await expect(proposeRevision(t.ws, t.id, t.plan("bis"), { mode: "replace" }))
      .rejects.toMatchObject({ code: "uploaded_version", message: expect.stringContaining("sube otro vídeo") });
    expect((await t.state()).status).toBe("ready");
  }, 60_000);

  it("lets another version be created from a plan when a generated one exists, and refuses it when none does", async () => {
    const t = await setup();
    await t.upload(await video(t.source, "first.mp4"));
    await expect(proposeRevision(t.ws, t.id, t.plan("v2"))).rejects.toMatchObject({ code: "no_generated_version" });
    expect((await t.ws.revisions(t.id)).map(({ origin }) => origin)).toEqual(["upload"]);

    const other = await setup();
    await other.generate("v1");
    await other.upload(await video(other.source, "second.mp4"));
    const { revision, job } = await proposeRevision(other.ws, other.id, other.plan("v3"));
    expect((await runOne(other.ws, job)).status).toBe("completed");
    expect(revision).toMatchObject({ number: 3, origin: "generated" });
  }, 60_000);

  it("converts an HEVC upload once, says so, and shows it as uploaded in the panel", async () => {
    const t = await setup();
    const path = await video(t.source, "hevc.mp4", {
      codec: ["-c:v", "libx265", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-tag:v", "hvc1", "-x265-params", "log-level=error"],
    });
    const sha256 = await hashFile(path);
    expect((await t.upload(path)).job.status).toBe("completed");
    const uploaded = await t.ws.revision(t.id, 1);
    expect(uploaded.upload).toMatchObject({ sha256, converted: true, sourceCodec: "hevc" });
    expect(uploaded.final!.sha256).not.toBe(sha256);
    expect(uploaded.final!.qa?.checks).toContainEqual(expect.objectContaining({ name: "sdr_bt709", passed: true }));
    expect(await hashFile(path)).toBe(sha256);

    const panel = await mkdtemp(join(tmpdir(), "mos-panel-"));
    process.env.MOS_PANEL_DIR = panel;
    const card = (await buildPanelSnapshot(t.ws, { focusContentId: t.id })).contents[0]!;
    expect(card).toMatchObject({ revision: 1, uploaded: true, uploadNotes: "Convertido a H.264 para que se vea bien en redes" });
    expect(await hashFile(join(panel, card.videoFile!))).toBe(uploaded.preview!.sha256);
  }, 60_000);

  it("repackages a QuickTime upload as MP4 without converting it, and says so", async () => {
    const t = await setup();
    const path = await video(t.source, "phone.mov");
    const sha256 = await hashFile(path);
    expect((await t.upload(path)).job.status).toBe("completed");
    const uploaded = await t.ws.revision(t.id, 1);
    expect(uploaded.upload).toMatchObject({ sha256, converted: false, remuxed: true, sourceCodec: "h264", warnings: [] });
    expect(uploaded.final).toMatchObject({ mime: "video/mp4", path: expect.stringMatching(/\/final\.mp4$/), qa: { passed: true } });
    expect(uploaded.final!.sha256).not.toBe(sha256);
    expect(await hashFile(path)).toBe(sha256);
    const panel = await mkdtemp(join(tmpdir(), "mos-panel-"));
    process.env.MOS_PANEL_DIR = panel;
    const card = (await buildPanelSnapshot(t.ws, { focusContentId: t.id })).contents[0]!;
    expect(card).toMatchObject({ uploaded: true, uploadNotes: "Reempaquetado en MP4 sin recodificar la imagen para que las redes lo acepten" });
  }, 60_000);

  it("tells the panel while an upload is processed and which version another one starts from", async () => {
    const t = await setup();
    const card = async (s = t) => (await buildPanelSnapshot(s.ws, { publishMedia: false })).contents[0]!;
    await t.generate("v1");
    const { job } = await uploadVersion(t.ws, t.id, await video(t.source, "second.mp4"));
    const processing = await card();
    expect(processing).toMatchObject({ revision: 1, status: "rendering", processingUpload: true });
    expect(processing.uploaded).toBeUndefined();
    expect((await runOne(t.ws, job)).status).toBe("completed");
    const done = await card();
    expect(done).toMatchObject({ revision: 2, status: "ready", uploaded: true, planBase: 1 });
    expect(done.processingUpload).toBeUndefined();

    const only = await setup();
    await only.upload(await video(only.source, "first.mp4"));
    const uploadedOnly = await card(only);
    expect(uploadedOnly).toMatchObject({ revision: 1, uploaded: true });
    expect(uploadedOnly.planBase).toBeUndefined();
  }, 60_000);

  it("keeps a silent, short, 15 fps, oversized video with its warnings", async () => {
    const t = await setup();
    const { job, warnings } = await t.upload(await video(t.source, "odd.mp4", { size: "1440x2560", seconds: 2, fps: 15, audio: false }));
    const codes = ["no_audio", "unusual_duration", "unusual_fps", "unusual_size"];
    expect(warnings.map(({ code }) => code)).toEqual(codes);
    expect(job.status).toBe("completed");
    expect((await t.ws.revision(t.id, 1)).upload?.warnings.map(({ code }) => code)).toEqual(codes);
  }, 60_000);

  it("refuses horizontal, video-less and small files before anything changes", async () => {
    const t = await setup();
    const v1 = await t.generate("v1");
    const audio = join(t.source, "voice.m4a");
    await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-c:a", "aac", audio]);
    const cases = [
      [await video(t.source, "horizontal.mp4", { size: "2560x1440", seconds: 1 }), "El vídeo debe ser vertical (9:16)."],
      [audio, "El archivo no tiene pista de vídeo."],
      [await video(t.source, "small.mp4", { size: "360x640" }), "El vídeo debe medir al menos 720×1280."],
      [join(t.source, "notes.mp4"), "El archivo está dañado o no se puede leer."],
    ] as const;
    await writeFile(cases[3][0], "not a video");
    for (const [path, message] of cases) {
      await expect(uploadVersion(t.ws, t.id, path)).rejects.toMatchObject({ code: "upload_rejected", message });
    }
    const outside = await video(await mkdtemp(join(tmpdir(), "mos-elsewhere-")), "elsewhere.mp4");
    await expect(uploadVersion(t.ws, t.id, outside)).rejects.toMatchObject({ code: "invalid" });
    expect(await t.state()).toMatchObject({ status: "ready", currentRevisionId: v1 });
    expect((await t.ws.jobs()).filter(({ type }) => type === "import_version")).toEqual([]);
  }, 60_000);

  it("fails a damaged file in its job without a version and releases the content, also when retried", async () => {
    const t = await setup();
    const v1 = await t.generate("v1");
    const good = await video(t.source, "good.mp4");
    const bytes = await readFile(good);
    const damaged = join(t.source, "damaged.mp4");
    await writeFile(damaged, bytes.subarray(0, Math.floor(bytes.length * 0.6)));

    const { job } = await uploadVersion(t.ws, t.id, damaged);
    // Nothing else starts while the video is processed, and a second click gets the same job.
    await expect(proposeRevision(t.ws, t.id, t.plan("v2"))).rejects.toMatchObject({ code: "content_rendering" });
    expect((await uploadVersion(t.ws, t.id, damaged)).job.id).toBe(job.id);
    const failed = await runOne(t.ws, job);
    expect(failed).toMatchObject({ status: "failed", error: { code: "upload_rejected", message: "El archivo está dañado o no se puede leer.", retryable: false } });
    expect(await t.state()).toMatchObject({ status: "ready", currentRevisionId: v1 });
    expect(await t.ws.revisions(t.id)).toHaveLength(1);
    await expect(retryLocalJob(t.ws, job.id)).rejects.toMatchObject({ code: "invalid" });
    expect(await readFile(damaged)).toEqual(bytes.subarray(0, Math.floor(bytes.length * 0.6)));
  }, 60_000);

  it("fails without a version when the file changed after it was chosen", async () => {
    const t = await setup();
    const path = await video(t.source, "changing.mp4");
    const { job } = await uploadVersion(t.ws, t.id, path);
    await video(t.source, "changing.mp4", { seconds: 5 });
    expect(await runOne(t.ws, job)).toMatchObject({ status: "failed", error: { code: "source_changed" } });
    expect(await t.state()).toMatchObject({ status: "draft" });
    expect(await t.ws.revisions(t.id)).toEqual([]);
  }, 60_000);
});
