import { measureStyleVideo } from "./style-reference.ts";
import { styleChecks } from "./style-qa.ts";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { EditPlan, QaReport, Transcript, type MediaEngine, type RenderContext } from "@mos/schemas";
import { audioStream, hashFile, mediaFacts, readMedia, videoStream } from "./probe.ts";
import { MediaTimeout, ffmpeg, mediaTimeouts, run } from "./process.ts";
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

type Check = QaReport["checks"][number];
type AddCheck = (name: string, passed: boolean, detail?: string, severity?: Check["severity"]) => void;
type ProbeData = Awaited<ReturnType<typeof readMedia>>;

/**
 * Technical rules of a delivered MP4 that need no plan.
 * audio: "aac" one AAC track, "none" no audio track, "kept" whatever an uploaded file has (non-AAC is a warning).
 * color: "bt709" tagged BT.709 limited range (files encoded here), "sdr" anything but HDR (files kept as uploaded).
 */
export interface FileRules {
  audio: "aac" | "none" | "kept";
  color: "bt709" | "sdr";
}

/** Codec, audio, container and color checks shared by plan renders and uploaded versions. */
function streamChecks(data: ProbeData, rules: FileRules, add: AddCheck) {
  const video = videoStream(data);
  const audio = audioStream(data);
  add("video_codec", video?.codec_name === "h264", video?.codec_name);
  if (rules.audio === "aac") add("audio_stream", audio?.codec_name === "aac", audio?.codec_name ?? "Sin pista de audio.");
  if (rules.audio === "none") add("audio_stream", !audio, audio ? "Pista de audio inesperada: " + audio.codec_name + "." : undefined);
  if (rules.audio === "kept" && audio) add("audio_stream", audio.codec_name === "aac", audio.codec_name, "warning");
  const mp4 = Boolean(data.format?.format_name?.split(",").includes("mp4"));
  if (rules.audio === "kept") {
    add("container_tracks", mp4 && Boolean(video), "Se requiere una pista de vídeo en un contenedor MP4.");
  } else {
    const tracks = rules.audio === "aac" ? 2 : 1;
    add("container_tracks", mp4 && data.streams?.length === tracks && Boolean(video) && (rules.audio !== "aac" || Boolean(audio)),
      rules.audio === "aac" ? "Se requieren un vídeo y un audio en el contenedor MP4." : "Se requiere solo un vídeo en el contenedor MP4.");
  }
  const color = [video?.color_space, video?.color_primaries, video?.color_transfer, video?.color_range].filter(Boolean).join(" / ");
  if (rules.color === "bt709") {
    add("sdr_bt709", video?.color_transfer === "bt709" && video.color_primaries === "bt709" &&
      video.color_space === "bt709" && video.color_range === "tv", color);
  } else {
    add("sdr", !["smpte2084", "arib-std-b67"].includes(video?.color_transfer ?? ""), color || undefined);
  }
}

/** A check that could not run (aborted, timed out) says nothing about the file: it fails the caller instead. */
function rethrowUnjudged(error: unknown, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (error instanceof MediaTimeout) throw error;
}

/**
 * Decodes every frame of the video (and the audio when it is expected) and fails on any error. Bounded by
 * `MOS_DECODE_TIMEOUT_MS`: running past it throws `MediaTimeout` instead of calling the file damaged.
 */
async function decodeCheck(path: string, rules: FileRules, add: AddCheck, signal?: AbortSignal) {
  const timeout = mediaTimeouts.decode();
  try {
    await run(ffmpeg, ["-hide_banner", "-nostdin", "-v", "error", "-xerror", "-err_detect", "explode",
      ...fileInput, "-i", path, "-map", "0:V:0", ...(rules.audio === "none" ? [] : ["-map", rules.audio === "aac" ? "0:a:0" : "0:a:0?"]),
      "-f", "null", "-"], { signal, timeoutMs: timeout.ms, timeoutSetting: timeout.setting });
    add("full_decode", true);
  } catch (error) {
    rethrowUnjudged(error, signal);
    add("full_decode", false, error instanceof Error ? error.message : String(error));
  }
}

const report = (checks: Check[], fileSha256: string | undefined) => QaReport.parse({
  passed: checks.every((check) => check.passed || check.severity !== "blocker"),
  checks, fileSha256, at: new Date().toISOString(),
});

const collector = (checks: Check[]): AddCheck => (name, passed, detail, severity = "blocker") => {
  checks.push({ name, passed, severity, detail });
};

/**
 * Technical verification of a file that has no edit plan, e.g. an uploaded version and the copies made of it.
 * `size` is the exact size expected for a file encoded here.
 */
export async function verifyFile(
  path: string, rules: FileRules, options: { size?: { width: number; height: number }; signal?: AbortSignal } = {},
): Promise<QaReport> {
  options.signal?.throwIfAborted();
  const checks: Check[] = [];
  const add = collector(checks);
  let fileSha256: string | undefined;
  try {
    const [data, sha256] = await Promise.all([readMedia(path, options.signal), hashFile(path)]);
    fileSha256 = sha256;
    if (options.size) {
      const facts = mediaFacts(data);
      add("resolution", facts.width === options.size.width && facts.height === options.size.height && facts.rotation === 0,
        facts.width + "×" + facts.height + "; esperado " + options.size.width + "×" + options.size.height + ".");
    }
    streamChecks(data, rules, add);
  } catch (error) {
    rethrowUnjudged(error, options.signal);
    add("probe", false, error instanceof Error ? error.message : String(error));
  }
  if (fileSha256) await decodeCheck(path, rules, add, options.signal);
  return report(checks, fileSha256);
}

const renderRules: FileRules = { audio: "aac", color: "bt709" };

export const verify: MediaEngine["verify"] = async (outputPath, inputPlan, ctx, expectedKind) => {
  const plan = EditPlan.parse(inputPlan);
  ctx.signal?.throwIfAborted();
  const checks: Check[] = [];
  let fileSha256: string | undefined;
  const add = collector(checks);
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
    streamChecks(data, renderRules, add);
    add("audio_duration", Boolean(audio) && Math.abs(Number(audio?.duration ?? data.format?.duration) - expected) <= tolerance,
      audio?.duration ? audio.duration + " s de audio." : undefined);
  } catch (error) {
    rethrowUnjudged(error, ctx.signal);
    add("probe", false, error instanceof Error ? error.message : String(error));
  }

  if (fileSha256) await decodeCheck(outputPath, renderRules, add, ctx.signal);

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
  return report(checks, fileSha256);
};
