import { expect, it, vi } from "vitest";
import { run } from "../src/process.ts";
import { encodeH264 } from "../src/video.ts";

vi.mock("../src/hardware.ts", () => ({
  detectHardware: async () => ({ preferred: "h264_nvenc" }),
}));
vi.mock("../src/process.ts", () => ({ ffmpeg: "ffmpeg", run: vi.fn() }));

it("retries a runtime NVENC failure with CPU decoding and libx264", async () => {
  vi.mocked(run).mockRejectedValueOnce(new Error("GPU encoder unavailable")).mockResolvedValueOnce("");
  const commands: string[][] = [];
  const encoder = await encodeH264((accelerate) => [
    ...(accelerate ? ["-hwaccel", "cuda"] : []),
    "-i", "source.mov",
  ], ["preview.mp4"], { preview: true, commands });
  expect(encoder).toBe("libx264");
  expect(commands).toHaveLength(2);
  expect(commands[0]).toEqual(expect.arrayContaining(["h264_nvenc", "cuda"]));
  expect(commands[1]).toContain("libx264");
  expect(commands[1]).not.toContain("cuda");
  expect(vi.mocked(run).mock.calls.map((call) => call[1])).toEqual(commands);
});
