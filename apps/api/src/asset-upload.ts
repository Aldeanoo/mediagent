import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { AssetId, MediaAsset, MediaProbe, type UploadRequestBody } from "@mos/schemas";
import { objectKey, StorageUnavailable, type ObjectStorage } from "@mos/storage";
import { z } from "zod";
import { ApiFailure, missing } from "./errors.ts";

type AssetStorage = Pick<ObjectStorage, "objectSize" | "readObject">;
const formats: Record<string, { demuxer: string; kind: "video" | "photo" | "audio"; mime: string[] }> = {
  ".mp4": { demuxer: "mov", kind: "video", mime: ["video/mp4"] },
  ".mov": { demuxer: "mov", kind: "video", mime: ["video/quicktime"] },
  ".jpg": { demuxer: "jpeg_pipe", kind: "photo", mime: ["image/jpeg"] },
  ".jpeg": { demuxer: "jpeg_pipe", kind: "photo", mime: ["image/jpeg"] },
  ".png": { demuxer: "png_pipe", kind: "photo", mime: ["image/png"] },
  ".webp": { demuxer: "webp_pipe", kind: "photo", mime: ["image/webp"] },
  ".heic": { demuxer: "mov", kind: "photo", mime: ["image/heic", "image/heif"] },
  ".heif": { demuxer: "mov", kind: "photo", mime: ["image/heic", "image/heif"] },
  ".mp3": { demuxer: "mp3", kind: "audio", mime: ["audio/mpeg"] },
  ".m4a": { demuxer: "mov", kind: "audio", mime: ["audio/mp4", "audio/x-m4a", "audio/m4a"] },
  ".wav": { demuxer: "wav", kind: "audio", mime: ["audio/wav", "audio/x-wav", "audio/wave"] },
};

const invalidMedia = () => new ApiFailure(422, "invalid_media", "El archivo no contiene material válido del formato indicado.");
const wrongSize = () => new ApiFailure(422, "upload_size_mismatch", "El tamaño del archivo no coincide con la reserva.");

export function uploadFormat(body: UploadRequestBody) {
  const format = formats[extname(body.fileName).toLowerCase()];
  if (!format || (!format.mime.includes(body.mime) && body.mime !== "application/octet-stream")) {
    throw new ApiFailure(415, "unsupported_media", "El formato o tipo de material no está admitido.");
  }
  return format;
}

export function assetKeyParts(businessId: string, key: string) {
  const [scope, kind, id, file, ...rest] = key.split("/");
  if (scope !== businessId || kind !== "asset" || !id || !file || rest.length || !AssetId.safeParse(id).success
    || objectKey(businessId, "asset", id, file) !== key) throw missing();
  return { id, file };
}

export function sharedAsset({ originalPath: _originalPath, ...asset }: MediaAsset): MediaAsset {
  return { ...asset, derived: {}, location: asset.objectKey ? "remote-only" : "local" };
}

const metadata = z.object({
  streams: z.array(z.object({
    codec_type: z.string().optional(), codec_name: z.string().optional(),
    width: z.number().optional(), height: z.number().optional(), avg_frame_rate: z.string().optional(),
    color_transfer: z.string().optional(), disposition: z.object({ attached_pic: z.number().optional() }).optional(),
    tags: z.record(z.string(), z.string()).optional(),
    side_data_list: z.array(z.object({ rotation: z.number().optional() })).optional(),
  })).default([]),
  format: z.object({ format_name: z.string(), duration: z.string().optional(), tags: z.record(z.string(), z.string()).optional() }),
});

async function probe(path: string, format: ReturnType<typeof uploadFormat>) {
  let raw: string;
  try {
    ({ stdout: raw } = await promisify(execFile)(process.env.MOS_FFPROBE ?? "ffprobe", [
      "-v", "error", "-max_alloc", "134217728", "-protocol_whitelist", "file",
      "-f", format.demuxer, "-show_streams", "-show_format", "-of", "json", "-i", path,
    ], { windowsHide: true, timeout: 15_000, maxBuffer: 1024 ** 2 }));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new ApiFailure(503, "probe_unavailable", "Instala ffprobe en el servidor.");
    throw invalidMedia();
  }
  const parsed = metadata.safeParse(JSON.parse(raw));
  if (!parsed.success) throw invalidMedia();
  const { streams, format: container } = parsed.data;
  const video = streams.find((stream) => stream.codec_type === "video" && !stream.disposition?.attached_pic);
  const audio = streams.find((stream) => stream.codec_type === "audio" && stream.codec_name);
  const durationSec = Number(container.duration);
  const photo = format.kind === "photo";
  const heif = /^(hei[cfmsx]|mif1|msf1)$/.test(container.tags?.major_brand ?? "");
  const hasPicture = Boolean(video?.codec_name && video.width && video.height);
  if ((format.kind === "video" && (!hasPicture || heif))
    || (photo && (!hasPicture || (format.demuxer === "mov" && !heif)))
    || (format.kind === "audio" && (!audio || video))
    || (!photo && !(durationSec > 0 && Number.isFinite(durationSec)))) throw invalidMedia();
  const rotation = Math.round(video?.side_data_list?.find((side) => side.rotation !== undefined)?.rotation ?? Number(video?.tags?.rotate ?? 0));
  const turned = Math.abs(rotation) % 180 === 90;
  const [frames, seconds] = video?.avg_frame_rate?.split("/").map(Number) ?? [];
  const fps = frames && seconds ? frames / seconds : undefined;
  const contentId = container.tags?.["com.apple.quicktime.content.identifier"];
  const captured = container.tags?.["com.apple.quicktime.creationdate"] ?? container.tags?.creation_time;
  return {
    kind: format.kind === "video" && contentId ? "live-photo-motion" as const : format.kind,
    probe: MediaProbe.parse({
      container: container.format_name, durationSec: photo ? undefined : durationSec,
      width: turned ? video?.height : video?.width, height: turned ? video?.width : video?.height,
      rotation: Number.isFinite(rotation) ? rotation : 0, fps: photo ? undefined : fps,
      videoCodec: video?.codec_name, audioCodec: audio?.codec_name, hasAudio: Boolean(audio),
      hdr: video?.color_transfer === "arib-std-b67" ? "hlg" : video?.color_transfer === "smpte2084" ? "pq" : null,
      appleContentId: contentId, capturedAt: captured && Number.isFinite(Date.parse(captured)) ? new Date(captured).toISOString() : undefined,
    }),
  };
}

export async function inspectAsset(storage: AssetStorage, businessId: string, id: string, body: UploadRequestBody, importedAt: string) {
  const { fileName, sizeBytes } = body;
  const format = uploadFormat(body);
  const size = await storage.objectSize(businessId, "asset", id, fileName);
  if (size === null) throw new ApiFailure(409, "upload_incomplete", "Completa el PUT antes de registrar el archivo.");
  if (size !== sizeBytes) throw wrongSize();
  const dir = await mkdtemp(join(tmpdir(), "mos-probe-"));
  const path = join(dir, "media" + extname(fileName).toLowerCase());
  try {
    const stream = await storage.readObject(businessId, "asset", id, fileName);
    const hash = createHash("sha256");
    let bytes = 0;
    const measure = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        bytes += chunk.length;
        if (bytes > sizeBytes) return done(wrongSize());
        hash.update(chunk);
        done(null, chunk);
      },
    });
    await pipeline(stream, measure, createWriteStream(path, { mode: 0o600 })).catch((error: unknown) => {
      if (error instanceof ApiFailure) throw error;
      throw new StorageUnavailable("No se pudo leer el objeto para validarlo.");
    });
    if (bytes !== sizeBytes) throw wrongSize();
    return MediaAsset.parse({
      ...(await probe(path, format)), id, businessId, sha256: hash.digest("hex"), fileName, sizeBytes, importedAt,
      objectKey: objectKey(businessId, "asset", id, fileName), location: "remote-only",
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
