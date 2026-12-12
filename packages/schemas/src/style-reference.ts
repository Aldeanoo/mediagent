import { z } from "zod";
import { BusinessId, BusinessStyleId, DeviceId, IsoDate, Sha256, StyleReferenceId } from "./ids.ts";

const seconds = z.number().nonnegative();
const positiveSeconds = z.number().positive();
const position = z.enum(["top", "middle", "bottom"]);
const subtitleStyle = z.enum(["karaoke", "static", "none"]);
const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i);
const transition = z.enum(["cut", "dissolve", "fade", "whip", "unknown"]);
const motion = z.enum(["static", "handheld", "pan_tilt", "zoom_ish", "fast_action"]);
const proportion = z.number().min(0).max(1);
const gradeOffset = z.number().min(-.25).max(.25);
export const StyleGrade = z.object({
  brightness: gradeOffset.optional(),
  contrast: gradeOffset.optional(),
  saturation: gradeOffset.optional(),
  warmth: gradeOffset.optional(),
});
const prose = z.string().trim().min(1).max(1000);
const instructions = z.array(prose).max(40).default([]);
const timestamps = z.array(seconds).max(1200).default([]);
const range = z.tuple([positiveSeconds, positiveSeconds]).refine(([min, max]) => min <= max);
const name = z.string().trim().min(1).max(120);
const colorTargets = {
  brightness: z.number().min(0).max(1).optional(),
  contrast: z.number().min(0).max(1).optional(),
  saturation: z.number().min(0).max(1).optional(),
  warmth: z.number().min(-1).max(1).optional(),
};

export const ReferenceShot = z.object({
  startSec: seconds,
  endSec: positiveSeconds,
  durationSec: positiveSeconds,
  transition,
  motion: motion.optional(),
  signals: z.object(colorTargets).default({}),
}).refine(({ startSec, endSec }) => startSec < endSec);

export const ReferenceMetrics = z.object({
  schemaVersion: z.literal(1),
  probe: z.object({
    durationSec: positiveSeconds.optional(), fps: positiveSeconds.optional(),
    width: z.number().int().positive().optional(), height: z.number().int().positive().optional(),
    aspect: positiveSeconds.optional(), rotation: z.number().optional(), hdr: z.boolean().optional(),
  }).default({}),
  shots: z.array(ReferenceShot).max(300).default([]),
  shotStats: z.object({
    count: z.number().int().nonnegative(), cutsPerMin: z.number().nonnegative(),
    meanShotSec: seconds, medianShotSec: seconds, p10ShotSec: seconds, p90ShotSec: seconds,
  }).optional(),
  color: z.object({
    ...colorTargets, palette: z.array(hexColor).max(5).default([]), description: z.string().max(80).optional(),
  }).optional(),
  motion: z.object({
    energy: z.array(z.object({ atSec: seconds, value: z.number().nonnegative() })).max(1800).default([]),
  }).optional(),
  hook: z.object({ firstCutSec: seconds.optional(), firstSpeechSec: seconds.optional(), peakSec: seconds.optional() }).optional(),
  audio: z.object({
    transcript: z.string().max(24_000).optional(), language: z.string().max(40).optional(),
    wordsPerMinute: z.number().nonnegative().optional(), loudnessLufs: z.number().optional(),
    bpm: z.number().positive().optional(), beatTimesSec: timestamps, cutOnBeatRatio: z.number().min(0).max(1).optional(),
  }).optional(),
  textRegions: z.array(z.object({ atSec: seconds, band: position, confidence: z.number().min(0).max(1) })).max(600).default([]),
});
export type ReferenceMetrics = z.infer<typeof ReferenceMetrics>;

export const ReferenceUploadMime = z.enum(["video/mp4", "video/quicktime", "video/webm", "video/x-m4v"]);
export type ReferenceUploadMime = z.infer<typeof ReferenceUploadMime>;
export const ReferenceFileName = z.string().trim().min(1).max(255).regex(/^[^/\\\u0000-\u001f\u007f]+$/u);
export const ReferenceBrief = z.string().trim().min(1).max(2000);
export const ReferenceKeyframe = z.object({
  path: z.string().min(1).max(300), atSec: seconds, shotIndex: z.number().int().nonnegative(), reason: z.enum(["shot", "hook", "text"]),
});

export const StyleVisualAnalysis = z.object({
  framing: prose,
  cameraMovement: prose,
  subtitleStyle: z.object({
    style: subtitleStyle, fontLook: prose.optional(), case: prose.optional(), weight: prose.optional(),
    color: prose.optional(), highlight: prose.optional(), position: position.optional(), size: prose.optional(),
  }),
  onScreenText: z.array(z.object({
    text: prose, atSec: seconds, role: z.enum(["title", "caption", "cta", "label"]), position,
  })).max(40).default([]),
  transitions: instructions,
  effects: instructions,
  structure: z.object({
    hook: prose, development: prose, closing: prose,
    beats: z.array(z.object({ atSec: seconds, description: prose })).max(40).default([]),
  }),
  colorGrade: prose,
  music: prose,
  doList: instructions,
  dontList: instructions,
  summary: prose,
});
export type StyleVisualAnalysis = z.infer<typeof StyleVisualAnalysis>;

export const StyleProfile = z.object({
  name,
  cutRhythm: z.object({ targetShotSec: range, cutsPerMin: z.number().nonnegative().optional() }),
  hook: z.object({ seconds: positiveSeconds, technique: prose }),
  structure: z.array(z.object({ name, startSec: seconds.optional(), endSec: positiveSeconds.optional(), guidance: prose })).max(43).default([]),
  color: z.object({
    preset: z.enum(["natural", "warm-natural", "none"]), ...colorTargets, grade: StyleGrade.optional(), notes: prose.optional(),
  }),
  subtitles: z.object({
    style: subtitleStyle, position, case: prose.optional(), highlightColor: hexColor.optional(),
    fontHint: z.string().max(100).optional(), textColor: hexColor.optional(), bold: z.boolean().optional(), sizePx: z.number().int().min(12).max(200).optional(),
  }),
  framing: prose.optional(),
  cameraMovement: prose.optional(),
  motionMix: z.partialRecord(motion, proportion).optional(),
  transitionMix: z.partialRecord(transition, proportion).optional(),
  music: z.object({ mood: prose.optional(), bpmRange: range.optional(), cutOnBeat: z.boolean().default(false) }).default({ cutOnBeat: false }),
  transitions: instructions,
  effects: instructions,
  onScreenText: instructions,
  textCues: z.array(z.object({
    atSec: seconds, role: z.enum(["title", "caption", "cta", "label"]), position,
  })).max(40).optional(),
  notes: z.array(prose).max(80).default([]),
});
export type StyleProfile = z.infer<typeof StyleProfile>;

export const StyleReference = z.object({
  id: StyleReferenceId, businessId: BusinessId,
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("upload"), fileName: ReferenceFileName, sha256: Sha256, sizeBytes: z.number().int().positive() }),
    z.object({ kind: z.literal("link"), url: z.url().max(2048), platform: z.string().max(30), downloadedAt: IsoDate.optional() }),
  ]),
  userBrief: ReferenceBrief,
  status: z.enum(["pending", "downloading", "analysing", "awaiting_visual", "ready", "failed"]),
  error: z.string().max(2000).optional(),
  metrics: ReferenceMetrics.optional(),
  keyframes: z.array(ReferenceKeyframe).max(330).default([]),
  contactSheetPath: z.string().max(300).optional(),
  visual: StyleVisualAnalysis.optional(),
  profile: StyleProfile.optional(),
  createdAt: IsoDate, updatedAt: IsoDate, version: z.number().int().positive().default(1),
});
export type StyleReference = z.infer<typeof StyleReference>;

export const BusinessStyle = z.object({
  id: BusinessStyleId, businessId: BusinessId, name, profile: StyleProfile,
  referenceIds: z.array(StyleReferenceId).max(100).default([]),
  createdAt: IsoDate, updatedAt: IsoDate, version: z.number().int().positive().default(1),
});
export type BusinessStyle = z.infer<typeof BusinessStyle>;

export const StyleSelection = z.object({
  styleId: BusinessStyleId.optional(),
  styleReferenceId: StyleReferenceId.optional(),
}).refine((value) => !(value.styleId && value.styleReferenceId), { message: "Elige un estilo o una referencia." });

export const ReferenceAnalysisResult = z.object({
  metrics: ReferenceMetrics,
  keyframes: z.array(ReferenceKeyframe).min(1).max(330),
  contactSheetPath: z.string().min(1).max(300),
  downloadedAt: IsoDate.optional(),
});
export type ReferenceAnalysisResult = z.infer<typeof ReferenceAnalysisResult>;

export const AnalyzeReferenceInput = z.object({
  referenceId: StyleReferenceId,
  source: StyleReference.shape.source,
  userBrief: ReferenceBrief,
  transcriptModel: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/i).optional(),
  deviceId: DeviceId.optional(),
});
export type AnalyzeReferenceInput = z.infer<typeof AnalyzeReferenceInput>;

export const RenderStyle = z.object({
  ...StyleSelection.shape,
  applied: z.array(z.string().max(100)).max(24),
  profile: StyleProfile.optional(),
  userBrief: ReferenceBrief.optional(),
  referenceDurationSec: positiveSeconds.optional(),
  referenceBeatTimesSec: timestamps.optional(),
});
export type RenderStyle = z.infer<typeof RenderStyle>;

const platforms = [
  ["youtube", /^(?:(?:www\.|m\.)?youtube\.com|youtu\.be)$/],
  ["instagram", /^(?:www\.)?instagram\.com$/],
  ["tiktok", /^(?:www\.|m\.|vm\.|vt\.)?tiktok\.com$/],
  ["vimeo", /^(?:www\.)?vimeo\.com$/],
  ["facebook", /^(?:www\.|m\.)?facebook\.com$/],
] as const;

/** Restrict downloads to public video routes on supported providers. */
export function publicReferenceLink(input: string): { url: string; platform: string } | undefined {
  let link: URL;
  try { link = new URL(input); } catch { return; }
  if (input.length > 2048 || link.protocol !== "https:" || link.username || link.password || link.port) return;
  const platform = platforms.find(([, hostname]) => hostname.test(link.hostname))?.[0];
  const path = link.pathname;
  const video = link.searchParams.get("v");
  const valid = platform === "youtube" ? (link.hostname === "youtu.be" ? /^\/[\w-]{11}\/?$/.test(path)
    : (path === "/watch" && /^[\w-]{11}$/.test(video ?? "")) || /^\/(?:shorts|live)\/[\w-]{11}\/?$/.test(path))
    : platform === "instagram" ? /^\/(?:p|reels?|tv)\/[\w-]+\/?$/.test(path)
    : platform === "tiktok" ? (/^v[mt]\./.test(link.hostname) ? /^\/[\w-]+\/?$/.test(path)
      : /^\/(?:t\/[\w-]+|@[\w.-]+\/video\/\d+)\/?$/.test(path))
    : platform === "vimeo" ? /^\/\d+\/?$/.test(path)
    : platform === "facebook" && (/^\/(?:reel\/\d+|[\w.]+\/videos\/\d+)\/?$/.test(path)
      || (path === "/watch/" && /^\d+$/.test(video ?? "")));
  if (!platform || !valid) return;
  link.hash = "";
  link.search = (path === "/watch" || path === "/watch/") && video ? "?v=" + video : "";
  return { url: link.href, platform };
}
