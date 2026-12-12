import { z } from "zod";
import { JobId, Sha256 } from "./ids.ts";
import type { MediaProbe } from "./media.ts";

/**
 * Rules for a finished video uploaded as a version, shared by the local core, the API, the web and the panel.
 * Pure: the caller probes the file and stores the result.
 */

/** Only version uploads may be this large. Other uploads keep `MAX_UPLOAD_BYTES`. */
export const MAX_VERSION_UPLOAD_BYTES = 500 * 1024 ** 2;

export const UploadBlockerCode = z.enum(["too_large", "damaged", "no_video", "not_vertical", "too_small"]);
export const UploadWarningCode = z.enum(["no_audio", "unusual_duration", "unusual_fps", "unusual_size", "audio_codec"]);
export const UploadIssue = z.object({ code: z.string().max(40), message: z.string().max(300) });
export type UploadIssue = z.infer<typeof UploadIssue>;
export type UploadBlockerCode = z.infer<typeof UploadBlockerCode>;
export type UploadWarningCode = z.infer<typeof UploadWarningCode>;

/** What a version made from an uploaded video records about it. */
export const RevisionUpload = z.object({
  fileName: z.string().min(1).max(255),
  sizeBytes: z.number().int().positive(),
  /** of the uploaded bytes; equals `final.sha256` unless the video was converted */
  sha256: Sha256,
  /** HEVC, HDR or another format became H.264 SDR BT.709 once. The published file is then the converted one. */
  converted: z.boolean(),
  /** video codec of the uploaded file */
  sourceCodec: z.string().max(40).optional(),
  /** accepted, shown with the version; the conversion notice comes from `converted` (see `uploadNotices`) */
  warnings: z.array(UploadIssue).max(10).default([]),
  /** job that processed it, so an interrupted job finds its own version */
  jobId: JobId.optional(),
});
export type RevisionUpload = z.infer<typeof RevisionUpload>;

export const CONVERTED_NOTICE = "Convertido a H.264 para que se vea bien en redes";

const blocker = (code: UploadBlockerCode, message: string): UploadIssue => ({ code, message });
const warning = (code: UploadWarningCode, message: string): UploadIssue => ({ code, message });

export const UPLOAD_BLOCKERS = {
  too_large: blocker("too_large", "El vídeo supera 500 MB."),
  damaged: blocker("damaged", "El archivo está dañado o no se puede leer."),
  no_video: blocker("no_video", "El archivo no tiene pista de vídeo."),
  not_vertical: blocker("not_vertical", "El vídeo debe ser vertical (9:16)."),
  too_small: blocker("too_small", "El vídeo debe medir al menos 720×1280."),
} as const satisfies Record<UploadBlockerCode, UploadIssue>;

/** Why a file of this size cannot be uploaded as a version. */
export function uploadSizeBlocker(sizeBytes: number): UploadIssue | undefined {
  return sizeBytes > MAX_VERSION_UPLOAD_BYTES ? UPLOAD_BLOCKERS.too_large : undefined;
}

/** Technical facts a check needs. `undefined` means the file could not be read at all. */
export type UploadedVideoFacts = Pick<MediaProbe, "container" | "width" | "height" | "durationSec" | "fps" | "videoCodec" | "audioCodec" | "hasAudio" | "hdr">;

export interface UploadCheck {
  /** any of them refuses the upload */
  blockers: UploadIssue[];
  /** shown with the version, the upload is accepted */
  warnings: UploadIssue[];
  /** the published file must be converted to H.264 SDR BT.709: HEVC, HDR, another codec or a non-MP4 container */
  convert: boolean;
}

const COMMON_FPS = [24, 25, 30, 50, 60];
/** 9:16 with rounding of a few pixels (1%). */
const VERTICAL_TOLERANCE = 0.01;

/** Blockers, warnings and conversion of an uploaded video from its probe. The full decode is checked by the caller. */
export function checkUploadedVideo(facts: UploadedVideoFacts | undefined): UploadCheck {
  if (!facts) return { blockers: [UPLOAD_BLOCKERS.damaged], warnings: [], convert: false };
  if (!facts.videoCodec) return { blockers: [UPLOAD_BLOCKERS.no_video], warnings: [], convert: false };
  const { width, height } = facts;
  if (!width || !height) return { blockers: [UPLOAD_BLOCKERS.damaged], warnings: [], convert: false };
  const blockers: UploadIssue[] = [];
  if (Math.abs(width / height - 9 / 16) > (9 / 16) * VERTICAL_TOLERANCE) blockers.push(UPLOAD_BLOCKERS.not_vertical);
  if (width < 720 || height < 1280) blockers.push(UPLOAD_BLOCKERS.too_small);
  const convert = facts.videoCodec !== "h264" || facts.hdr !== null || !isMp4Container(facts.container);
  const warnings: UploadIssue[] = [];
  if (!facts.hasAudio) warnings.push(warning("no_audio", "El vídeo no tiene audio."));
  else if (!convert && facts.audioCodec !== "aac") {
    warnings.push(warning("audio_codec", `El audio está en ${facts.audioCodec ?? "un formato desconocido"}; algunas redes esperan AAC.`));
  }
  const duration = facts.durationSec;
  if (duration === undefined || duration < 3 || duration > 90) {
    warnings.push(warning("unusual_duration", `Dura ${duration === undefined ? "un tiempo desconocido" : `${duration.toFixed(1)} s`}; en redes lo habitual es entre 3 y 90 s.`));
  }
  if (facts.fps === undefined || !COMMON_FPS.some((fps) => Math.abs(fps - facts.fps!) <= 0.1)) {
    warnings.push(warning("unusual_fps", `Tiene ${facts.fps === undefined ? "una cadencia desconocida" : `${Math.round(facts.fps * 100) / 100} fps`}; lo habitual es 24, 25, 30, 50 o 60 fps.`));
  }
  if ((width > 1080 || height > 1920) && !(width === 2160 && height === 3840)) {
    warnings.push(warning("unusual_size", `Mide ${width}×${height}: más de 1080×1920 sin ser 4K (2160×3840).`));
  }
  return { blockers, warnings, convert };
}

/** ffprobe names the MP4/MOV family "mov,mp4,m4a,3gp,3g2,mj2". */
export function isMp4Container(container: string | undefined): boolean {
  return Boolean(container?.split(",").includes("mp4"));
}

/** Everything to show with an uploaded version: its warnings and, when it was converted, the conversion notice. */
export function uploadNotices(upload: Pick<RevisionUpload, "converted" | "warnings"> | undefined): UploadIssue[] {
  if (!upload) return [];
  return upload.converted ? [...upload.warnings, { code: "converted", message: CONVERTED_NOTICE }] : upload.warnings;
}

/** The message of a refused upload, one sentence per blocker. */
export function uploadRefusal(blockers: readonly UploadIssue[]): string {
  return blockers.map(({ message }) => message).join(" ");
}
