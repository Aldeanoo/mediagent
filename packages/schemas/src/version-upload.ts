import { z } from "zod";
import { JobId, Sha256 } from "./ids.ts";
import type { MediaProbe } from "./media.ts";

/**
 * Rules for a finished video uploaded as a version, shared by the local core, the API, the web and the panel.
 * Pure: the caller probes the file and stores the result.
 */

/** Only version uploads may be this large. Other uploads keep `MAX_UPLOAD_BYTES`. */
export const MAX_VERSION_UPLOAD_BYTES = 500 * 1024 ** 2;

export const UploadBlockerCode = z.enum(["too_large", "too_large_converted", "damaged", "no_video", "not_vertical", "too_small"]);
/** `audio_codec` is kept for versions recorded before non-AAC audio was converted (`audio_converted`). */
export const UploadWarningCode = z.enum(["no_audio", "unusual_duration", "unusual_fps", "unusual_size", "audio_codec", "audio_converted"]);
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
  /**
   * An H.264 SDR picture in a QuickTime file, with non-AAC audio or with extra tracks, was repackaged as an MP4 without
   * re-encoding the picture (audio to AAC only when it was not). The published file is then the repackaged one.
   * Absent on versions recorded before repackaging existed: false.
   */
  remuxed: z.boolean().optional(),
  /** video codec of the uploaded file */
  sourceCodec: z.string().max(40).optional(),
  /** accepted, shown with the version; the conversion notice comes from `converted` (see `uploadNotices`) */
  warnings: z.array(UploadIssue).max(10).default([]),
  /** job that processed it, so an interrupted job finds its own version */
  jobId: JobId.optional(),
});
export type RevisionUpload = z.infer<typeof RevisionUpload>;

export const CONVERTED_NOTICE = "Convertido a H.264 para que se vea bien en redes";
export const REMUXED_NOTICE = "Reempaquetado en MP4 sin recodificar la imagen para que las redes lo acepten";

/** The published file is the uploaded bytes themselves: neither converted nor repackaged. */
export const keptAsUploaded = (upload: { converted: boolean; remuxed?: boolean }) => !upload.converted && !upload.remuxed;

const blocker = (code: UploadBlockerCode, message: string): UploadIssue => ({ code, message });
const warning = (code: UploadWarningCode, message: string): UploadIssue => ({ code, message });

export const UPLOAD_BLOCKERS = {
  too_large: blocker("too_large", "El vídeo supera 500 MB."),
  too_large_converted: blocker("too_large_converted",
    "Preparado para publicarlo, el vídeo superaría 500 MB. Súbelo en MP4 con H.264 y audio AAC, o más corto."),
  damaged: blocker("damaged", "El archivo está dañado o no se puede leer."),
  no_video: blocker("no_video", "El archivo no tiene pista de vídeo."),
  not_vertical: blocker("not_vertical", "El vídeo debe ser vertical (9:16)."),
  too_small: blocker("too_small", "El vídeo debe medir al menos 720×1280."),
} as const satisfies Record<UploadBlockerCode, UploadIssue>;

/** The remote object limit can be lower than the local video limit. */
export function versionStorageLimitIssue(maxBytes: number): UploadIssue {
  const size = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 6 }).format(maxBytes / 1_000_000);
  return { code: "storage_size_limit",
    message: "El vídeo supera el límite de almacenamiento de " + size + " MB. Exporta un archivo más pequeño o añádelo desde el equipo enlazado." };
}

/** Why a file of this size cannot be uploaded as a version. */
export function uploadSizeBlocker(sizeBytes: number): UploadIssue | undefined {
  return sizeBytes > MAX_VERSION_UPLOAD_BYTES ? UPLOAD_BLOCKERS.too_large : undefined;
}

/** Technical facts a check needs. `undefined` means the file could not be read at all. */
export type UploadedVideoFacts = Pick<MediaProbe, "container" | "width" | "height" | "durationSec" | "fps" | "videoCodec" | "audioCodec" | "hasAudio" | "hdr">;

/** What tells an MP4 from a QuickTime file of the same ffprobe family, and whether it carries more than one picture and one sound. */
export interface UploadedContainerFacts {
  /** `major_brand` of the file type box; QuickTime is `qt` and an old QuickTime file has none */
  brand: string | undefined;
  /** every stream of the file: data, timecode, a second audio or cover art beyond the first picture and sound */
  streams: number;
}

export interface UploadCheck {
  /** any of them refuses the upload */
  blockers: UploadIssue[];
  /** shown with the version, the upload is accepted */
  warnings: UploadIssue[];
  /** the published file must be converted to H.264 SDR BT.709: HEVC, HDR, another codec or a container outside the MP4 family */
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
  const convert = facts.videoCodec !== "h264" || facts.hdr !== null || !isMp4Family(facts.container);
  const warnings: UploadIssue[] = [];
  if (!facts.hasAudio) warnings.push(warning("no_audio", "El vídeo no tiene audio."));
  else if (facts.audioCodec !== "aac") {
    warnings.push(warning("audio_converted", `El audio está en ${facts.audioCodec ?? "un formato desconocido"}; se publica convertido a AAC.`));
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

/** ffprobe names the MP4/MOV family "mov,mp4,m4a,3gp,3g2,mj2" for MP4 and QuickTime alike; `needsRemux` tells them apart. */
export function isMp4Family(container: string | undefined): boolean {
  return Boolean(container?.split(",").includes("mp4"));
}

/**
 * An H.264 SDR upload that needs no conversion is still published as an MP4 with one picture and at most one AAC
 * sound: a QuickTime file, non-AAC audio or extra tracks are repackaged without re-encoding the picture.
 */
export function needsRemux(facts: Pick<UploadedVideoFacts, "hasAudio" | "audioCodec">, container: UploadedContainerFacts): boolean {
  const brand = container.brand?.trim().toLowerCase();
  return !brand || brand === "qt" || (facts.hasAudio && facts.audioCodec !== "aac") || container.streams > (facts.hasAudio ? 2 : 1);
}

/** Everything to show with an uploaded version: its warnings and the notice of a conversion or a repackaging. */
export function uploadNotices(upload: Pick<RevisionUpload, "converted" | "warnings"> & { remuxed?: boolean } | undefined): UploadIssue[] {
  if (!upload) return [];
  if (upload.converted) return [...upload.warnings, { code: "converted", message: CONVERTED_NOTICE }];
  if (upload.remuxed) return [...upload.warnings, { code: "remuxed", message: REMUXED_NOTICE }];
  return upload.warnings;
}

/**
 * Notices that only say how the file was published (converted, repackaged, sound turned into AAC): shown as
 * information. The rest are warnings about the video itself.
 */
export function isInformativeNotice(notice: Pick<UploadIssue, "code">): boolean {
  return notice.code === "converted" || notice.code === "remuxed" || notice.code === "audio_converted";
}

/** The message of a refused upload, one sentence per blocker. */
export function uploadRefusal(blockers: readonly UploadIssue[]): string {
  return blockers.map(({ message }) => message).join(" ");
}
