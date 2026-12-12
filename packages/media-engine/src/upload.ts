import { stat } from "node:fs/promises";
import { join } from "node:path";
import {
  UPLOAD_BLOCKERS, checkUploadedVideo, type ImportedVersion, type MediaEngine, type MediaProbe, type QaReport, type UploadedFile,
} from "@mos/schemas";
import { sampleTimes } from "./contact-sheet.ts";
import { hashFile, mediaFacts, readMedia, requireAbsolute } from "./probe.ts";
import { ffmpeg, ffmpegBase, progressReader, run } from "./process.ts";
import { aac, checkOutputs, encodeH264, fileInput, frameArgs, mp4, videoFilters, videoThreads, writeOutput } from "./video.ts";
import { verifyFile, type FileRules } from "./verify.ts";

const PREVIEW = { width: 720, height: 1280 };
const even = (value: number) => Math.max(2, 2 * Math.floor(value / 2));

async function deliverable(
  outputPath: string, kind: "preview" | "final", qa: QaReport, encoder: string | undefined,
): Promise<UploadedFile> {
  const [facts, { size }] = await Promise.all([readMedia(outputPath).then(mediaFacts), stat(outputPath)]);
  return {
    outputPath,
    deliverable: {
      kind, location: "local", mime: "video/mp4", width: facts.width ?? 0, height: facts.height ?? 0,
      durationSec: facts.durationSec, sizeBytes: size, sha256: qa.fileSha256!, encoder, qa,
    },
  };
}

/** A file made or kept here failed its own checks: a fault of this device, not of the uploaded video. */
function assertPassed({ deliverable: { kind, qa } }: UploadedFile) {
  const failed = qa!.checks.filter((check) => !check.passed && check.severity === "blocker");
  if (failed.length) {
    throw Object.assign(new Error(`QA bloqueado en ${kind === "final" ? "el archivo publicado" : "la vista previa"}: ${failed.map((c) => c.name).join(", ")}`), { code: "qa_failed" });
  }
}

const undecodable = (qa: QaReport) => qa.checks.some((check) => check.name === "full_decode" && !check.passed);

export const importVersion: MediaEngine["importVersion"] = async (input, outDir, opts = {}) => {
  requireAbsolute(input);
  requireAbsolute(outDir);
  const { signal, onProgress } = opts;
  const commands: string[][] = [];
  const [sha256, { size: sizeBytes }, data] = await Promise.all([
    hashFile(input), stat(input), readMedia(input, signal).catch(() => {
      signal?.throwIfAborted();
      return undefined;
    }),
  ]);
  const facts: MediaProbe | undefined = data && mediaFacts(data);
  const check = checkUploadedVideo(facts);
  const refused = (list = check.blockers): ImportedVersion => ({ ok: false, sha256, sizeBytes, blockers: list, warnings: check.warnings });
  if (check.blockers.length || !facts) return refused();
  const finalPath = join(outDir, "final.mp4");
  const previewPath = join(outDir, "preview.mp4");
  const posterPath = join(outDir, "poster.jpg");
  const duration = facts.durationSec ?? 0;
  const storyboardTimes = sampleTimes(duration, Math.min(10, Math.max(1, Math.ceil(duration / 2))));
  const storyboardPaths = storyboardTimes.map((_, index) => join(outDir, "storyboard", String(index + 1).padStart(2, "0") + ".jpg"));
  await checkOutputs([finalPath, previewPath, posterPath, ...storyboardPaths], [input]);
  const audio: FileRules["audio"] = facts.hasAudio ? "aac" : "none";
  const audioArgs = facts.hasAudio ? ["-map", "0:a:0", ...aac] : ["-an"];
  const encode = (source: string, output: string, filters: string[], preview: boolean, from: number, to: number) =>
    writeOutput(output, (draft) => encodeH264(() => [
      ...ffmpegBase, "-progress", "pipe:1", ...videoThreads,
      ...fileInput, "-i", source, "-map", "0:V:0", "-vf", filters.join(","),
    ], [...audioArgs, ...mp4, draft], {
      preview, signal, commands,
      onLine: progressReader(duration, (value) => onProgress?.(from + value * (to - from), preview ? "Creando la vista previa" : "Convirtiendo a H.264")),
    }));

  onProgress?.(0, "Comprobando el vídeo");
  // The full decode tells a damaged file apart; converting it first would hide that.
  const kept = await verifyFile(input, { audio: "kept", color: "sdr" }, { signal });
  if (undecodable(kept)) return refused([UPLOAD_BLOCKERS.damaged]);
  let final: UploadedFile;
  if (check.convert) {
    onProgress?.(0.2, "Convirtiendo a H.264");
    const encoder = await encode(input, finalPath, videoFilters(facts.hdr, even(facts.width!), even(facts.height!)), false, 0.2, 0.6);
    final = await deliverable(finalPath, "final", await verifyFile(finalPath, { audio, color: "bt709" }, { signal }), encoder);
  } else {
    final = await deliverable(input, "final", kept, undefined);
  }
  assertPassed(final);

  onProgress?.(0.6, "Creando la vista previa");
  const previewEncoder = await encode(final.outputPath, previewPath, videoFilters(null, PREVIEW.width, PREVIEW.height), true, 0.6, 0.9);
  const preview = await deliverable(previewPath, "preview",
    await verifyFile(previewPath, { audio, color: "bt709" }, { size: PREVIEW, signal }), previewEncoder);
  assertPassed(preview);
  onProgress?.(0.95, "Extrayendo storyboard");
  const fps = facts.fps ?? 30;
  const still = (time: number, path: string) => writeOutput(path, async (draft) => {
    const argv = frameArgs(previewPath, Math.floor(Math.max(0, time) * fps) / fps, draft);
    commands.push(argv);
    await run(ffmpeg, argv, { signal });
  });
  await still(Math.min(1, duration / 3), posterPath);
  for (const [index, time] of storyboardTimes.entries()) await still(time, storyboardPaths[index]!);
  onProgress?.(1, "Vídeo listo");
  return {
    ok: true, sha256, sizeBytes, probe: facts, warnings: check.warnings, converted: check.convert,
    final, preview, posterPath, storyboardPaths, commands,
  };
};
