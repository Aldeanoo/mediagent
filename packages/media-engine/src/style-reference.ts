import { createWriteStream } from "node:fs";
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { createHash } from "node:crypto";
import { Transform } from "node:stream";
import sharp from "sharp";
import { AnalyzeReferenceInput, ReferenceAnalysisResult, ReferenceMetrics, StyleReferenceId, Transcript,
  newId, publicReferenceLink, type ProgressFn, type ReferenceUploadMime } from "@mos/schemas";
import { cacheKey, derivativeCacheDisabled, verifyFileDigest } from "./derivative-cache.ts";
import { getFfmpegVersion } from "./hardware.ts";
import { hashFile, mediaFacts, readMedia } from "./probe.ts";
import { ffmpeg, python, run } from "./process.ts";
import { runPython } from "./python-worker.ts";
import { writeOutput } from "./video.ts";
import { getDefaultWhisperClient } from "./whisper-client.ts";

const maxDuration = 300;
const maxLocalBytes = 1024 ** 3;
const maxDownloadBytes = 300 * 1024 ** 2;
const extensions: Record<string, ReferenceUploadMime> = {
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".m4v": "video/x-m4v",
};

export class ReferenceError extends Error {
  constructor(public readonly code: string, message: string, public readonly retryable = false) {
    super(message);
    this.name = "StyleReferenceError";
  }
}

export function referenceMime(fileName: string) {
  return extensions[extname(fileName).toLowerCase()];
}

export function referenceDirectory(workspaceDir: string, referenceId: string) {
  return join(workspaceDir, "references", StyleReferenceId.parse(referenceId));
}

export function referenceSourcePath(workspaceDir: string, referenceId: string, fileName: string) {
  const extension = extname(fileName).toLowerCase();
  if (!extensions[extension]) throw new ReferenceError("unsupported_media", "Usa un vídeo MP4, MOV, WebM o M4V.");
  return join(referenceDirectory(workspaceDir, referenceId), "source" + extension);
}

export async function stageReferenceFile(workspaceDir: string, id: string, path: string, signal?: AbortSignal) {
  const out = referenceSourcePath(workspaceDir, id, path);
  const info = await stat(path);
  if (!info.isFile() || !info.size || info.size > maxLocalBytes) {
    throw new ReferenceError("reference_limit", "Usa un vídeo de referencia de hasta 1 GiB.");
  }
  signal?.throwIfAborted();
  await mkdir(dirname(out), { recursive: true });
  await writeOutput(out, async (draft) => {
    await copyFile(path, draft);
    signal?.throwIfAborted();
    if ((await stat(draft)).size !== info.size) {
      throw new ReferenceError("reference_changed", "El archivo cambió mientras se copiaba al espacio de trabajo.");
    }
  });
  const [sha256, copy] = await Promise.all([hashFile(out), stat(out)]);
  return { kind: "upload" as const, fileName: basename(path), sha256, sizeBytes: copy.size };
}

export async function downloadReferenceUpload(url: string, destination: string, sizeBytes: number, sha256: string, signal: AbortSignal) {
  await mkdir(dirname(destination), { recursive: true });
  await writeOutput(destination, async (draft) => {
    const response = await fetch(url, { signal, redirect: "error" }).catch(() => undefined);
    if (!response?.ok || !response.body) {
      await response?.body?.cancel();
      throw new ReferenceError("reference_download", "No se pudo descargar el vídeo subido.", true);
    }
    const hash = createHash("sha256");
    let size = 0;
    const mismatch = () => new ReferenceError("reference_changed", "El vídeo subido no coincide con su tamaño o SHA-256.");
    const measure = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        if (size > sizeBytes) return done(mismatch());
        hash.update(chunk);
        done(null, chunk);
      },
    });
    await pipeline(response.body, measure, createWriteStream(draft, { flags: "wx" }), { signal });
    if (size !== sizeBytes || hash.digest("hex") !== sha256) throw mismatch();
  });
}

async function downloadLink(url: string, dir: string, signal: AbortSignal) {
  const link = publicReferenceLink(url);
  if (!link) throw new ReferenceError("reference_url", "Introduce un enlace HTTPS a un vídeo público de una plataforma compatible.");
  const output = join(dir, "download.mp4");
  if (await stat(output).then(({ size }) => size > 0 && size <= maxDownloadBytes, () => false)) return output;
  const staged = join(dir, "download.pending.mp4");
  await rm(staged, { force: true });
  const sizeLimit = new AbortController();
  const cap = setInterval(() => { void stat(staged).then(({ size }) => { if (size > maxDownloadBytes) sizeLimit.abort(); }, () => undefined); }, 200).unref();
  try {
    await run(python(), ["-B", "-m", "yt_dlp", "--ignore-config", "--no-playlist", "--no-cache-dir",
      "--no-cookies", "--no-cookies-from-browser", "--no-netrc", "--no-plugin-dirs", "--no-part", "--no-progress", "--no-remote-components",
      "--no-exec", "--no-exec-before-download", "--no-write-info-json", "--no-write-thumbnail",
      "--socket-timeout", "20", "--retries", "0", "--max-filesize", String(maxDownloadBytes),
      "--match-filters", "duration <=? 300 & !is_live",
      "-f", "b[ext=mp4][height<=1080]/b[ext=mp4]", "-o", basename(staged), "--", link.url],
    { cwd: dir, signal: AbortSignal.any([signal, sizeLimit.signal]), timeoutMs: 180_000 });
    const { size } = await stat(staged);
    if (size && size <= maxDownloadBytes) {
      await rename(staged, output);
      return output;
    }
  } catch (error) {
    signal.throwIfAborted();
    if (/No module named yt_dlp/i.test(String(error))) {
      throw new ReferenceError("reference_downloader_missing", "Instala yt-dlp en el Python del trabajador para analizar enlaces.", true);
    }
    if (/log.?in|sign.?in|cookies|private video|authentication/i.test(String(error))) {
      throw new ReferenceError("reference_login_required", "El sitio exige iniciar sesión o el vídeo es privado. Sube una copia que tengas permiso de usar.");
    }
  } finally {
    clearInterval(cap);
    await rm(staged, { force: true });
  }
  if (sizeLimit.signal.aborted) throw new ReferenceError("reference_limit", "La descarga supera 300 MiB. Usa un fragmento más corto.");
  throw new ReferenceError("reference_download", "No se pudo descargar el vídeo público. Comprueba el enlace o sube el archivo.");
}

async function inspect(input: string, options: { signal: AbortSignal; keyframesDir?: string }) {
  const { signal, keyframesDir } = options;
  const facts = mediaFacts(await readMedia(input, signal, extname(input).toLowerCase() === ".webm" ? "matroska" : "mov").catch(() => {
    signal.throwIfAborted();
    throw new ReferenceError("invalid_reference", "No se pudo abrir el vídeo de referencia.");
  }));
  const { durationSec, width, height, fps } = facts;
  if (!facts.videoCodec || !durationSec || durationSec > maxDuration || !fps || !width || !height ||
      width * height > 40_000_000 || durationSec * fps > 36_000) {
    throw new ReferenceError("reference_limit", "Se necesita un vídeo de hasta 5 minutos y 36.000 fotogramas.");
  }
  const parsed = JSON.parse(await runPython(["reference", input, keyframesDir ?? dirname(input), String(durationSec),
    "--ffmpeg", ffmpeg, ...(facts.hdr ? ["--hdr"] : []),
    ...(facts.hasAudio ? ["--audio"] : []), ...(keyframesDir ? ["--keyframes"] : [])],
  { signal, timeoutMs: 540_000 }).catch((error: unknown) => {
    signal.throwIfAborted();
    const retryable = /exceeded its time limit|No module named numpy|ENOENT/i.test(String(error));
    throw new ReferenceError("reference_analysis",
      "No se pudieron medir los fotogramas y el audio. Comprueba que FFmpeg y numpy estén instalados y que el vídeo pueda reproducirse.", retryable);
  }));
  const metrics = ReferenceMetrics.parse({ ...parsed.metrics, probe: { durationSec, width, height, fps, aspect: width / height,
    rotation: facts.rotation, hdr: Boolean(facts.hdr) } });
  return { metrics, frames: parsed.keyframes as unknown, hasAudio: facts.hasAudio };
}

/** Measures the rendered file with the same units as the reference. */
export async function measureStyleVideo(path: string, dir: string, signal?: AbortSignal) {
  const staging = await mkdtemp(join(dir, ".style-qa-"));
  try {
    // Use a private cwd for signalstats, even when the asset's directory is read-only.
    const options = { signal: signal ?? AbortSignal.timeout(180_000) };
    const facts = mediaFacts(await readMedia(path, options.signal));
    if (!facts.durationSec || facts.durationSec > maxDuration) throw new Error("Duración fuera del límite de análisis.");
    const result = JSON.parse(await runPython(["reference", path, staging, String(facts.durationSec), "--ffmpeg", ffmpeg,
      ...(facts.hasAudio ? ["--audio"] : [])], { ...options, timeoutMs: 180_000 }));
    return ReferenceMetrics.parse({ ...result.metrics, probe: { durationSec: facts.durationSec } });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function sheet(dir: string, names: string[], signal: AbortSignal) {
  if (!names.length) throw new ReferenceError("reference_frames", "Faltan fotogramas de la referencia.");
  const width = 156;
  const height = 172;
  const columns = Math.min(names.length, 12);
  const tiles = [];
  for (const [index, name] of names.entries()) {
    signal.throwIfAborted();
    const input = await sharp(join(dir, name)).resize(width, height, { fit: "contain", background: "#151515" }).jpeg().toBuffer();
    tiles.push({ input, left: index % columns * width, top: Math.floor(index / columns) * height });
  }
  await sharp({ create: { width: width * columns, height: height * Math.ceil(names.length / columns), channels: 3,
    background: "#151515" } }).composite(tiles).jpeg({ quality: 81 }).toFile(join(dir, "contact.jpg"));
}

async function cachedAnalysis(workspaceDir: string, sourceId: string, key: string, signal: AbortSignal) {
  const dir = join(referenceDirectory(workspaceDir, sourceId), key);
  const localPath = (name: string) => ["references", sourceId, key, name].join("/");
  const raw = await readFile(join(dir, "metrics.json"), "utf8").then(JSON.parse).catch(() => undefined);
  const parsed = ReferenceAnalysisResult.safeParse(raw);
  if (!parsed.success) return;
  const result = parsed.data;
  if (result.contactSheetPath !== localPath("contact.jpg")) return;
  const names = result.keyframes.map(({ path }) => basename(path));
  if (names.some((name, index) => !/^frame-\d{3}\.jpg$/.test(name) || result.keyframes[index]!.path !== localPath(name))) return;
  const files = [...names, "contact.jpg"];
  for (const name of files) {
    signal.throwIfAborted();
    if (!await lstat(join(dir, name)).then((info) => info.isFile() && info.size > 0, () => false)) return;
  }
  return { dir, result, files };
}

export async function analyzeReference(workspaceDir: string, data: unknown, options: {
  signal?: AbortSignal; onProgress?: ProgressFn; fetchUpload?: (destination: string, signal: AbortSignal) => Promise<void>;
} = {}): Promise<ReferenceAnalysisResult> {
  const { referenceId, source, transcriptModel } = AnalyzeReferenceInput.parse(data);
  const signal = AbortSignal.any([AbortSignal.timeout(15 * 60_000), ...(options.signal ? [options.signal] : [])]);
  const dir = referenceDirectory(workspaceDir, referenceId);
  await mkdir(dir, { recursive: true });
  let input: string;
  let downloadedAt: string | undefined;
  if (source.kind === "link") {
    options.onProgress?.(.05, "Descargando la referencia pública");
    input = await downloadLink(source.url, dir, signal);
    downloadedAt = new Date((await stat(input)).mtime).toISOString();
  } else {
    input = referenceSourcePath(workspaceDir, referenceId, source.fileName);
    if (!await verifyFileDigest(input, source) && options.fetchUpload) {
      options.onProgress?.(.05, "Descargando el vídeo subido");
      await options.fetchUpload(input, signal);
    }
    if (!await verifyFileDigest(input, source)) {
      throw new ReferenceError("reference_changed", "Falta la copia del vídeo o cambió su SHA-256.");
    }
  }

  const digest = source.kind === "upload" ? source.sha256 : await hashFile(input);
  const key = cacheKey({ op: "reference-6", sha256: digest, ffmpeg: await getFfmpegVersion(),
    model: transcriptModel ?? "large-v3" });
  const derived = join(dir, key);
  const toRelative = (file: string) => relative(workspaceDir, join(derived, file)).split(sep).join("/");
  if (!derivativeCacheDisabled()) {
    const current = await cachedAnalysis(workspaceDir, referenceId, key, signal);
    if (current) return current.result;
    // Keep an independent copy per reference, including when a sibling supplied the measurements.
    const siblings = await readdir(dirname(dir), { withFileTypes: true });
    for (const sibling of siblings) {
      if (sibling.name === referenceId || !sibling.isDirectory() || !StyleReferenceId.safeParse(sibling.name).success) continue;
      const cached = await cachedAnalysis(workspaceDir, sibling.name, key, signal);
      if (!cached) continue;
      const staging = await mkdtemp(join(dir, ".analysis-"));
      try {
        for (const file of cached.files) {
          signal.throwIfAborted();
          await copyFile(join(cached.dir, file), join(staging, file));
        }
        const result = { ...cached.result, downloadedAt, contactSheetPath: toRelative("contact.jpg"),
          keyframes: cached.result.keyframes.map((frame) => ({ ...frame, path: toRelative(basename(frame.path)) })) };
        await writeFile(join(staging, "metrics.json"), JSON.stringify(result));
        signal.throwIfAborted();
        await rm(derived, { recursive: true, force: true });
        await rename(staging, derived);
        options.onProgress?.(1, "Análisis recuperado del mismo vídeo");
        return result;
      } finally {
        await rm(staging, { recursive: true, force: true });
      }
    }
  }

  const staging = await mkdtemp(join(dir, ".analysis-"));
  try {
    options.onProgress?.(.20, "Midiendo todos los fotogramas y el audio");
    const { metrics, frames, hasAudio } = await inspect(input, { signal, keyframesDir: staging });
    if (hasAudio) {
      options.onProgress?.(.72, "Transcribiendo con Whisper local");
      const speech = await getDefaultWhisperClient().transcribe({ input, assetId: newId("asset"), model: transcriptModel,
        device: process.env.MOS_WHISPER_DEVICE || undefined }, { signal })
        .then((result) => Transcript.parse(result)).catch(() => {
          signal.throwIfAborted();
          throw new ReferenceError("reference_transcription", "No se pudo transcribir el audio con Whisper local. Revisa la instalación y vuelve a intentar.", true);
        });
      metrics.audio = { ...metrics.audio, beatTimesSec: metrics.audio?.beatTimesSec ?? [],
        language: speech.words.length ? speech.language : undefined, transcript: speech.segments.map(({ text }) => text.trim()).join(" ").slice(0, 24_000),
        wordsPerMinute: (speech.words.length * 60) / metrics.probe.durationSec! };
      if (speech.words[0] && metrics.hook) metrics.hook.firstSpeechSec = speech.words[0].start;
    }
    const names = (await readdir(staging)).filter((file) => /^frame-\d{3}\.jpg$/.test(file)).sort();
    await sheet(staging, names, signal);
    const result = ReferenceAnalysisResult.parse({ metrics,
      keyframes: (frames as Record<string, unknown>[]).map((frame, i) => ({ ...frame, path: toRelative(names[i] ?? "") })),
      contactSheetPath: toRelative("contact.jpg"), downloadedAt });
    if (names.length !== result.keyframes.length) throw new ReferenceError("reference_frames", "Faltan fotogramas de la referencia.");
    await writeFile(join(staging, "metrics.json"), JSON.stringify(result));
    await rm(join(staging, "signals.txt"), { force: true });
    await rm(join(staging, "loudness.txt"), { force: true });
    signal.throwIfAborted();
    await rm(derived, { recursive: true, force: true });
    await rename(staging, derived);
    options.onProgress?.(1, "Fotogramas listos para inspección");
    return result;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
