import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EditPlan, EditingPreferences, Transcript, type MediaAsset } from "@mos/schemas";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createMediaEngine } from "../src/index.ts";
import { ffmpeg, ffmpegBase, run } from "../src/process.ts";
import { register } from "./fixtures.ts";

let workspaceDir: string;
let source: MediaAsset;

beforeAll(async () => {
  workspaceDir = await mkdtemp(join(tmpdir(), "mos-closing-card-"));
  const path = join(workspaceDir, "source.mp4");
  await run(ffmpeg, [
    ...ffmpegBase, "-f", "lavfi", "-i", "color=c=blue:s=180x320:r=30:d=1",
    "-f", "lavfi", "-i", "sine=frequency=480:sample_rate=48000:duration=1",
    "-c:v", "libx264", "-threads", "2", "-c:a", "aac", "-shortest", path,
  ]);
  source = await register(path);
  const width = 180;
  const height = 320;
  for (const [index, rgba] of [[255, 0, 0, 255], [0, 255, 0, 255]].entries()) {
    const canvas = Buffer.alloc(width * height * 4);
    const footer = canvas.subarray(width * 240 * 4);
    for (let offset = 0; offset < footer.length; offset += 4) footer.set(rgba, offset);
    await sharp(canvas, { raw: { width, height, channels: 4 } }).png().toFile(join(workspaceDir, "brand-" + index + ".png"));
  }
  for (const [extension, codec] of [
    ["mov", ["-c:v", "prores_ks", "-profile:v", "4", "-pix_fmt", "yuva444p10le"]],
    ["webm", ["-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0", "-crf", "20", "-b:v", "0"]],
  ] as const) {
    await run(ffmpeg, [
      ...ffmpegBase, "-framerate", "10", "-i", join(workspaceDir, "brand-%d.png"),
      "-frames:v", "2", ...codec, "-threads", "2", join(workspaceDir, "brand." + extension),
    ]);
  }
  await run(ffmpeg, [
    ...ffmpegBase, "-framerate", "10", "-i", join(workspaceDir, "brand-%d.png"), "-frames:v", "2",
    "-vf", "format=yuva444p10le,setparams=range=limited:color_trc=arib-std-b67:color_primaries=bt2020:colorspace=bt2020nc",
    "-c:v", "prores_ks", "-profile:v", "4", "-threads", "2", "-movflags", "write_colr", join(workspaceDir, "brand-hlg.mov"),
  ]);
}, 20_000);

afterAll(async () => {
  if (workspaceDir) await rm(workspaceDir, { recursive: true, force: true });
});

it.each(["png", "mov", "webm", "hlg.mov"])("composites an alpha %s at the end and clears the captions", async (format) => {
  const outDir = join(workspaceDir, format);
  const name = format === "png" ? "brand-0.png" : format === "hlg.mov" ? "brand-hlg.mov" : "brand." + format;
  const cardPath = join(workspaceDir, name);
  const transcript = Transcript.parse({
    assetId: source.id, language: "it", model: "test fixture", segments: [],
    words: [{ start: .02, end: .33, text: "Pizza!" }], createdAt: new Date().toISOString(),
  });
  const plan = EditPlan.parse({
    title: "Closing card fixture", clips: [{ assetId: source.id, start: 0, end: .267 }],
    subtitles: { position: "middle", style: "static", language: "it" },
    closingCard: { enabled: true, durationSec: .7 },
  });
  const engine = createMediaEngine();
  if (format === "hlg.mov") expect((await engine.probe(cardPath)).probe.hdr).toBe("hlg");
  const result = await engine.render(plan, "preview", {
    workspaceDir, outDir, closingCardPath: cardPath, getAsset: async () => source,
    getTranscript: async () => transcript, editing: EditingPreferences.parse({}),
  });
  expect(result.storyboardPaths).toEqual([join(outDir, "storyboard", "01.jpg")]);
  expect(result.deliverable.durationSec).toBeCloseTo(29 / 30, 4);

  const inspectFrame = async (label: string, time: string) => {
    const picture = join(outDir, label + ".png");
    await run(ffmpeg, [
      ...ffmpegBase, "-ss", time, "-i", result.outputPath,
      "-frames:v", "1", "-threads", "1", "-update", "1", picture,
    ]);
    const { data, info } = await sharp(picture).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const rgb = (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3));
    const subtitleBand = data.subarray(580 * info.width * 3, 700 * info.width * 3);
    return { top: rgb(40, 40), bottom: rgb(360, 1140), whiteText: subtitleBand.some(
      (value, index) => index % 3 === 0 && value > 190 && subtitleBand[index + 1]! > 190 && subtitleBand[index + 2]! > 190,
    ) };
  };
  const [before, firstCardFrame, nearEnd] = await Promise.all([
    inspectFrame("before", "0.200000"), inspectFrame("first-card-frame", "0.266666"), inspectFrame("near-end", "0.850000"),
  ]);
  const expectColor = (pixel: number[], channel: number) => {
    expect(pixel[channel]).toBeGreaterThan(180);
    for (const [index, value] of pixel.entries()) if (index !== channel) expect(value).toBeLessThan(80);
  };
  expect(before.whiteText).toBe(true);
  expectColor(before.bottom, 2);
  expectColor(firstCardFrame.top, 2);
  if (format === "hlg.mov") expect(firstCardFrame.bottom[0]).toBeGreaterThan(firstCardFrame.bottom[2]!);
  else expectColor(firstCardFrame.bottom, 0);
  expect(firstCardFrame.whiteText).toBe(false);
  expectColor(nearEnd.top, 2);
  if (format === "hlg.mov") expect(nearEnd.bottom[1]).toBeGreaterThan(nearEnd.bottom[2]!);
  else expectColor(nearEnd.bottom, format === "png" ? 0 : 1);
  expect(nearEnd.whiteText).toBe(false);
}, 30_000);
