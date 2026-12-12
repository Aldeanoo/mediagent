import { z } from "zod";
import { AssetId, RuleId } from "./ids.ts";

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
      })
      .default({ enabled: false, style: "karaoke", position: "bottom", activeWordColor: "#E53935" }),
    overlays: z.array(TextOverlay).max(20).default([]),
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
