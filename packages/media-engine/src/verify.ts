import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { EditPlan, QaReport, Transcript, type MediaEngine, type RenderContext } from "@mos/schemas";
import { audioStream, hashFile, mediaFacts, readMedia, videoStream } from "./probe.ts";
import { ffmpeg, run } from "./process.ts";
import { runPython } from "./python-worker.ts";
import { clipFrames, contentFrames, durationSec, outputSize } from "./timeline.ts";
import { inspectPlan } from "./validate.ts";
import { draftPath, fileInput, original } from "./video.ts";

async function narrationChecks(outputPath: string, plan: EditPlan, ctx: RenderContext): Promise<QaReport> {
  const inspected = await inspectPlan(plan, ctx);
  if (!inspected.ok) throw new Error(inspected.errors.join("\n"));
  const clips = [];
  let startFrame = 0;
  const transcripts = new Map<string, Transcript | null>();
  for (const clip of plan.clips) {
    const asset = inspected.assets.get(clip.assetId)!;
    const frames = clipFrames(clip, plan.fps);
    if (asset.probe.hasAudio && !transcripts.has(clip.assetId)) {
      const transcript = await ctx.getTranscript(clip.assetId);
      transcripts.set(clip.assetId, transcript ? Transcript.parse(transcript) : null);
    }
    clips.push({
      inputPath: original(asset), sourceStart: clip.start, sourceEnd: clip.end, speed: clip.speed,
      timelineStart: startFrame / plan.fps, timelineEnd: (startFrame + frames) / plan.fps,
      keepAudio: clip.keepAudio, hasAudio: asset.probe.hasAudio,
      words: transcripts.get(clip.assetId)?.words ?? null,
    });
    startFrame += frames;
  }
  await mkdir(ctx.outDir, { recursive: true });
  const manifest = draftPath(ctx.outDir + "/narration.json");
  const ass = join(ctx.outDir, basename(outputPath, ".mp4") + ".ass");
  const subtitlePath = plan.subtitles.enabled ? ass : undefined;
  if (subtitlePath) {
    const text = await readFile(subtitlePath, "utf8").catch(() => "");
    if (!/^Dialogue: [^,]*,[^,]*,[^,]*,Subtitles,/m.test(text)) {
      throw new Error("Faltan los diálogos de subtítulos de la narración.");
    }
  }
  try {
    await writeFile(manifest, JSON.stringify({
      outputPath, durationSec: durationSec(plan), contentDurationSec: contentFrames(plan) / plan.fps, clips, subtitlePath,
    }), { flag: "wx" });
    return QaReport.parse(JSON.parse(await runPython(["guard", "--manifest", manifest], { signal: ctx.signal })));
  } finally {
    await rm(manifest, { force: true });
  }
}

export const verify: MediaEngine["verify"] = async (outputPath, inputPlan, ctx) => {
  const plan = EditPlan.parse(inputPlan);
  ctx.signal?.throwIfAborted();
  const checks: QaReport["checks"] = [];
  let fileSha256: string | undefined;
  const add = (name: string, passed: boolean, detail?: string, severity: QaReport["checks"][number]["severity"] = "blocker") => {
    checks.push({ name, passed, severity, detail });
  };
  try {
    const [data, sha256] = await Promise.all([readMedia(outputPath, ctx.signal), hashFile(outputPath)]);
    fileSha256 = sha256;
    const facts = mediaFacts(data);
    const video = videoStream(data);
    const audio = audioStream(data);
    const expected = durationSec(plan);
    const actual = Number(data.format?.duration);
    const tolerance = Math.max(0.055, 1.5 / plan.fps);
    add("duration", Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance &&
      Math.abs((facts.durationSec ?? Infinity) - expected) <= tolerance,
    actual.toFixed(3) + " s en el contenedor, " + (facts.durationSec ?? "sin datos") + " s de vídeo; esperados " + expected.toFixed(3) + " s.");
    const sizes = [outputSize(plan, "preview", ctx, new Map())];
    const filename = basename(outputPath).toLowerCase();
    if (filename !== "preview.mp4") {
      const inspected = await inspectPlan(plan, ctx);
      if (inspected.ok) {
        const finalSize = outputSize(plan, "final", ctx, inspected.assets);
        if (filename === "final.mp4") sizes.length = 0;
        sizes.push(finalSize);
      } else {
        add("source_plan", false, inspected.errors.join("\n"));
      }
    }
    add("resolution", sizes.some(({ width, height }) => width === facts.width && height === facts.height) && facts.rotation === 0,
      facts.width + "×" + facts.height + "; esperado " + sizes.map(({ width, height }) => width + "×" + height).join(" o ") + ".");
    add("fps", facts.fps !== undefined && Math.abs(facts.fps - plan.fps) <= 0.12,
      (facts.fps ?? "sin datos") + " fps; esperados " + plan.fps + ".");
    add("video_codec", video?.codec_name === "h264", video?.codec_name);
    add("audio_stream", audio?.codec_name === "aac", audio?.codec_name ?? "Sin pista de audio.");
    add("audio_duration", Boolean(audio) && Math.abs(Number(audio?.duration ?? data.format?.duration) - expected) <= tolerance,
      audio?.duration ? audio.duration + " s de audio." : undefined);
    add("sdr_bt709", video?.color_transfer === "bt709" && video.color_primaries === "bt709" &&
      video.color_space === "bt709" && video.color_range === "tv",
    [video?.color_space, video?.color_primaries, video?.color_transfer, video?.color_range].filter(Boolean).join(" / "));
  } catch (error) {
    ctx.signal?.throwIfAborted();
    add("probe", false, error instanceof Error ? error.message : String(error));
  }

  if (fileSha256) {
    try {
      await run(ffmpeg, ["-hide_banner", "-nostdin", "-v", "error", "-xerror", "-err_detect", "explode",
        ...fileInput, "-i", outputPath, "-map", "0:V:0", "-map", "0:a:0", "-f", "null", "-"], { signal: ctx.signal });
      add("full_decode", true);
    } catch (error) {
      ctx.signal?.throwIfAborted();
      add("full_decode", false, error instanceof Error ? error.message : String(error));
    }
  }

  if (plan.requireNarrationContinuity) {
    try {
      const guard = await narrationChecks(outputPath, plan, ctx);
      checks.push(...guard.checks);
      if (guard.fileSha256 !== fileSha256) add("guard_file_sha256", false, "El archivo cambió durante los controles.");
      if (!guard.passed && guard.checks.every((check) => check.passed || check.severity !== "blocker")) {
        add("narration_guard", false, "El control de narración indicó un fallo.");
      }
    } catch (error) {
      ctx.signal?.throwIfAborted();
      add("narration_guard", false, error instanceof Error ? error.message : String(error));
    }
  }

  return QaReport.parse({
    passed: checks.every((check) => check.passed || check.severity !== "blocker"),
    checks, fileSha256, at: new Date().toISOString(),
  });
};
