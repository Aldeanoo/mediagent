import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MediaAsset, newId } from "@mos/schemas";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { detectVideoAcceleration, type VideoAccelerationCaps } from "../src/hardware.ts";
import { mediaFacts, readMedia } from "../src/probe.ts";
import { ffmpeg, ffmpegBase, run } from "../src/process.ts";
import { buildGpuProxyArgs, makeProxy, rotationFilters } from "../src/proxy.ts";
import { register } from "./fixtures.ts";

const fullCaps: VideoAccelerationCaps = {
  ffmpegVersion: "ffmpeg 9.0",
  cudaDecode: true,
  scaleCuda: true,
  scaleCudaP010: true,
  libplacebo: true,
  tonemapCuda: false,
  tonemapOpencl: true,
  checkedAt: new Date().toISOString(),
};

function stubAsset(probe: Partial<MediaAsset["probe"]>): MediaAsset {
  return MediaAsset.parse({
    id: newId("asset"),
    businessId: newId("business"),
    sha256: "0".repeat(64),
    sizeBytes: 1000,
    kind: "video",
    fileName: "clip.mov",
    originalPath: "C:/clip.mov",
    importedAt: new Date(0).toISOString(),
    probe,
  });
}

describe("GPU HDR proxy capability probing and argument building", () => {
  it("maps standard display rotations and rejects non-right angles", () => {
    expect(rotationFilters(0)).toEqual([]);
    expect(rotationFilters(-90)).toEqual(["transpose=1"]);
    expect(rotationFilters(270)).toEqual(["transpose=1"]);
    expect(rotationFilters(90)).toEqual(["transpose=2"]);
    expect(rotationFilters(-270)).toEqual(["transpose=2"]);
    expect(rotationFilters(180)).toEqual(["hflip", "vflip"]);
    expect(rotationFilters(-180)).toEqual(["hflip", "vflip"]);
    expect(rotationFilters(45)).toBeNull();
  });

  it("builds scale_cuda p010 pipeline for rotated HEVC HLG and resets input display rotation", () => {
    const asset = stubAsset({ width: 2160, height: 3840, rotation: -90, videoCodec: "hevc", hdr: "hlg" });
    const args = buildGpuProxyArgs(asset, "C:/clip.mov", 540, fullCaps);
    expect(args).not.toBeNull();
    expect(args).toEqual(expect.arrayContaining(["-display_rotation:v:0", "0", "-hwaccel", "cuda", "-hwaccel_output_format", "cuda"]));
    const vf = args![args!.indexOf("-filter_complex") + 1]!;
    expect(vf).toContain("scale_cuda=w=960:h=540:format=p010:interp_algo=lanczos");
    expect(vf).toContain("hwdownload,format=p010,transpose=1");
    expect(vf).toContain("zscale=tin=arib-std-b67");
  });

  it("skips GPU proxy for 10-bit H.264 HDR, unsupported codecs, missing caps, or disable flag", () => {
    const h264Hdr = stubAsset({ width: 1080, height: 1920, rotation: 0, videoCodec: "h264", hdr: "hlg" });
    expect(buildGpuProxyArgs(h264Hdr, "C:/clip.mov", 540, fullCaps)).toBeNull();

    const prores = stubAsset({ width: 1080, height: 1920, rotation: 0, videoCodec: "prores", hdr: "hlg" });
    expect(buildGpuProxyArgs(prores, "C:/clip.mov", 540, fullCaps)).toBeNull();

    const hevcHdr = stubAsset({ width: 2160, height: 3840, rotation: 0, videoCodec: "hevc", hdr: "pq" });
    expect(buildGpuProxyArgs(hevcHdr, "C:/clip.mov", 540, { ...fullCaps, scaleCudaP010: false })).toBeNull();

    vi.stubEnv("MOS_DISABLE_GPU_PROXY", "1");
    try {
      expect(buildGpuProxyArgs(hevcHdr, "C:/clip.mov", 540, fullCaps)).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  describe("real FFmpeg capability probe and rotated HEVC HLG proxy parity", () => {
    let dir: string;
    let hevcAsset: MediaAsset;

    beforeAll(async () => {
      dir = await mkdtemp(join(tmpdir(), "mos-proxy-hw-"));
      const base = join(dir, "base.mp4");
      const rotated = join(dir, "rotated-hevc-hlg.mov");
      await run(ffmpeg, [
        ...ffmpegBase,
        "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=1",
        "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1",
        "-vf", "format=yuv420p10le,setparams=range=limited:color_trc=arib-std-b67:color_primaries=bt2020:colorspace=bt2020nc",
        "-c:v", "libx265", "-pix_fmt", "yuv420p10le", "-preset", "ultrafast",
        "-x265-params", "log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc",
        "-color_primaries", "bt2020", "-color_trc", "arib-std-b67", "-colorspace", "bt2020nc",
        "-c:a", "aac", "-shortest", base,
      ]);
      await run(ffmpeg, [
        ...ffmpegBase, "-display_rotation:v:0", "-90", "-i", base, "-c", "copy", rotated,
      ]);
      hevcAsset = await register(rotated);
    }, 30_000);

    afterAll(async () => {
      if (dir) await rm(dir, { recursive: true, force: true });
    });

    it("probes acceleration caps and produces GPU proxy matching CPU zscale (SSIM >= 0.97)", async () => {
      const caps = await detectVideoAcceleration();
      expect(typeof caps.cudaDecode).toBe("boolean");
      expect(typeof caps.scaleCudaP010).toBe("boolean");

      const gpuOut = await makeProxy(hevcAsset, join(dir, "gpu"));
      const gpuFacts = mediaFacts(await readMedia(gpuOut.proxyPath));
      expect(gpuFacts).toMatchObject({ width: 360, height: 640, rotation: 0, hdr: null, videoCodec: "h264" });

      vi.stubEnv("MOS_DISABLE_GPU_PROXY", "1");
      let cpuOut: Awaited<ReturnType<typeof makeProxy>>;
      try {
        cpuOut = await makeProxy(hevcAsset, join(dir, "cpu"));
      } finally {
        vi.unstubAllEnvs();
      }
      const cpuFacts = mediaFacts(await readMedia(cpuOut.proxyPath));
      expect(cpuFacts).toMatchObject({ width: 360, height: 640, rotation: 0, hdr: null, videoCodec: "h264" });

      let stderr = "";
      await run(ffmpeg, [
        "-hide_banner", "-nostdin", "-i", gpuOut.proxyPath, "-i", cpuOut.proxyPath,
        "-lavfi", "[0:v][1:v]ssim", "-f", "null", "-",
      ], { onErrorLine: (line) => { stderr += line + "\n"; } });
      const match = /All:([0-9.]+)/.exec(stderr);
      expect(match).not.toBeNull();
      expect(Number(match![1])).toBeGreaterThanOrEqual(0.97);
    }, 30_000);
  });
});
