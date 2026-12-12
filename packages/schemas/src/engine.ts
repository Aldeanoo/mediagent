import { z } from "zod";
import type { EditPlan, RenderKind } from "./edit-plan.ts";
import type { MediaAsset, MediaProbe, Transcript } from "./media.ts";
import type { Deliverable, QaReport } from "./content.ts";
import type { EditingPreferences } from "./business.ts";
import type { UploadIssue } from "./version-upload.ts";

/**
 * Contract between the core/MCP (owner: orchestrator) and @mos/media-engine (owner: media agent).
 * The engine is a pure library: paths in, files + structured results out. It never
 * touches Supabase/R2 and never decides creative content.
 */

export const EncoderInfo = z.object({
  /** e.g. "h264_nvenc", "hevc_nvenc", "h264_qsv", "h264_videotoolbox", "libx264" */
  name: z.string(),
  kind: z.enum(["gpu", "cpu"]),
  /** proven by an actual short test encode, not by GPU name */
  verified: z.boolean(),
  testEncodeMs: z.number().optional(),
});
export const HardwareReport = z.object({
  ffmpegVersion: z.string(),
  gpus: z.array(z.string()),
  encoders: z.array(EncoderInfo),
  preferred: z.string(),
  hasWhisper: z.boolean().optional(),
  hasCudaWhisper: z.boolean(),
  checkedAt: z.string(),
});
export type HardwareReport = z.infer<typeof HardwareReport>;

export interface ProgressFn {
  (progress: number, label?: string): void;
}

export interface RenderContext {
  /** absolute workspace root, e.g. C:/.../workspaces/fuoco-lento */
  workspaceDir: string;
  /** resolve assetId → asset (with originalPath + probe) */
  getAsset(assetId: string): Promise<MediaAsset>;
  /** resolve assetId → transcript if any */
  getTranscript(assetId: string): Promise<Transcript | null>;
  editing: EditingPreferences;
  /** absolute path of the brand closing card / logo if configured */
  closingCardPath?: string;
  /** absolute path of the music file already downloaded/selected, if any */
  musicPath?: string;
  /** absolute output directory for this revision */
  outDir: string;
  onProgress?: ProgressFn;
  signal?: AbortSignal;
}

export interface RenderResult {
  deliverable: Omit<Deliverable, "id" | "revisionId" | "createdAt">;
  /** absolute paths */
  outputPath: string;
  posterPath: string;
  storyboardPaths: string[];
  /** exact ffmpeg argv used (for reproducibility / report) */
  commands: string[][];
}

/** A file made or kept for an uploaded version, verified. */
export interface UploadedFile {
  /** absolute */
  outputPath: string;
  deliverable: Omit<Deliverable, "id" | "revisionId" | "createdAt" | "path">;
}

/** Result of checking and preparing an uploaded video. The source file is never modified. */
export type ImportedVersion =
  | { ok: false; sha256: string; sizeBytes: number; blockers: UploadIssue[]; warnings: UploadIssue[] }
  | {
    ok: true; sha256: string; sizeBytes: number; probe: MediaProbe; warnings: UploadIssue[];
    /** the published file was converted to H.264 SDR BT.709 */
    converted: boolean;
    /** the published file was repackaged as MP4 without re-encoding its picture; with neither, `final.outputPath` is the source itself */
    remuxed: boolean;
    final: UploadedFile;
    /** light 720×1280 copy to review it in the app */
    preview: UploadedFile;
    /** absolute, taken from the preview */
    posterPath: string;
    storyboardPaths: string[];
    commands: string[][];
  };

export interface MediaEngine {
  detectHardware(opts?: { force?: boolean }): Promise<HardwareReport>;
  /** ffprobe/sharp facts + sha256 of the original. Never modifies the file. */
  probe(absPath: string): Promise<{ sha256: string; sizeBytes: number; kind: MediaAsset["kind"]; probe: MediaProbe }>;
  /** 540p-ish SDR proxy (HLG/PQ tone-mapped) + poster jpg, written under outDir */
  makeProxy(asset: MediaAsset, outDir: string, onProgress?: ProgressFn): Promise<{ proxyPath: string; posterPath: string }>;
  /** grid of N timestamped frames (default 12) as one JPG for agent vision */
  makeContactSheet(asset: MediaAsset, outPath: string, opts?: { frames?: number }): Promise<{ path: string; timestamps: number[] }>;
  /** faster-whisper via the Python worker (CUDA if available, CPU fallback) */
  transcribe(asset: MediaAsset, opts: { language?: string; model?: string }, onProgress?: ProgressFn): Promise<Omit<Transcript, "createdAt">>;
  /** validates the plan against real files first; throws EnginePlanError with details */
  validatePlan(plan: EditPlan, ctx: RenderContext): Promise<{ ok: true; estimatedDurationSec: number } | { ok: false; errors: string[] }>;
  render(plan: EditPlan, kind: RenderKind, ctx: RenderContext): Promise<RenderResult>;
  /** ffprobe-based verification + audio/narration guards when requested */
  verify(outputPath: string, plan: EditPlan, ctx: RenderContext, kind?: RenderKind): Promise<QaReport>;
  /**
   * Checks a finished video for use as a version (blockers, warnings, full decode), converts it to H.264 SDR BT.709 only
   * when it must (or repackages it as MP4 without re-encoding, see `needsRemux`), and makes its 720p preview, poster and storyboard under outDir. Blocked files produce nothing.
   */
  importVersion(sourcePath: string, outDir: string, opts?: {
    onProgress?: ProgressFn; signal?: AbortSignal;
    /** largest published file; a conversion is capped to fit it. Default `MAX_VERSION_UPLOAD_BYTES`. */
    maxFinalBytes?: number;
  }): Promise<ImportedVersion>;
  /** HEIC/JPG → enhanced JPG (natural color, crop to aspect) */
  enhancePhoto(asset: MediaAsset, outPath: string, opts: { aspect: "4:5" | "1:1" | "9:16" | "original" }): Promise<{ path: string; width: number; height: number }>;
}
