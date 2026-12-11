import { extname } from "node:path";
import {
  AttachmentId,
  MAX_RULE_ATTACHMENT_BYTES,
  RuleAttachment,
  type RequestRuleAttachmentUploadBody,
  type RuleAttachmentKind,
} from "@mos/schemas";
import { objectKey, StorageUnavailable, type ObjectStorage } from "@mos/storage";
import { ApiFailure, missing } from "./errors.ts";

type AttachmentStorage = Pick<ObjectStorage, "objectSize" | "readObject">;

const ALLOWED_EXTENSIONS: Record<string, readonly string[]> = {
  ".jpg": ["image/jpeg"],
  ".jpeg": ["image/jpeg"],
  ".png": ["image/png"],
  ".webp": ["image/webp"],
  ".heic": ["image/heic", "image/heif"],
  ".heif": ["image/heic", "image/heif"],
};

const invalidImage = () =>
  new ApiFailure(422, "invalid_image", "El archivo no es una imagen válida en el formato indicado (JPG, PNG, WebP o HEIC).");
const wrongSize = () =>
  new ApiFailure(422, "upload_size_mismatch", "El tamaño de la imagen no coincide con la reserva de subida.");

export function validateRuleAttachmentFormat(body: Pick<RequestRuleAttachmentUploadBody, "fileName" | "mime" | "sizeBytes">) {
  if (body.sizeBytes > MAX_RULE_ATTACHMENT_BYTES) {
    throw new ApiFailure(413, "file_too_large", "La imagen supera el límite de 10 MB.");
  }
  const ext = extname(body.fileName).toLowerCase();
  const allowedMimes = ALLOWED_EXTENSIONS[ext];
  if (!allowedMimes || !allowedMimes.includes(body.mime)) {
    throw new ApiFailure(415, "unsupported_media", "Solo se admiten imágenes JPG, PNG, WebP o HEIC.");
  }
  return { ext };
}

export function ruleAttachmentKeyParts(businessId: string, key: string) {
  const [scope, kind, id, file, ...rest] = key.split("/");
  if (
    scope !== businessId ||
    kind !== "rule-attachment" ||
    !id ||
    !file ||
    rest.length > 0 ||
    !AttachmentId.safeParse(id).success ||
    objectKey(businessId, "rule-attachment", id, file) !== key
  ) {
    throw missing();
  }
  return { id, file };
}

/**
 * Lightweight header inspection for PNG, JPEG, WebP, and HEIC/HEIF magic bytes & dimensions.
 */
export function parseImageHeader(buf: Buffer, mime: string): { valid: boolean; width?: number; height?: number } {
  if (buf.length < 12) return { valid: false };

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR at offset 16..24
  if (mime === "image/png") {
    if (
      buf.length < 24 ||
      buf[0] !== 0x89 ||
      buf[1] !== 0x50 ||
      buf[2] !== 0x4e ||
      buf[3] !== 0x47 ||
      buf[4] !== 0x0d ||
      buf[5] !== 0x0a ||
      buf[6] !== 0x1a ||
      buf[7] !== 0x0a
    ) {
      return { valid: false };
    }
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    return { valid: width > 0 && height > 0, width: width || undefined, height: height || undefined };
  }

  // JPEG: FF D8 FF
  if (mime === "image/jpeg") {
    if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return { valid: false };
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1]!;
      offset += 2;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (marker === 0xd9 || marker === 0xda) break;
      if (offset + 2 > buf.length) break;
      const len = buf.readUInt16BE(offset);
      if (len < 2 || offset + len > buf.length) break;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 7 <= buf.length) {
          const height = buf.readUInt16BE(offset + 3);
          const width = buf.readUInt16BE(offset + 5);
          return { valid: true, width: width || undefined, height: height || undefined };
        }
      }
      offset += len;
    }
    return { valid: true };
  }

  // WebP: RIFF .... WEBP
  if (mime === "image/webp") {
    if (buf.subarray(0, 4).toString("ascii") !== "RIFF" || buf.subarray(8, 12).toString("ascii") !== "WEBP") {
      return { valid: false };
    }
    if (buf.length >= 30) {
      const chunk = buf.subarray(12, 16).toString("ascii");
      if (chunk === "VP8X" && buf.length >= 30) {
        const width = 1 + (buf[24]! | (buf[25]! << 8) | (buf[26]! << 16));
        const height = 1 + (buf[27]! | (buf[28]! << 8) | (buf[29]! << 16));
        return { valid: true, width, height };
      }
      if (chunk === "VP8 " && buf.length >= 30 && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
        const width = buf.readUInt16LE(26) & 0x3fff;
        const height = buf.readUInt16LE(28) & 0x3fff;
        return { valid: true, width: width || undefined, height: height || undefined };
      }
      if (chunk === "VP8L" && buf.length >= 25 && buf[20] === 0x2f) {
        const bits = buf.readUInt32LE(21);
        const width = (bits & 0x3fff) + 1;
        const height = ((bits >> 14) & 0x3fff) + 1;
        return { valid: true, width, height };
      }
    }
    return { valid: true };
  }

  // HEIC / HEIF: ISO BMFF ftyp box at bytes 4..8 with HEIF major brand
  if (mime === "image/heic" || mime === "image/heif") {
    const ftyp = buf.subarray(4, 8).toString("ascii");
    const brand = buf.subarray(8, 12).toString("ascii");
    const valid = ftyp === "ftyp" && /^(hei[cfmsx]|mif1|msf1)$/.test(brand);
    return { valid };
  }

  return { valid: false };
}

export async function inspectRuleAttachment(
  storage: AttachmentStorage,
  businessId: string,
  attachmentId: string,
  upload: {
    fileName: string;
    sizeBytes: number;
    mime: RuleAttachment["mime"];
    kind: RuleAttachmentKind;
    caption?: string;
    width?: number;
    height?: number;
  },
  confirmedAt: string
): Promise<RuleAttachment> {
  validateRuleAttachmentFormat(upload);
  const remoteSize = await storage.objectSize(businessId, "rule-attachment", attachmentId, upload.fileName);
  if (remoteSize === null) {
    throw new ApiFailure(409, "upload_incomplete", "Completa la subida de la imagen antes de confirmarla.");
  }
  if (remoteSize !== upload.sizeBytes) {
    throw wrongSize();
  }

  const stream = await storage.readObject(businessId, "rule-attachment", attachmentId, upload.fileName);
  const reader = stream.getReader();
  const headerChunks: Buffer[] = [];
  let headerBytes = 0;
  let totalBytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      totalBytes += chunk.length;
      if (totalBytes > upload.sizeBytes) {
        await reader.cancel();
        throw wrongSize();
      }
      if (headerBytes < 65_536) {
        headerChunks.push(chunk);
        headerBytes += chunk.length;
      }
    }
  } catch (err) {
    if (err instanceof ApiFailure) throw err;
    throw new StorageUnavailable("No se pudo leer la imagen subida para validarla.");
  } finally {
    reader.releaseLock();
  }

  if (totalBytes !== upload.sizeBytes) throw wrongSize();
  const header = Buffer.concat(headerChunks);
  const parsed = parseImageHeader(header, upload.mime);
  if (!parsed.valid) throw invalidImage();

  return RuleAttachment.parse({
    id: attachmentId,
    kind: upload.kind,
    caption: upload.caption?.trim() || undefined,
    objectKey: objectKey(businessId, "rule-attachment", attachmentId, upload.fileName),
    width: parsed.width ?? upload.width,
    height: parsed.height ?? upload.height,
    mime: upload.mime,
    sizeBytes: upload.sizeBytes,
    createdAt: confirmedAt,
  });
}
