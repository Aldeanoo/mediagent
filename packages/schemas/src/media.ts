import { z } from "zod";
import { AssetId, BusinessId, DeviceId, IsoDate, Sha256 } from "./ids.ts";

/**
 * Where the bytes of a file live. Originals stay where the user authorized them
 * (read-only) unless explicitly synced. The web shows "solo local" for `local`.
 */
export const FileLocation = z.enum(["local", "synced", "remote-only"]);

export const MediaKind = z.enum(["video", "photo", "live-photo-motion", "audio", "other"]);

/** Technical facts from ffprobe/sharp. Never filled by an LLM. */
export const MediaProbe = z.object({
  container: z.string().optional(),
  durationSec: z.number().nonnegative().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  /** Display rotation already applied to width/height */
  rotation: z.number().int().default(0),
  fps: z.number().positive().optional(),
  videoCodec: z.string().optional(),
  audioCodec: z.string().optional(),
  hasAudio: z.boolean().default(false),
  /** iPhone footage is usually HLG; must be tone-mapped to SDR before editing */
  hdr: z.enum(["hlg", "pq"]).nullable().default(null),
  capturedAt: IsoDate.optional(),
  /** Apple content identifier, pairs a HEIC with its Live Photo MOV */
  appleContentId: z.string().optional(),
});
export type MediaProbe = z.infer<typeof MediaProbe>;

/**
 * Semantic analysis, written by the user's OWN agent after looking at the
 * contact sheet (BYO AI), or by an API model in the web app.
 */
export const MediaAnalysis = z.object({
  by: z.enum(["agent", "api"]),
  at: IsoDate,
  description: z.string(),
  tags: z.array(z.string()).default([]),
  category: z.string().optional(),
  people: z.array(z.string()).default([]),
  quality: z.enum(["usable", "weak", "unusable"]).default("usable"),
  /** Notable moments in seconds, e.g. "pala entra al horno" */
  moments: z.array(z.object({ start: z.number(), end: z.number(), label: z.string() })).default([]),
  suggestedUses: z.array(z.string()).default([]),
});
export type MediaAnalysis = z.infer<typeof MediaAnalysis>;

export const MediaAsset = z.object({
  id: AssetId,
  businessId: BusinessId,
  sha256: Sha256,
  kind: MediaKind,
  fileName: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  /** Absolute path of the untouched original on the user's machine (never modified) */
  originalPath: z.string().optional(),
  objectKey: z.string().optional(),
  location: FileLocation.default("local"),
  sourceDeviceId: DeviceId.optional(),
  remoteDerivatives: z.object({
    poster: z.string().optional(), contactSheet: z.string().optional(), proxy: z.string().optional(),
  }).optional(),
  probe: MediaProbe,
  /** Workspace-relative derived files */
  derived: z
    .object({
      proxyPath: z.string().optional(),
      posterPath: z.string().optional(),
      contactSheetPath: z.string().optional(),
      transcriptPath: z.string().optional(),
      enhancedPath: z.string().optional(),
    })
    .default({}),
  pairedAssetId: AssetId.optional(),
  analysis: MediaAnalysis.optional(),
  importedAt: IsoDate,
});
export type MediaAsset = z.infer<typeof MediaAsset>;

/** Word-level transcript (faster-whisper). workspaces/<slug>/inventory/transcripts/<assetId>.json */
export const Transcript = z.object({
  assetId: AssetId,
  language: z.string(),
  model: z.string(),
  words: z.array(z.object({ start: z.number(), end: z.number(), text: z.string(), probability: z.number().optional() })),
  segments: z.array(z.object({ start: z.number(), end: z.number(), text: z.string() })),
  createdAt: IsoDate,
});
export type Transcript = z.infer<typeof Transcript>;

export const TranscriptSelection = z.object({
  language: z.string().regex(/^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})*$/i),
  model: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/i).default("large-v3"),
});
export type TranscriptSelection = z.infer<typeof TranscriptSelection>;

/** workspaces/<slug>/sources.json — folders the user authorized as read-only sources */
export const SourceFolder = z.object({
  path: z.string(),
  label: z.string().optional(),
  addedAt: IsoDate,
  readOnly: z.literal(true).default(true),
});
export type SourceFolder = z.infer<typeof SourceFolder>;
