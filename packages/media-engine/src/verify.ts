import { measureStyleVideo } from "./style-reference.ts";
import { styleChecks } from "./style-qa.ts";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { EditPlan, QaReport, Transcript, type MediaEngine, type RenderContext } from "@mos/schemas";
import { audioStream, hashFile, mediaFacts, readMedia, videoStream } from "./probe.ts";
import { ffmpeg, run } from "./process.ts";
import { runPython } from "./python-worker.ts";
import { receiptMatches, renderReceipt } from "./render-receipt.ts";
import { buildAss, verifyAssSafeZone } from "./subtitles.ts";
import { clipFrames, contentFrames, durationSec, outputSize } from "./timeline.ts";
import { inspectPlan } from "./validate.ts";
import { draftPath, fileInput, original } from "./video.ts";

function validSubtitleIntervals(ass: string, boundary: number) {
  const timestamp = (value: string) => {
    const match = /^(\d+):([0-5]\d):([0-5]\d)\.(\d{2})$/.exec(value);
    if (!match) return NaN;
    return Number(match[1]) * 360000 + Number(match[2]) * 6000 + Number(match[3]) * 100 + Number(match[4]);
  };
  let previousEnd = 0;
  for (const line of ass.split(/\r?\n/)) {
    if (!line.startsWith("Dialogue:")) continue;
    const fields = line.split(",");
    if (fields[3] !== "Subtitles") continue;
    const start = timestamp(fields[1]!);
    const end = timestamp(fields[2]!);
    if (!(start >= previousEnd && start < end && end <= boundary * 100 + .51) || !fields.slice(9).join(",").trim()) return false;
    previousEnd = end;
  }
  return true;
}

async function narrationChecks(
  outputPath: string, plan: EditPlan, ctx: RenderContext,
  inspected: Extract<Awaited<ReturnType<typeof inspectPlan>>, { ok: true }>,
): Promise<QaReport> {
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
  try {
    await writeFile(manifest, JSON.stringify({
      outputPath, durationSec: durationSec(plan), contentDurationSec: contentFrames(plan) / plan.fps, clips,
    }), { flag: "wx" });
    return QaReport.parse(JSON.parse(await runPython(["guard", "--manifest", manifest], { signal: ctx.signal })));
  } finally {
    await rm(manifest, { force: true });
  }
}

export const verify: MediaEngine["verify"] = async (outputPath, inputPlan, ctx, expectedKind) => {
  const plan = EditPlan.parse(inputPlan);
  ctx.signal?.throwIfAborted();
  const checks: QaReport["checks"] = [];
  let fileSha256: string | undefined;
  const add = (name: string, passed: boolean, detail?: string, severity: QaReport["checks"][number]["severity"] = "blocker") => {
    checks.push({ name, passed, severity, detail });
  };
  const name = basename(outputPath).toLowerCase();
  const kind = expectedKind ?? (name === "preview.mp4" ? "preview" : "final");
  if (!expectedKind && name !== "preview.mp4" && name !== "final.mp4") {
    add("render_kind", false, "Indica el tipo de entrega cuando el MP4 tenga otro nombre.");
  }
  const inspected = await inspectPlan(plan, ctx);
  if (!inspected.ok) add("source_plan", false, inspected.errors.join("\n"));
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
    const { width, height } = outputSize(plan, kind, ctx, inspected.ok ? inspected.assets : new Map());
    add("resolution", width === facts.width && height === facts.height && facts.rotation === 0,
      facts.width + "×" + facts.height + "; esperado " + width + "×" + height + ".");
    add("fps", facts.fps !== undefined && Math.abs(facts.fps - plan.fps) <= 0.12,
      (facts.fps ?? "sin datos") + " fps; esperados " + plan.fps + ".");
    add("video_codec", video?.codec_name === "h264", video?.codec_name);
    add("audio_stream", audio?.codec_name === "aac", audio?.codec_name ?? "Sin pista de audio.");
    add("container_tracks", Boolean(data.format?.format_name?.split(",").includes("mp4")) &&
      data.streams?.length === 2 && (!!video && !!audio), "Se requieren un vídeo y un audio en el contenedor MP4.");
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

  if (fileSha256 && inspected.ok) {
    try {
      const { assets, music, closing } = inspected;
      const renderSize = outputSize(plan, kind, ctx, assets);
      const expected = await buildAss(plan, ctx, assets, renderSize);
      const actual = await readFile(join(ctx.outDir, kind + ".ass"), "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (plan.subtitles.enabled || plan.overlays.length || actual !== undefined) {
        add("subtitle_content", expected === actual, "El ASS debe coincidir con el texto, estilo e intervalos derivados del plan y las transcripciones.");
      }
      if (plan.subtitles.enabled || plan.overlays.length) {
        const safeCheck = actual ? verifyAssSafeZone(actual, plan, ctx, renderSize) : { passed: false, detail: "Falta el archivo ASS." };
        add("subtitle_safe_zone", safeCheck.passed, safeCheck.detail);
      }
      if (plan.subtitles.enabled) {
        if (plan.requireNarrationContinuity) {
          add("subtitle_dialogue", /^Dialogue: [^,]*,[^,]*,[^,]*,Subtitles,/m.test(actual ?? ""),
            "La narración requiere diálogos de subtítulos.");
        }
        add("subtitle_timeline", expected === actual && validSubtitleIntervals(actual ?? "", contentFrames(plan) / plan.fps),
          "Los subtítulos deben tener duración positiva, evitar solapamientos y quedar dentro del montaje antes de la tarjeta.");
      }
      const receipt = await renderReceipt({ plan, kind, ctx, assets, ass: expected, music, closing: closing?.path, fileSha256 });
      add("render_provenance", await receiptMatches(outputPath, receipt),
        "Se contrastaron los insumos esperados y el SHA-256 del MP4 con los registrados por el render.");
    } catch (error) {
      ctx.signal?.throwIfAborted();
      add("render_provenance", false, error instanceof Error ? error.message : String(error));
    }
  }

  if (plan.requireNarrationContinuity && inspected.ok) {
    try {
      const guard = await narrationChecks(outputPath, plan, ctx, inspected);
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

  if (fileSha256 && plan.style?.profile) {
    try {
      checks.push(...styleChecks(plan, await measureStyleVideo(outputPath, ctx.outDir, ctx.signal)));
    } catch {
      ctx.signal?.throwIfAborted();
      add("style_measurement", false, "No se pudieron medir las métricas de estilo del MP4.", "warning");
    }
  }
  return QaReport.parse({
    passed: checks.every((check) => check.passed || check.severity !== "blocker"),
    checks, fileSha256, at: new Date().toISOString(),
  });
};
