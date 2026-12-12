import type { BlurMask, EditPlan } from "@mos/schemas";
import { colorParams } from "./video.ts";

const EPS = 0.001;
const ENABLE_EPS = 0.0005;

interface ResolvedKeyframe {
  t: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function evenClamp(value: number, min: number, max: number): number {
  const maxEven = 2 * Math.floor(max / 2);
  const minEven = Math.min(maxEven, Math.max(2, 2 * Math.ceil(min / 2)));
  return clamp(2 * Math.round(value / 2), minEven, maxEven);
}

function resolveKeyframes(mask: BlurMask): ResolvedKeyframe[] {
  if (mask.keyframes && mask.keyframes.length > 0) {
    return mask.keyframes.map((kf) => ({
      t: kf.t,
      x: kf.x,
      y: kf.y,
      w: kf.w ?? mask.w!,
      h: kf.h ?? mask.h!,
    }));
  }
  return [{ t: mask.start, x: mask.x!, y: mask.y!, w: mask.w!, h: mask.h! }];
}

function formatNum(value: number): string {
  const rounded = Math.round(value * 10_000) / 10_000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/**
 * Builds an FFmpeg piecewise-linear expression over `t` for a sorted list of
 * `(t, value)` points, clamped to `[0, maxValue]`.
 */
export function piecewiseLinearExpr(points: Array<{ t: number; v: number }>, maxValue: number): string {
  if (points.length === 1) {
    return formatNum(clamp(points[0]!.v, 0, maxValue));
  }
  const last = points[points.length - 1]!;
  let expr = formatNum(last.v);
  for (let i = points.length - 2; i >= 0; i--) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const dt = b.t - a.t;
    const dv = b.v - a.v;
    const segment = dv === 0 || dt <= 0
      ? formatNum(a.v)
      : `${formatNum(a.v)}+(${formatNum(dv)})*(t-${formatNum(a.t)})/${formatNum(dt)}`;
    expr = `if(lte(t,${formatNum(b.t)}),${segment},${expr})`;
  }
  const first = points[0]!;
  expr = `if(lte(t,${formatNum(first.t)}),${formatNum(first.v)},${expr})`;
  return `clip(${expr},0,${formatNum(maxValue)})`;
}

export function validateBlurMasks(plan: EditPlan, contentDuration: number): string[] {
  const errors: string[] = [];
  for (const [index, mask] of plan.blurMasks.entries()) {
    const prefix = "Máscara de difuminado " + (index + 1) + ": ";
    if (mask.end <= mask.start || mask.end > contentDuration + EPS) {
      errors.push(prefix + "el intervalo debe tener duración positiva y quedar dentro del contenido (" + contentDuration.toFixed(2) + " s).");
    }
    const keyframes = resolveKeyframes(mask);
    for (const [kfIndex, kf] of keyframes.entries()) {
      if (kf.t < mask.start - EPS || kf.t > mask.end + EPS) {
        errors.push(prefix + "el keyframe " + (kfIndex + 1) + " queda fuera del rango [" + mask.start + ", " + mask.end + "].");
      }
      if (kf.x + kf.w > 1 + EPS || kf.y + kf.h > 1 + EPS) {
        errors.push(prefix + "la región del keyframe " + (kfIndex + 1) + " rebasa el fotograma.");
      }
    }
  }
  return errors;
}

/**
 * Generates FFmpeg filtergraph stages that apply regional time-bounded Gaussian
 * blur or mosaic pixelation masks with smooth piecewise-linear keyframe tracking.
 * Operates on the already-cropped output canvas before subtitles and closing card.
 */
export function buildBlurMaskFilters(
  masks: BlurMask[],
  inputLabel: string,
  outputLabel: string,
  size: { width: number; height: number },
): string[] {
  if (masks.length === 0) return [];
  const scale = Math.min(size.width, size.height) / 1080;
  const stages: string[] = [];
  let current = inputLabel;

  for (const [index, mask] of masks.entries()) {
    const kfs = resolveKeyframes(mask);
    const maxW = Math.max(...kfs.map((k) => k.w));
    const maxH = Math.max(...kfs.map((k) => k.h));
    const patchW = evenClamp(maxW * size.width, 4, size.width);
    const patchH = evenClamp(maxH * size.height, 4, size.height);
    const maxX = Math.max(0, size.width - patchW);
    const maxY = Math.max(0, size.height - patchH);

    const xPoints = kfs.map((k) => ({
      t: k.t,
      v: clamp(Math.round((k.x + k.w / 2) * size.width - patchW / 2), 0, maxX),
    }));
    const yPoints = kfs.map((k) => ({
      t: k.t,
      v: clamp(Math.round((k.y + k.h / 2) * size.height - patchH / 2), 0, maxY),
    }));

    const xExpr = piecewiseLinearExpr(xPoints, maxX);
    const yExpr = piecewiseLinearExpr(yPoints, maxY);
    const startBound = formatNum(mask.start - ENABLE_EPS);
    const endBound = formatNum(mask.end - ENABLE_EPS);
    const enableExpr = `gte(t,${startBound})*lt(t,${endBound})`;

    const baseLabel = `mb${index}`;
    const srcLabel = `ms${index}`;
    const patchLabel = `mp${index}`;
    const nextLabel = index === masks.length - 1 ? outputLabel : `mo${index}`;

    stages.push(`[${current}]split[${baseLabel}][${srcLabel}]`);

    const patchFilters: string[] = [
      `crop=w=${patchW}:h=${patchH}:x='${xExpr}':y='${yExpr}'`,
    ];
    if (mask.mode === "pixelate") {
      const block = Math.max(4, Math.round((mask.strength / 40) * 18 * scale));
      const downW = Math.max(2, Math.round(patchW / block));
      const downH = Math.max(2, Math.round(patchH / block));
      patchFilters.push(
        `scale=${downW}:${downH}:flags=area`,
        `scale=${patchW}:${patchH}:flags=neighbor`,
      );
    } else {
      const sigma = Math.max(2, (mask.strength / 40) * 20 * scale);
      const feather = Math.max(2, Math.min(Math.floor(Math.min(patchW, patchH) / 5), Math.round(16 * scale)));
      patchFilters.push(
        `gblur=sigma=${sigma.toFixed(2)}:steps=2:enable='${enableExpr}'`,
        "format=yuva420p",
        `geq=lum='p(X,Y)':cb='p(X,Y)':cr='p(X,Y)':a='255*min(1,min(min(X,W-1-X),min(Y,H-1-Y))/${feather})':enable='${enableExpr}'`,
      );
    }

    stages.push(`[${srcLabel}]${patchFilters.join(",")}[${patchLabel}]`);
    stages.push(
      `[${baseLabel}][${patchLabel}]overlay=x='${xExpr}':y='${yExpr}':enable='${enableExpr}':format=auto,format=yuv420p,${colorParams}[${nextLabel}]`,
    );
    current = nextLabel;
  }

  return stages;
}
