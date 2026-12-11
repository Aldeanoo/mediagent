type ExifEntry = { type: number; count: number; slot: number; offset: number };

function directory(bytes: Buffer, offset: number, tagsAt: number, little: boolean) {
  const u16 = (position: number) => little ? bytes.readUInt16LE(position) : bytes.readUInt16BE(position);
  const u32 = (position: number) => little ? bytes.readUInt32LE(position) : bytes.readUInt32BE(position);
  const entries = new Map<number, ExifEntry>();
  if (tagsAt < offset || tagsAt + 2 > bytes.length) return entries;
  const count = u16(tagsAt);
  if (tagsAt + 2 + count * 12 > bytes.length) return entries;
  for (let index = 0; index < count; index++) {
    const pos = tagsAt + 2 + index * 12;
    entries.set(u16(pos), { type: u16(pos + 2), count: u32(pos + 4), slot: pos + 8, offset: offset + u32(pos + 8) });
  }
  return entries;
}

function entryBytes(bytes: Buffer, entry?: ExifEntry, type = 2): Buffer | undefined {
  if (!entry || entry.type !== type) return;
  const start = entry.count <= 4 ? entry.slot : entry.offset;
  if (start + entry.count <= bytes.length) return bytes.subarray(start, start + entry.count);
}

export function isoDate(text?: string): string | undefined {
  if (!text) return;
  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

export function photoTags(exif?: Buffer) {
  const tiff = exif?.toString("ascii", 0, 6) === "Exif\0\0" ? exif.subarray(6) : exif;
  if (!tiff || tiff.length < 8) return {};
  const byteOrder = tiff.toString("ascii", 0, 2);
  if (byteOrder !== "II" && byteOrder !== "MM") return {};
  const little = byteOrder === "II";
  const main = directory(tiff, 0, little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4), little);
  const exifPointer = main.get(0x8769);
  if (exifPointer?.type !== 4) return {};
  const fields = directory(tiff, 0, exifPointer.offset, little);
  const text = (tag: number) => entryBytes(tiff, fields.get(tag))?.toString("ascii").replace(/\0.*$/, "");
  const date = text(0x9003)?.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})$/);
  const zone = text(0x9011) ?? text(0x9010);
  const capturedAt = date && zone ? isoDate(date[1] + "-" + date[2] + "-" + date[3] + "T" + date[4] + zone) : undefined;

  const apple = entryBytes(tiff, fields.get(0x927c), 7);
  const appleOrder = apple?.toString("ascii", 12, 14);
  let appleContentId: string | undefined;
  if (apple?.toString("ascii", 0, 10) === "Apple iOS\0" && (appleOrder === "MM" || appleOrder === "II")) {
    const maker = directory(apple, 0, 14, appleOrder === "II");
    appleContentId = entryBytes(apple, maker.get(17))?.toString("ascii").replace(/\0.*$/, "");
  }
  return { capturedAt, appleContentId };
}
