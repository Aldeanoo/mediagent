import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MediaTimeout, hashFile, mediaEngine, mediaFacts, readMedia, verifyFile } from "../src/index.ts";
import { ffmpeg, ffmpegBase, run } from "../src/process.ts";
import { containerFacts, videoStream } from "../src/probe.ts";
import { bitrateCap, cappedBitrate, encodeFlags } from "../src/video.ts";
import { MAX_VERSION_UPLOAD_BYTES } from "@mos/schemas";

let dir: string;

/** Encodes a test pattern. `audio: false` leaves the file silent. */
async function clip(name: string, options: { size: string; seconds?: number; fps?: number; audio?: boolean; video?: string[] }) {
  const path = join(dir, name);
  const seconds = options.seconds ?? 4;
  await run(ffmpeg, [
    ...ffmpegBase, "-f", "lavfi", "-i", `testsrc2=size=${options.size}:rate=${options.fps ?? 30}:duration=${seconds}`,
    ...(options.audio === false ? [] : ["-f", "lavfi", "-i", `sine=frequency=440:sample_rate=48000:duration=${seconds}`]),
    ...(options.video ?? ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"]),
    ...(options.audio === false ? [] : ["-c:a", "aac", "-shortest"]), "-movflags", "+faststart", path,
  ]);
  return path;
}

const out = (name: string) => join(dir, "out-" + name);

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "mos-upload-test-"));
});

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe("a finished video uploaded as a version", () => {
  it("keeps a valid H.264 upload as is and makes a verified 720p preview, poster and storyboard", async () => {
    const source = await clip("valid.mp4", { size: "1080x1920" });
    const before = await stat(source);
    const sha256 = await hashFile(source);
    const result = await mediaEngine.importVersion(source, out("valid"));
    if (!result.ok) throw new Error(JSON.stringify(result.blockers));
    expect(result).toMatchObject({ sha256, converted: false, warnings: [] });
    expect(result.final.outputPath).toBe(source);
    expect(result.final.deliverable).toMatchObject({ kind: "final", sha256, width: 1080, height: 1920, qa: { passed: true } });
    expect(result.preview.deliverable).toMatchObject({ kind: "preview", width: 720, height: 1280, qa: { passed: true } });
    expect(result.preview.deliverable.qa?.fileSha256).toBe(await hashFile(result.preview.outputPath));
    expect(mediaFacts(await readMedia(result.preview.outputPath))).toMatchObject({ videoCodec: "h264", audioCodec: "aac", width: 720, height: 1280 });
    expect((await sharp(result.posterPath).metadata()).width).toBe(720);
    expect(result.storyboardPaths).toHaveLength(2);
    for (const frame of result.storyboardPaths) expect((await stat(frame)).size).toBeGreaterThan(0);
    const after = await stat(source);
    expect([await hashFile(source), after.mtimeMs, after.size]).toEqual([sha256, before.mtimeMs, before.size]);
  }, 60_000);

  it("converts HEVC and HDR uploads once to H.264 SDR BT.709 and says so", async () => {
    const hevc = await clip("hevc.mp4", { size: "720x1280", video: ["-c:v", "libx265", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-tag:v", "hvc1", "-x265-params", "log-level=error"] });
    const hdr = await clip("hdr.mp4", { size: "720x1280", video: [
      "-vf", "format=yuv420p10le,setparams=range=limited:color_trc=arib-std-b67:color_primaries=bt2020:colorspace=bt2020nc",
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p10le",
      "-color_primaries", "bt2020", "-color_trc", "arib-std-b67", "-colorspace", "bt2020nc",
    ] });
    for (const [name, source] of [["hevc", hevc], ["hdr", hdr]] as const) {
      const sha256 = await hashFile(source);
      const result = await mediaEngine.importVersion(source, out(name));
      if (!result.ok) throw new Error(JSON.stringify(result.blockers));
      expect(result.converted, name).toBe(true);
      expect(result.final.outputPath).toBe(join(out(name), "final.mp4"));
      expect(result.final.deliverable.sha256).not.toBe(sha256);
      expect(result.final.deliverable.qa?.checks).toContainEqual(expect.objectContaining({ name: "sdr_bt709", passed: true }));
      const video = videoStream(await readMedia(result.final.outputPath));
      expect(video).toMatchObject({ codec_name: "h264", color_transfer: "bt709", color_primaries: "bt709", pix_fmt: "yuv420p" });
      expect(await hashFile(source)).toBe(sha256);
    }
  }, 90_000);

  it("refuses horizontal, silent-only, damaged and small videos without writing anything", async () => {
    const valid = await clip("for-damage.mp4", { size: "720x1280" });
    const damaged = join(dir, "damaged.mp4");
    const bytes = await readFile(valid);
    await writeFile(damaged, bytes.subarray(0, Math.floor(bytes.length * 0.6)));
    const audioOnly = join(dir, "audio.m4a");
    await run(ffmpeg, [...ffmpegBase, "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=4", "-c:a", "aac", audioOnly]);
    const cases = [
      [await clip("horizontal.mp4", { size: "2560x1440", seconds: 1 }), "not_vertical"],
      [audioOnly, "no_video"],
      [damaged, "damaged"],
      [join(dir, "garbage.mp4"), "damaged"],
      [await clip("small.mp4", { size: "360x640" }), "too_small"],
    ] as const;
    await writeFile(cases[3][0], "not a video at all");
    for (const [source, code] of cases) {
      const target = out("refused-" + code + "-" + cases.findIndex(([path]) => path === source));
      const result = await mediaEngine.importVersion(source, target);
      expect(result.ok, source).toBe(false);
      if (!result.ok) expect(result.blockers.map((b) => b.code), source).toEqual([code]);
      expect(await readdir(target).catch(() => [])).toEqual([]);
    }
  }, 60_000);

  it("accepts a silent, short, 15 fps, oversized video with its warnings", async () => {
    const source = await clip("odd.mp4", { size: "1440x2560", seconds: 2, fps: 15, audio: false });
    const result = await mediaEngine.importVersion(source, out("odd"));
    if (!result.ok) throw new Error(JSON.stringify(result.blockers));
    expect(result.warnings.map((w) => w.code)).toEqual(["no_audio", "unusual_duration", "unusual_fps", "unusual_size"]);
    expect(result.converted).toBe(false);
    expect(result.preview.deliverable.qa?.passed).toBe(true);
    expect(mediaFacts(await readMedia(result.preview.outputPath)).hasAudio).toBe(false);
  }, 60_000);
});

/** MD5 of the video packets as stored: equal only when the picture was not re-encoded. */
const pictureDigest = (path: string) => run(ffmpeg, [...ffmpegBase, "-i", path, "-map", "0:V:0", "-c", "copy", "-f", "md5", "-"]);

describe("an H.264 upload that is not a clean MP4", () => {
  it("repackages a QuickTime file with PCM audio as MP4 with AAC, without re-encoding the picture", async () => {
    const source = join(dir, "quicktime.mov");
    await run(ffmpeg, [
      ...ffmpegBase, "-f", "lavfi", "-i", "testsrc2=size=720x1280:rate=30:duration=4", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=4",
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-shortest", source,
    ]);
    expect(containerFacts(await readMedia(source)).brand?.trim()).toBe("qt");
    const sha256 = await hashFile(source);
    const result = await mediaEngine.importVersion(source, out("quicktime"));
    if (!result.ok) throw new Error(JSON.stringify(result.blockers));
    expect(result).toMatchObject({ converted: false, remuxed: true });
    expect(result.warnings.map(({ code }) => code)).toEqual(["audio_converted"]);
    expect(result.final.outputPath).toBe(join(out("quicktime"), "final.mp4"));
    expect(result.final.deliverable).toMatchObject({ kind: "final", mime: "video/mp4", qa: { passed: true } });
    const data = await readMedia(result.final.outputPath);
    expect(containerFacts(data)).toMatchObject({ brand: "isom", streams: 2 });
    expect(mediaFacts(data)).toMatchObject({ videoCodec: "h264", audioCodec: "aac", width: 720, height: 1280 });
    expect(await pictureDigest(result.final.outputPath)).toBe(await pictureDigest(source));
    expect(await hashFile(source)).toBe(sha256);
  }, 60_000);

  it("refuses a repackaged file above the limit before checking it or making a preview", async () => {
    const source = join(dir, "quicktime-large.mov");
    await run(ffmpeg, [
      ...ffmpegBase, "-f", "lavfi", "-i", "testsrc2=size=720x1280:rate=30:duration=2", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2",
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-shortest", source,
    ]);
    const target = out("quicktime-large");
    const result = await mediaEngine.importVersion(source, target, { maxFinalBytes: 1_000 });
    expect(result).toMatchObject({ ok: false, blockers: [{ code: "too_large_converted" }] });
    expect(await readdir(target).catch(() => [])).toEqual([]);
  }, 60_000);

  it("drops the extra tracks of an MP4 and keeps its AAC sound and picture as they are", async () => {
    const plain = await clip("two-sounds-base.mp4", { size: "720x1280" });
    const source = join(dir, "two-sounds.mp4");
    await run(ffmpeg, [...ffmpegBase, "-i", plain, "-map", "0:v", "-map", "0:a", "-map", "0:a", "-c", "copy", "-movflags", "+faststart", source]);
    const result = await mediaEngine.importVersion(source, out("two-sounds"));
    if (!result.ok) throw new Error(JSON.stringify(result.blockers));
    expect(result).toMatchObject({ converted: false, remuxed: true, warnings: [] });
    expect(containerFacts(await readMedia(result.final.outputPath)).streams).toBe(2);
    expect(await pictureDigest(result.final.outputPath)).toBe(await pictureDigest(source));
  }, 60_000);
});

describe("a conversion bounded by the version limit", () => {
  const noisyHevc = () => clip("noisy-hevc.mp4", { size: "720x1280", video: [
    "-vf", "noise=alls=60:allf=t", "-c:v", "libx265", "-preset", "ultrafast", "-x265-params", "log-level=error:crf=12",
    "-pix_fmt", "yuv420p", "-tag:v", "hvc1",
  ] });

  it("caps the peak bitrate of every encoder only when asked", () => {
    for (const encoder of ["libx264", "h264_nvenc", "h264_qsv", "h264_amf"]) {
      expect(encodeFlags(encoder, false, { peak: 4_000_000, target: 3_000_000 }).join(" "), encoder).toContain("-maxrate 4000000 -bufsize 4000000");
      expect(encodeFlags(encoder, false), encoder).not.toContain("-maxrate");
    }
    // A 90 s video with sound fits 500 MB with the cap at most for its whole length plus one second of buffer.
    const cap = bitrateCap(90, MAX_VERSION_UPLOAD_BYTES, 192_000);
    expect(cap * 91 + 192_000 * 90).toBeLessThanOrEqual(MAX_VERSION_UPLOAD_BYTES * 8);
    expect(cappedBitrate({ durationSec: 90, width: 1080, height: 1920, fps: 30 }, MAX_VERSION_UPLOAD_BYTES, 192_000).peak).toBe(cap);
  });

  it("keeps short clips at a bitrate the H.264 level of their picture allows", () => {
    // High profile: level 4.1 (1080×1920 at 30 fps) and 4.2 (at 60 fps) allow 62.5 Mbit/s, 5.1 (4K) 300 Mbit/s.
    for (const [seconds, width, height, fps, peak] of [
      [15, 1080, 1920, 30, 62_500_000], [3, 1080, 1920, 30, 62_500_000], [3, 1080, 1920, 60, 62_500_000],
      [3, 720, 1280, 30, 62_500_000], [3, 2160, 3840, 30, 300_000_000], [3, 1080, 1920, undefined, 62_500_000],
    ] as const) {
      const limit = cappedBitrate({ durationSec: seconds, width, height, fps }, MAX_VERSION_UPLOAD_BYTES, 192_000);
      expect(limit.peak, `${seconds} s ${width}×${height}`).toBe(peak);
      // Encoders without a capped quality mode aim at what the picture needs, far below the peak.
      expect(limit.target).toBe(Math.floor(width * height * (fps ?? 30) * 0.25));
      for (const encoder of ["h264_qsv", "h264_amf"]) {
        const flags = encodeFlags(encoder, false, limit);
        expect(flags[flags.indexOf("-b:v") + 1], encoder).toBe(String(limit.target));
        expect(flags[flags.indexOf("-maxrate") + 1], encoder).toBe(String(peak));
      }
    }
    expect(cappedBitrate({ durationSec: 15, width: 1080, height: 1920, fps: 30 }, MAX_VERSION_UPLOAD_BYTES, 192_000).target).toBe(15_552_000);
  });

  it("converts a short clip with a peak its H.264 level allows, not one sized only by the limit", async () => {
    const source = await clip("short-hevc.mp4", { size: "720x1280", video: ["-c:v", "libx265", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-tag:v", "hvc1", "-x265-params", "log-level=error"] });
    const result = await mediaEngine.importVersion(source, out("short-hevc"));
    if (!result.ok) throw new Error(JSON.stringify(result.blockers));
    const command = result.commands[0]!;
    expect(Number(command[command.indexOf("-maxrate") + 1])).toBeLessThanOrEqual(62_500_000);
  }, 60_000);

  it("keeps the native size and stays under the limit", async () => {
    const source = await noisyHevc();
    const maxFinalBytes = 3_000_000;
    const result = await mediaEngine.importVersion(source, out("capped"), { maxFinalBytes });
    if (!result.ok) throw new Error(JSON.stringify(result.blockers));
    expect(result.converted).toBe(true);
    expect(result.final.deliverable).toMatchObject({ width: 720, height: 1280, qa: { passed: true } });
    expect(result.final.deliverable.sizeBytes).toBeLessThanOrEqual(maxFinalBytes);
    expect(result.commands[0]).toEqual(expect.arrayContaining(["-maxrate"]));
  }, 90_000);

  it("refuses at once a video too long to fit the limit once converted, writing nothing", async () => {
    const source = await noisyHevc();
    const target = out("too-long");
    const result = await mediaEngine.importVersion(source, target, { maxFinalBytes: 500_000 });
    expect(result).toMatchObject({ ok: false, blockers: [{ code: "too_large_converted" }] });
    expect(await readdir(target).catch(() => [])).toEqual([]);
  }, 60_000);
});

describe("time limits of the media tools", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("fails a hung probe or decode with media_timeout instead of calling the file damaged", async () => {
    const source = await clip("timeout.mp4", { size: "720x1280", seconds: 2 });
    vi.stubEnv("MOS_DECODE_TIMEOUT_MS", "1");
    await expect(verifyFile(source, { audio: "kept", color: "sdr" })).rejects.toMatchObject({
      code: "media_timeout", message: expect.stringContaining("MOS_DECODE_TIMEOUT_MS"),
    });
    await expect(mediaEngine.importVersion(source, out("timeout-decode"))).rejects.toBeInstanceOf(MediaTimeout);
    vi.stubEnv("MOS_PROBE_TIMEOUT_MS", "1");
    await expect(readMedia(source)).rejects.toMatchObject({ code: "media_timeout", message: expect.stringContaining("MOS_PROBE_TIMEOUT_MS") });
    await expect(mediaEngine.importVersion(source, out("timeout-probe"))).rejects.toBeInstanceOf(MediaTimeout);
    await expect(mediaEngine.probe(source)).rejects.toBeInstanceOf(MediaTimeout);
    vi.stubEnv("MOS_PROBE_TIMEOUT_MS", "soon");
    await expect(readMedia(source)).rejects.toThrow("MOS_PROBE_TIMEOUT_MS debe ser un número");
  }, 60_000);
});
