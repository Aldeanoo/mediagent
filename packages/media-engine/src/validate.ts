import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { EditPlan, type MediaAsset, type MediaEngine, type MediaProbe, type RenderContext } from "@mos/schemas";
import { validateBlurMasks } from "./blur-masks.ts";
import { mediaFacts, readMedia, requireAbsolute, videoStream } from "./probe.ts";
import { aspects, contentFrames, durationSec } from "./timeline.ts";
import { inside, original } from "./video.ts";

export class EnginePlanError extends Error {
  constructor(public readonly errors: string[]) {
    super("El plan de edición no es válido:\n" + errors.join("\n"));
    this.name = "EnginePlanError";
  }
}

type ClosingCard = { path: string; probe: MediaProbe; hasAlpha: boolean; videoDecoder?: string };
const webmAlphaDecoders: Record<string, string> = { vp8: "libvpx", vp9: "libvpx-vp9" };

type InspectedPlan =
  | { ok: false; errors: string[] }
  | { ok: true; plan: EditPlan; assets: Map<string, MediaAsset>; music?: string; closing?: ClosingCard };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function inspectFile(path: string, signal?: AbortSignal) {
  requireAbsolute(path);
  if (!(await stat(path)).isFile()) throw new Error("La ruta no es un archivo: " + path);
  return readMedia(path, signal);
}

export async function inspectPlan(input: EditPlan, ctx: RenderContext): Promise<InspectedPlan> {
  ctx.signal?.throwIfAborted();
  const parsed = EditPlan.safeParse(input);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((issue) => issue.path.join(".") + ": " + issue.message) };
  }
  const plan = parsed.data;
  const errors: string[] = [];
  const assets = new Map<string, MediaAsset>();
  const load = async <T>(label: string, fn: () => T | Promise<T>): Promise<T | undefined> => {
    try {
      return await fn();
    } catch (error) {
      ctx.signal?.throwIfAborted();
      errors.push(label + ": " + errorText(error));
    }
  };
  await load("Directorio de revisión", () => inside(ctx.workspaceDir, join(ctx.outDir, "preview.mp4")));
  if (plan.subtitles.enabled && !/^#[0-9a-f]{6}$/i.test(plan.subtitles.activeWordColor)) {
    errors.push("El color de la palabra activa debe tener el formato #RRGGBB.");
  }

  const ids = [...new Set(plan.clips.map(({ assetId }) => assetId))];
  const [results, music, closing] = await Promise.all([
    Promise.all(ids.map((id) => load("Recurso " + id, async () => {
      const asset = await ctx.getAsset(id);
      if (asset.id !== id || !["video", "live-photo-motion"].includes(asset.kind)) {
        throw new Error("Se requiere el original de un recurso de vídeo.");
      }
      const probe = mediaFacts(await inspectFile(original(asset), ctx.signal));
      if (!probe.videoCodec || !probe.durationSec || !probe.width || !probe.height) {
        throw new Error("El archivo requiere una pista de vídeo con dimensiones y duración válidas.");
      }
      return { ...asset, probe };
    }))),
    plan.music && load("Música", async () => {
      const path = ctx.musicPath ?? (plan.music!.source === "local" ? resolve(ctx.workspaceDir, plan.music!.trackRef) : undefined);
      if (!path) throw new Error("Falta el archivo local de la pista seleccionada.");
      if (!ctx.musicPath) inside(ctx.workspaceDir, path);
      if (!mediaFacts(await inspectFile(path, ctx.signal)).hasAudio) throw new Error("La pista no contiene audio.");
      return path;
    }),
    plan.closingCard.enabled ? load("Tarjeta de cierre", async () => {
      const path = ctx.closingCardPath;
      if (!path) throw new Error("Falta el archivo de la tarjeta.");
      const data = await inspectFile(path, ctx.signal);
      const probe = mediaFacts(data);
      if (!probe.videoCodec || !probe.width || !probe.height) throw new Error("Se requiere una imagen o un vídeo.");
      const video = videoStream(data);
      const taggedAlpha = Object.entries(video?.tags ?? {}).some(([tag, value]) => tag.toLowerCase() === "alpha_mode" && value === "1");
      const hasAlpha = taggedAlpha || /^(rgba|bgra|argb|abgr|yuva|gbrap|ya8|ya16|pal8|ayuv|vuya)/u.test(video?.pix_fmt ?? "");
      // FFmpeg's native VP8/VP9 decoders omit the WebM alpha plane.
      const videoDecoder = taggedAlpha ? webmAlphaDecoders[probe.videoCodec] : undefined;
      return { path, probe, hasAlpha, videoDecoder };
    }) : undefined,
  ]);
  for (const asset of results) if (asset) assets.set(asset.id, asset);
  const [aw, ah] = aspects[plan.format];
  for (const [index, clip] of plan.clips.entries()) {
    const prefix = "Clip " + (index + 1) + " (" + clip.assetId + "): ";
    const asset = assets.get(clip.assetId);
    if (asset && clip.end > asset.probe.durationSec! + 0.001) {
      errors.push(prefix + "el final supera la duración real de " + asset.probe.durationSec + " s.");
    }
    const crop = clip.crop;
    if (typeof crop === "string") continue;
    if (crop.x + crop.w > 1 + Number.EPSILON || crop.y + crop.h > 1 + Number.EPSILON) {
      errors.push(prefix + "el recorte rebasa el fotograma.");
    }
    if (asset) {
      const width = 2 * Math.floor(asset.probe.width! * crop.w / 2);
      const height = 2 * Math.floor(asset.probe.height! * crop.h / 2);
      if (Math.min(width, height * aw / ah) < 2 || Math.min(height, width * ah / aw) < 2) {
        errors.push(prefix + "el recorte es demasiado pequeño para el formato.");
      }
    }
  }

  const duration = durationSec(plan);
  if (!Number.isSafeInteger(contentFrames(plan)) || !Number.isFinite(duration)) {
    errors.push("La duración del montaje supera el rango admitido.");
  }
  for (const [index, overlay] of plan.overlays.entries()) {
    if (overlay.end <= overlay.start || overlay.end > duration + 0.001) {
      errors.push("Texto " + (index + 1) + ": el intervalo debe tener duración positiva y quedar dentro del montaje.");
    }
  }
  if (plan.blurMasks.length > 0) {
    errors.push(...validateBlurMasks(plan, contentFrames(plan) / plan.fps));
  }
  ctx.signal?.throwIfAborted();
  return errors.length ? { ok: false, errors } : { ok: true, plan, assets, music, closing };
}

export const validatePlan: MediaEngine["validatePlan"] = async (plan, ctx) => {
  const inspected = await inspectPlan(plan, ctx);
  return inspected.ok ? { ok: true, estimatedDurationSec: durationSec(inspected.plan) } : inspected;
};
