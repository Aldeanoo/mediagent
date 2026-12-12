import { z } from "zod";
import { AssetId, RuleId } from "./ids.ts";
import { RenderStyle, StyleGrade } from "./style-reference.ts";

/**
 * The ONLY thing an agent sends to the media engine to make a video.
 * The engine validates it against the real files and builds controlled FFmpeg
 * commands; an agent never runs arbitrary FFmpeg.
 */
export const Crop = z.union([
  z.literal("auto"),
  z.literal("center"),
  /** normalized 0..1 rectangle on the (tone-mapped, rotated) source frame */
  z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().gt(0).max(1), h: z.number().gt(0).max(1) }),
]);

export const EditClip = z.object({
  assetId: AssetId,
  /** seconds in the source */
  start: z.number().nonnegative(),
  end: z.number().positive(),
  crop: Crop.default("center"),
  speed: z.number().min(0.25).max(4).default(1),
  /** keep source audio (dialogue / kitchen sound) */
  keepAudio: z.boolean().default(true),
  volumeDb: z.number().default(0),
  /** why this clip is here, for review and QA */
  note: z.string().optional(),
});
export type EditClip = z.infer<typeof EditClip>;

/**
 * Safe-zone insets expressed in pixels on a standard 1080x1920 vertical canvas
 * (scaled proportionally to the render resolution). Defaults keep bottom
 * subtitles above the 320 px Reels/TikTok UI bar and respect a top/side safe area.
 */
export const DEFAULT_SUBTITLE_SAFE_ZONE = {
  bottomPx: 320,
  topPx: 180,
  leftPx: 90,
  rightPx: 120,
} as const;

export const SubtitleSafeZone = z.object({
  /** Minimum bottom inset in 1080x1920 reference px (default 320 px for Reels/TikTok UI). */
  bottomPx: z.number().min(0).max(960).default(DEFAULT_SUBTITLE_SAFE_ZONE.bottomPx),
  /** Minimum top inset in 1080x1920 reference px (default 180 px). */
  topPx: z.number().min(0).max(960).default(DEFAULT_SUBTITLE_SAFE_ZONE.topPx),
  /** Minimum left inset in 1080x1920 reference px (default 90 px). */
  leftPx: z.number().min(0).max(400).default(DEFAULT_SUBTITLE_SAFE_ZONE.leftPx),
  /** Minimum right inset in 1080x1920 reference px (default 120 px for Reels/TikTok action rail). */
  rightPx: z.number().min(0).max(400).default(DEFAULT_SUBTITLE_SAFE_ZONE.rightPx),
});
export type SubtitleSafeZone = z.infer<typeof SubtitleSafeZone>;

export const BlurMaskKeyframe = z.object({
  /** seconds on the OUTPUT timeline */
  t: z.number().nonnegative(),
  /** normalized 0..1 top-left X on the output frame */
  x: z.number().min(0).max(1),
  /** normalized 0..1 top-left Y on the output frame */
  y: z.number().min(0).max(1),
  /** optional normalized 0..1 width override (defaults to mask.w) */
  w: z.number().gt(0).max(1).optional(),
  /** optional normalized 0..1 height override (defaults to mask.h) */
  h: z.number().gt(0).max(1).optional(),
});
export type BlurMaskKeyframe = z.infer<typeof BlurMaskKeyframe>;

export const BlurMask = z
  .object({
    /** seconds on the OUTPUT timeline */
    start: z.number().nonnegative(),
    end: z.number().positive(),
    mode: z.enum(["gaussian", "pixelate"]).default("gaussian"),
    /** relative blur/mosaic intensity 1..100 (default 45), scaled with output resolution */
    strength: z.number().min(1).max(100).default(45),
    /** normalized 0..1 region (required when keyframes is omitted; w/h also act as defaults for keyframes) */
    x: z.number().min(0).max(1).optional(),
    y: z.number().min(0).max(1).optional(),
    w: z.number().gt(0).max(1).optional(),
    h: z.number().gt(0).max(1).optional(),
    /** optional time-ordered keyframes for tracking a moving region across [start, end] */
    keyframes: z.array(BlurMaskKeyframe).min(1).max(120).optional(),
    /** optional review/QA note (e.g. "third-party shirt logo") */
    note: z.string().max(160).optional(),
  })
  .refine((m) => m.end > m.start, { message: "blur mask needs end > start", path: ["end"] })
  .refine(
    (m) => {
      if (m.keyframes && m.keyframes.length > 0) {
        return m.keyframes.every((kf) => (kf.w ?? m.w) !== undefined && (kf.h ?? m.h) !== undefined);
      }
      return m.x !== undefined && m.y !== undefined && m.w !== undefined && m.h !== undefined;
    },
    { message: "blur mask needs either (x, y, w, h) or keyframes with w and h" },
  )
  .refine(
    (m) => {
      if (!m.keyframes || m.keyframes.length < 2) return true;
      for (let i = 1; i < m.keyframes.length; i++) {
        if (m.keyframes[i]!.t <= m.keyframes[i - 1]!.t) return false;
      }
      return true;
    },
    { message: "blur mask keyframes must have strictly increasing timestamps", path: ["keyframes"] },
  );
export type BlurMask = z.infer<typeof BlurMask>;

export const TextOverlay = z.object({
  text: z.string().min(1).max(120),
  /** seconds on the OUTPUT timeline */
  start: z.number().nonnegative(),
  end: z.number().positive(),
  position: z.enum(["top", "middle", "bottom"]).default("top"),
});

export const EditPlan = z
  .object({
    schemaVersion: z.literal(1).default(1),
    title: z.string().min(1),
    style: RenderStyle.optional(),
    styleGrade: StyleGrade.optional(),
    format: z.enum(["9:16", "4:5", "1:1", "16:9"]).default("9:16"),
    /** preview renders are capped to 720p; final up to 2160p if the source allows */
    fps: z.union([z.literal(30), z.literal(60)]).default(30),
    clips: z.array(EditClip).min(1).max(60),
    /** dialogue-led: subtitles from the transcript of the clips actually used */
    subtitles: z
      .object({
        enabled: z.boolean().default(true),
        language: z.string().optional(),
        style: z.enum(["karaoke", "static"]).default("karaoke"),
        position: z.enum(["bottom", "middle", "top"]).default("bottom"),
        activeWordColor: z.string().default("#E53935"),
        font: z.string().max(100).optional(),
        sizePx: z.number().int().positive().optional(),
        textCase: z.enum(["upper", "lower", "sentence"]).optional(),
        textColor: z.string().regex(/^#[a-f0-9]{6}$/i).optional(),
        bold: z.boolean().optional(),
        safeZone: SubtitleSafeZone.optional(),
      })
      .default({ enabled: false, style: "karaoke", position: "bottom", activeWordColor: "#E53935" }),
    overlays: z.array(TextOverlay).max(20).default([]),
    /** optional regional blur/pixelate masks (e.g. third-party logos, faces, plates) */
    blurMasks: z.array(BlurMask).max(30).default([]),
    music: z
      .object({
        source: z.enum(["epidemic", "local"]),
        /** epidemic track id or workspace-relative path */
        trackRef: z.string(),
        gainDb: z.number().default(-18),
        duckUnderVoiceDb: z.number().default(-14),
      })
      .optional(),
    closingCard: z.object({ enabled: z.boolean(), durationSec: z.number().positive().default(4) }).default({ enabled: false, durationSec: 4 }),
    colorProfile: z.enum(["natural", "warm-natural", "none"]).default("natural"),
    /** Business rules the planner claims to respect; QA verifies them */
    rulesApplied: z.array(RuleId).default([]),
    /** Must the whole dialogue of the used ranges survive (audio/narration guards)? */
    requireNarrationContinuity: z.boolean().default(false),
  })
  .refine((p) => p.clips.every((c) => c.end > c.start), { message: "every clip needs end > start", path: ["clips"] });
export type EditPlan = z.infer<typeof EditPlan>;

export const RenderKind = z.enum(["preview", "final"]);
export type RenderKind = z.infer<typeof RenderKind>;

/** Where an edit goes: another version, or the current one reworked in place. */
export const RevisionMode = z.enum(["new", "replace"]);
export type RevisionMode = z.infer<typeof RevisionMode>;
