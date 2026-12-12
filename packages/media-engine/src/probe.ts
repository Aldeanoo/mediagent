import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import sharp from "sharp";
import { MediaProbe, type MediaEngine } from "@mos/schemas";
import { isoDate, photoTags } from "./exif.ts";
import { MediaTimeout, ffprobe, mediaTimeouts, run } from "./process.ts";
import { mediaInput } from "./media-input.ts";

type SideData = { rotation?: number; crop_top?: number; crop_bottom?: number; crop_left?: number; crop_right?: number };
type Stream = {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
  color_range?: string;
  color_space?: string;
  color_primaries?: string;
  color_transfer?: string;
  disposition?: { attached_pic?: number };
  tags?: Record<string, string>;
  side_data_list?: SideData[];
};
type ProbeJson = {
  format?: { format_name?: string; duration?: string; tags?: Record<string, string> };
  streams?: Stream[];
  stream_groups?: { type?: string; components?: { width?: number; height?: number; side_data_list?: SideData[] }[] }[];
};

export function requireAbsolute(path: string): void {
  if (!isAbsolute(path)) throw new Error("Se requiere una ruta absoluta: " + path);
}

/** Read the file as a stream and return its SHA-256 digest in hexadecimal. */
export async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) hash.update(chunk);
  return hash.digest("hex");
}

/** ffprobe of a file, bounded by `MOS_PROBE_TIMEOUT_MS`: a hung probe fails with `MediaTimeout`, not as an unreadable file. */
export async function readMedia(path: string, signal?: AbortSignal, container?: "mov" | "matroska"): Promise<ProbeJson> {
  requireAbsolute(path);
  const timeout = mediaTimeouts.probe();
  return JSON.parse(await run(ffprobe, [
    "-v", "error", ...mediaInput, "-show_format", "-show_streams", "-show_stream_groups",
    "-of", "json", ...(container ? ["-f", container] : []), "-i", path,
  ], { signal, timeoutMs: timeout.ms, timeoutSetting: timeout.setting })) as ProbeJson;
}

/** A probe that failed because the file cannot be read gives `undefined`; a timeout or an abort is not about the file. */
export async function readMediaOrNothing(path: string, signal?: AbortSignal): Promise<ProbeJson | undefined> {
  return readMedia(path, signal).catch((error: unknown) => {
    signal?.throwIfAborted();
    if (error instanceof MediaTimeout) throw error;
    return undefined;
  });
}

function fraction(value?: string): number | undefined {
  if (!value) return;
  const [numerator, denominator = "1"] = value.split("/");
  const fps = Number(numerator) / Number(denominator);
  return Number.isFinite(fps) && fps > 0 ? fps : undefined;
}

export const videoStream = (data: ProbeJson) =>
  data.streams?.find((stream) => stream.codec_type === "video" && !stream.disposition?.attached_pic);
export const audioStream = (data: ProbeJson) => data.streams?.find((stream) => stream.codec_type === "audio");

function nonnegative(value?: string): number | undefined {
  if (value === undefined) return;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : undefined;
}

/** Brand and stream count of an MP4-family file, which `mediaFacts` leaves out (see `needsRemux`). */
export const containerFacts = (data: ProbeJson) => ({
  brand: data.format?.tags?.major_brand,
  streams: data.streams?.length ?? 0,
});

export function mediaFacts(data: ProbeJson): MediaProbe {
  const video = videoStream(data);
  const audio = audioStream(data);
  const tile = data.stream_groups?.find((group) => group.type === "Tile Grid")?.components?.[0];
  const tags = { ...video?.tags, ...data.format?.tags };
  const transform = tile?.side_data_list ?? video?.side_data_list;
  const rotate = transform?.find((side) => Number.isFinite(side.rotation))?.rotation ?? Number(tags.rotate ?? 0);
  const rotation = Number.isFinite(rotate) ? Math.round(rotate) : 0;
  const crop = video?.side_data_list?.find((side) => side.crop_left !== undefined || side.crop_top !== undefined);
  const width = tile?.width ?? (video?.width && video.width - (crop?.crop_left ?? 0) - (crop?.crop_right ?? 0));
  const height = tile?.height ?? (video?.height && video.height - (crop?.crop_top ?? 0) - (crop?.crop_bottom ?? 0));
  const swap = Math.abs(rotation) % 180 === 90;
  const transfer = video?.color_transfer;
  return MediaProbe.parse({
    container: data.format?.format_name,
    durationSec: nonnegative(video?.duration) ?? nonnegative(data.format?.duration) ?? nonnegative(audio?.duration),
    width: swap ? height : width,
    height: swap ? width : height,
    rotation,
    fps: fraction(video?.avg_frame_rate) ?? fraction(video?.r_frame_rate),
    videoCodec: video?.codec_name,
    audioCodec: audio?.codec_name,
    hasAudio: Boolean(audio),
    hdr: transfer === "arib-std-b67" ? "hlg" : transfer === "smpte2084" ? "pq" : null,
    capturedAt: isoDate(tags["com.apple.quicktime.creationdate"]) ?? isoDate(tags.creation_time),
    appleContentId: tags["com.apple.quicktime.content.identifier"],
  });
}

export const probe: MediaEngine["probe"] = async (path) => {
  requireAbsolute(path);
  const [file, sha256, metadata, data] = await Promise.all([
    stat(path),
    hashFile(path),
    sharp(path).metadata().catch(() => undefined),
    readMediaOrNothing(path),
  ]);
  if (!data && !metadata) {
    return { sha256, sizeBytes: file.size, kind: "other", probe: MediaProbe.parse({}) };
  }
  const facts = mediaFacts(data ?? {});
  const brand = data?.format?.tags?.major_brand;
  const tiledPhoto = Boolean(data?.stream_groups?.some((group) => group.type === "Tile Grid"));
  const isPhoto = Boolean(metadata) || tiledPhoto || /^(hei[cfmx]|mif1|avif)$/.test(brand ?? "");
  if (isPhoto) {
    const exif = photoTags(metadata?.exif);
    return {
      sha256, sizeBytes: file.size, kind: "photo",
      probe: MediaProbe.parse({
        ...facts,
        container: metadata?.format ?? facts.container,
        width: metadata?.autoOrient.width ?? facts.width,
        height: metadata?.autoOrient.height ?? facts.height,
        rotation: facts.rotation || ({ 3: 180, 5: -90, 6: -90, 7: 90, 8: 90 } as Record<number, number>)[metadata?.orientation ?? 1] || 0,
        durationSec: undefined, fps: undefined, hasAudio: false, audioCodec: undefined,
        capturedAt: facts.capturedAt ?? exif.capturedAt,
        appleContentId: facts.appleContentId ?? exif.appleContentId,
      }),
    };
  }
  const kind = facts.videoCodec ? facts.appleContentId ? "live-photo-motion" : "video" : facts.hasAudio ? "audio" : "other";
  return { sha256, sizeBytes: file.size, kind, probe: facts };
};
