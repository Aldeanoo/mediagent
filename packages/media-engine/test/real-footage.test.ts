import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { EditPlan, EditingPreferences, Transcript, type RenderContext } from "@mos/schemas";
import { expect, it } from "vitest";
import { mediaEngine } from "../src/index.ts";
import { ffmpeg, ffmpegBase, run } from "../src/process.ts";
import { register } from "./fixtures.ts";

it.skipIf(process.env.MOS_REAL_FOOTAGE !== "1")("renders and verifies real 20–32s Italian HLG footage", async () => {
  const sources = process.env.MOS_REAL_FOOTAGE_DIR;
  if (!sources) throw new Error("Set MOS_REAL_FOOTAGE_DIR to the authorized test footage directory.");
  const workspaceDir = resolve(import.meta.dirname, "../../../workspaces/media-engine-bench");
  const outDir = join(workspaceDir, "exports", "real-footage");
  await mkdir(outDir, { recursive: true });
  const input = join(sources, "IMG_1810.MOV");
  const asset = await register(input);
  expect(asset.probe).toMatchObject({ width: 2160, height: 3840, hdr: "hlg" });

  const wav = join(outDir, "speech-20-32.wav");
  await run(ffmpeg, [
    ...ffmpegBase, "-ss", "20", "-t", "12", "-i", input,
    "-vn", "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav,
  ]);
  const changes: string[] = [];
  const started = performance.now();
  const result = await mediaEngine.transcribe({ ...asset, originalPath: wav }, { language: "it" }, (_, label) => {
    if (label && label !== changes.at(-1)) changes.push(label);
  });
  const transcriptionSeconds = (performance.now() - started) / 1000;
  expect(result.words.length).toBeGreaterThan(0);
  expect(result.language).toBe("it");

  const offset = <T extends { start: number; end: number }>(row: T) => ({ ...row, start: row.start + 20, end: row.end + 20 });
  const transcript = Transcript.parse({
    ...result, words: result.words.map(offset), segments: result.segments.map(offset), createdAt: new Date().toISOString(),
  });
  await writeFile(join(outDir, "transcript.json"), JSON.stringify(transcript, null, 2));
  const plan = EditPlan.parse({
    title: "Previsualización de 12 segundos", format: "9:16",
    clips: [{ assetId: asset.id, start: 20, end: 32 }],
    subtitles: { position: "bottom", style: "karaoke", language: "it", activeWordColor: "#E53935" },
    requireNarrationContinuity: true,
  });
  const ctx: RenderContext = {
    workspaceDir, outDir, getAsset: async () => asset, getTranscript: async () => transcript,
    editing: EditingPreferences.parse({}),
  };
  const rendered = await mediaEngine.render(plan, "preview", ctx);
  const verifyStarted = performance.now();
  const report = await mediaEngine.verify(rendered.outputPath, plan, ctx);
  const verifySeconds = (performance.now() - verifyStarted) / 1000;
  await writeFile(join(outDir, "qa.json"), JSON.stringify(report, null, 2));
  await writeFile(join(outDir, "render.json"), JSON.stringify(rendered, null, 2));
  const timings = {
    transcriptionSeconds, verifySeconds, renderSeconds: rendered.deliverable.renderSeconds, words: transcript.words.length,
    encoder: rendered.deliverable.encoder, changes, output: rendered.outputPath,
    loudness: report.checks.find(({ name }) => name === "audio_loudness")?.detail,
  };
  await writeFile(join(outDir, "timings.json"), JSON.stringify(timings, null, 2));
  console.log(JSON.stringify(timings, null, 2));
  expect(rendered.deliverable).toMatchObject({ width: 720, height: 1280, durationSec: 12 });
  expect(await readFile(join(outDir, "preview.ass"), "utf8")).toContain("{\\1c&H3539E5&}");
  expect(report.checks.find(({ name }) => name === "audio_encoded_words")?.passed).toBe(true);
  expect(report.checks.find(({ name }) => name === "audio_loudness")?.passed).toBe(true);
  expect(report.passed, JSON.stringify(report.checks.filter(({ passed }) => !passed))).toBe(true);

  const heic = await register(join(sources, "IMG_1793.HEIC"));
  const motion = await register(join(sources, "IMG_1793.MOV"));
  expect(heic.kind).toBe("photo");
  expect(motion.kind).toBe("live-photo-motion");
  expect(heic.probe.appleContentId).toBeTruthy();
  expect(heic.probe.appleContentId).toBe(motion.probe.appleContentId);
  const jpeg = await mediaEngine.enhancePhoto(heic, join(outDir, "heic-4x5.jpg"), { aspect: "4:5" });
  expect(jpeg.width / jpeg.height).toBe(.8);
}, 180_000);
