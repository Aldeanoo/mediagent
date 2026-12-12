import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hashFile } from "./probe.ts";
import { digestRenderData } from "./render-inputs.ts";
import { writeOutput } from "./video.ts";

const SHA256_RE = /^[a-f0-9]{64}$/;
const MAX_AUDIO_CACHE_ENTRIES = 16;
const MAX_AUDIO_CACHE_BYTES = 256 * 1024 * 1024;

export type FileFingerprint = {
  sha256: string;
  sizeBytes: number;
  mtimeMs: number;
};

export type CachedAudioMix = {
  wavPath: string;
  mastering: string;
  key: string;
};

type AudioMixMeta = {
  schemaVersion: 1;
  key: string;
  toolVersion: string;
  mastering: string;
  wavSha256: string;
  wavSizeBytes: number;
  createdAt: string;
};

type DerivativeFileRecord = {
  sizeBytes: number;
  sha256: string;
};

type DerivativeMeta<TExtra> = {
  schemaVersion: 1;
  key: string;
  toolVersion: string;
  files: Record<string, DerivativeFileRecord>;
  extra: TExtra;
  createdAt: string;
};

export function derivativeCacheDisabled(): boolean {
  return process.env.MOS_DISABLE_DERIVATIVE_CACHE === "1";
}

export async function fileFingerprint(path: string, declaredSha256?: string): Promise<FileFingerprint> {
  const info = await stat(path);
  const sha256 = declaredSha256 && SHA256_RE.test(declaredSha256) ? declaredSha256 : await hashFile(path);
  return { sha256, sizeBytes: info.size, mtimeMs: Math.trunc(info.mtimeMs) };
}

export async function verifyFileDigest(path: string, expected: DerivativeFileRecord): Promise<boolean> {
  if (!SHA256_RE.test(expected.sha256) || !Number.isInteger(expected.sizeBytes) || expected.sizeBytes < 0) return false;
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size !== expected.sizeBytes) return false;
    return (await hashFile(path)) === expected.sha256;
  } catch {
    return false;
  }
}

export function cacheKey(payload: Record<string, unknown>): string {
  return digestRenderData({ schemaVersion: 1, ...payload });
}

export function audioCacheDir(workspaceDir: string): string {
  return join(workspaceDir, ".cache", "media", "audio");
}

export async function lookupAudioMixCache(
  workspaceDir: string,
  key: string,
  toolVersion: string,
): Promise<CachedAudioMix | null> {
  if (derivativeCacheDisabled()) return null;
  const dir = audioCacheDir(workspaceDir);
  const wavPath = join(dir, key + ".wav");
  const metaPath = join(dir, key + ".json");
  try {
    const raw = JSON.parse(await readFile(metaPath, "utf8")) as Partial<AudioMixMeta>;
    if (
      raw.schemaVersion !== 1 ||
      raw.key !== key ||
      raw.toolVersion !== toolVersion ||
      typeof raw.mastering !== "string" ||
      raw.mastering.length === 0 ||
      typeof raw.wavSha256 !== "string" ||
      typeof raw.wavSizeBytes !== "number"
    ) {
      return null;
    }
    const intact = await verifyFileDigest(wavPath, { sha256: raw.wavSha256, sizeBytes: raw.wavSizeBytes });
    if (!intact) return null;
    return { wavPath, mastering: raw.mastering, key };
  } catch {
    return null;
  }
}

export async function storeAudioMixCache(
  workspaceDir: string,
  key: string,
  toolVersion: string,
  mastering: string,
  writeWav: (draft: string) => Promise<void>,
): Promise<CachedAudioMix> {
  const dir = audioCacheDir(workspaceDir);
  await mkdir(dir, { recursive: true });
  const wavPath = join(dir, key + ".wav");
  const metaPath = join(dir, key + ".json");
  await writeOutput(wavPath, writeWav);
  const [info, wavSha256] = await Promise.all([stat(wavPath), hashFile(wavPath)]);
  const meta: AudioMixMeta = {
    schemaVersion: 1,
    key,
    toolVersion,
    mastering,
    wavSha256,
    wavSizeBytes: info.size,
    createdAt: new Date().toISOString(),
  };
  await writeOutput(metaPath, (draft) => writeFile(draft, JSON.stringify(meta), "utf8"));
  await pruneAudioMixCache(dir, key).catch(() => {});
  return { wavPath, mastering, key };
}

async function pruneAudioMixCache(dir: string, keepKey: string): Promise<void> {
  const entries = (await readdir(dir)).filter((name) => name.endsWith(".wav"));
  const items = await Promise.all(entries.map(async (name) => {
    const key = name.slice(0, -4);
    const full = join(dir, name);
    const info = await stat(full).catch(() => null);
    return info ? { key, size: info.size, mtimeMs: info.mtimeMs } : null;
  }));
  const valid = items.filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  let totalBytes = valid.reduce((sum, item) => sum + item.size, 0);
  for (let i = valid.length - 1; i >= 0; i--) {
    const item = valid[i]!;
    if (item.key === keepKey) continue;
    if (valid.length <= MAX_AUDIO_CACHE_ENTRIES && totalBytes <= MAX_AUDIO_CACHE_BYTES) break;
    await Promise.all([
      rm(join(dir, item.key + ".wav"), { force: true }),
      rm(join(dir, item.key + ".json"), { force: true }),
    ]);
    totalBytes -= item.size;
    valid.splice(i, 1);
  }
}

export async function lookupDerivativeCache<TExtra>(
  metaPath: string,
  key: string,
  toolVersion: string,
  files: Record<string, string>,
): Promise<TExtra | null> {
  if (derivativeCacheDisabled()) return null;
  try {
    const raw = JSON.parse(await readFile(metaPath, "utf8")) as Partial<DerivativeMeta<TExtra>>;
    if (
      raw.schemaVersion !== 1 ||
      raw.key !== key ||
      raw.toolVersion !== toolVersion ||
      !raw.files ||
      typeof raw.files !== "object"
    ) {
      return null;
    }
    const keys = Object.keys(files);
    if (Object.keys(raw.files).length !== keys.length) return null;
    for (const name of keys) {
      const record = raw.files[name];
      if (!record || !(await verifyFileDigest(files[name]!, record))) return null;
    }
    return raw.extra as TExtra;
  } catch {
    return null;
  }
}

export async function storeDerivativeCache<TExtra>(
  metaPath: string,
  key: string,
  toolVersion: string,
  files: Record<string, string>,
  extra: TExtra,
): Promise<void> {
  if (derivativeCacheDisabled()) return;
  const records: Record<string, DerivativeFileRecord> = {};
  for (const [name, path] of Object.entries(files)) {
    const [info, sha256] = await Promise.all([stat(path), hashFile(path)]);
    records[name] = { sizeBytes: info.size, sha256 };
  }
  const meta: DerivativeMeta<TExtra> = {
    schemaVersion: 1,
    key,
    toolVersion,
    files: records,
    extra,
    createdAt: new Date().toISOString(),
  };
  await writeOutput(metaPath, (draft) => writeFile(draft, JSON.stringify(meta), "utf8"));
}
