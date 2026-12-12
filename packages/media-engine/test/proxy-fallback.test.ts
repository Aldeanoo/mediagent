import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MediaAsset, newId } from "@mos/schemas";
import { expect, it, vi } from "vitest";
import { run } from "../src/process.ts";
import { makeProxy } from "../src/proxy.ts";

vi.mock("../src/hardware.ts", () => ({
  detectHardware: async () => ({ preferred: "h264_nvenc" }),
  detectVideoAcceleration: async () => ({
    ffmpegVersion: "ffmpeg 9.0",
    cudaDecode: true,
    scaleCuda: true,
    scaleCudaP010: true,
    libplacebo: true,
    tonemapCuda: false,
    tonemapOpencl: true,
    checkedAt: new Date().toISOString(),
  }),
}));

vi.mock("../src/process.ts", () => ({
  ffmpeg: "ffmpeg",
  ffmpegBase: ["-hide_banner", "-nostdin", "-loglevel", "error", "-y"],
  progressReader: () => () => {},
  run: vi.fn(),
}));

it("falls back automatically from GPU scale_cuda HDR proxy to CPU zscale path on runtime failure", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mos-proxy-fallback-"));
  try {
    const src = join(dir, "input.mov");
    await writeFile(src, "dummy");
    const asset = MediaAsset.parse({
      id: newId("asset"),
      businessId: newId("business"),
      sha256: "0".repeat(64),
      sizeBytes: 5,
      kind: "video",
      fileName: "input.mov",
      originalPath: src,
      importedAt: new Date(0).toISOString(),
      probe: { width: 2160, height: 3840, rotation: -90, durationSec: 4, videoCodec: "hevc", hdr: "hlg" },
    });

    const mockedRun = vi.mocked(run);
    mockedRun
      .mockRejectedValueOnce(new Error("CUDA scale_cuda unsupported pixel format"))
      .mockImplementationOnce(async (_bin, args) => {
        await writeFile(args.at(-1)!, "proxy-bytes");
        return "";
      })
      .mockImplementationOnce(async (_bin, args) => {
        await writeFile(args.at(-1)!, "poster-bytes");
        return "";
      });

    const result = await makeProxy(asset, join(dir, "out"));
    expect(result.proxyPath).toMatch(/\.mp4$/);
    expect(result.posterPath).toMatch(/\.jpg$/);
    expect(mockedRun).toHaveBeenCalledTimes(3);
    // 1st call: GPU scale_cuda attempt
    expect(mockedRun.mock.calls[0]![1]).toContain("-hwaccel_output_format");
    expect(mockedRun.mock.calls[0]![1].join(" ")).toContain("scale_cuda");
    // 2nd call: CPU zscale fallback
    expect(mockedRun.mock.calls[1]![1]).not.toContain("-hwaccel_output_format");
    expect(mockedRun.mock.calls[1]![1].join(" ")).toContain("scale=w=");
    expect(mockedRun.mock.calls[1]![1].join(" ")).toContain("zscale=tin=arib-std-b67");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
