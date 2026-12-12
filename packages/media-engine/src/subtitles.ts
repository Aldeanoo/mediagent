import { SubtitleSafeZone, type EditPlan, type MediaAsset, type RenderContext, type Transcript } from "@mos/schemas";
import { clipFrames, contentFrames, durationSec } from "./timeline.ts";

type Word = Transcript["words"][number];
const align = { bottom: 2, middle: 5, top: 8 } as const;

export const SAFE_ZONE_REF_WIDTH = 1080;
export const SAFE_ZONE_REF_HEIGHT = 1920;

export function resolveSubtitleSafeZone(plan: EditPlan, ctx: RenderContext): SubtitleSafeZone {
  return SubtitleSafeZone.parse({
    ...ctx.editing.subtitles.safeZone,
    ...plan.subtitles.safeZone,
  });
}

export function subtitleSafeMargins(
  plan: EditPlan,
  ctx: RenderContext,
  size: { width: number; height: number },
) {
  const safeZone = resolveSubtitleSafeZone(plan, ctx);
  const scaleX = size.width / SAFE_ZONE_REF_WIDTH;
  const scaleY = size.height / SAFE_ZONE_REF_HEIGHT;
  const sizePx = plan.subtitles.sizePx ?? ctx.editing.subtitles.sizePx ?? Math.round(Math.min(size.width, size.height) * 0.085);
  const outline = Math.max(2, Math.round(sizePx * 0.067));
  const shadow = 1;

  const minBottomPx = Math.ceil(safeZone.bottomPx * scaleY);
  const minTopPx = Math.ceil(safeZone.topPx * scaleY);
  const minLeftPx = Math.ceil(safeZone.leftPx * scaleX);
  const minRightPx = Math.ceil(safeZone.rightPx * scaleX);

  const clearanceBottom = safeZone.bottomPx > 0 ? outline + shadow + Math.ceil(12 * scaleY) : 0;
  const clearanceTop = safeZone.topPx > 0 ? outline + shadow + Math.ceil(8 * scaleY) : 0;
  const maxVerticalMargin = Math.floor(size.height * 0.48);

  const marginBottom = Math.min(maxVerticalMargin, minBottomPx + clearanceBottom);
  const marginTop = Math.min(maxVerticalMargin, minTopPx + clearanceTop);
  const marginL = Math.max(Math.round(size.width * 0.08), minLeftPx);
  const marginR = Math.max(Math.round(size.width * 0.08), minRightPx);

  const subtitleMarginV = plan.subtitles.position === "top"
    ? marginTop
    : plan.subtitles.position === "bottom"
      ? marginBottom
      : Math.max(marginBottom, marginTop);

  return {
    safeZone,
    sizePx,
    outline,
    shadow,
    minBottomPx,
    minTopPx,
    minLeftPx,
    minRightPx,
    marginBottom,
    marginTop,
    marginL,
    marginR,
    subtitleMarginV,
    overlayTopMarginV: marginTop,
    overlayBottomMarginV: marginBottom,
  };
}

export const assTime = (seconds: number): string => {
  const cs = Math.max(0, Math.round(seconds * 100));
  const pad = (value: number) => String(value).padStart(2, "0");
  return Math.floor(cs / 360_000) + ":" + pad(Math.floor(cs / 6000) % 60) + ":" +
    pad(Math.floor(cs / 100) % 60) + "." + pad(cs % 100);
};

function escapeText(text: string): string {
  return text.replace(/\\/g, "\\\u200B").replace(/[{}]/g, "\\$&")
    .replace(/\r\n?|\n/g, "\\N").replace(/[\x00-\x08\x0B-\x1F]/g, "");
}

function assColor(hex: string): string {
  if (!/^#[a-f\d]{6}$/i.test(hex)) throw new Error("activeWordColor debe tener el formato #RRGGBB.");
  return "&H" + hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3) + "&";
}

function chunkWords(words: Word[], maxChars: number) {
  const groups: Word[][] = [];
  let group: Word[] = [];
  let length = 0;
  for (const word of words) {
    if (group.length > 0 && (group.length >= 7 || length + word.text.length > maxChars ||
      word.start - group[group.length - 1]!.end > 0.55 || /[.!?…]$/u.test(group[group.length - 1]!.text))) {
      groups.push(group);
      group = [];
      length = 0;
    }
    group.push(word);
    length += word.text.length + 1;
  }
  if (group.length) groups.push(group);
  return groups;
}

export async function buildAss(
  plan: EditPlan, ctx: RenderContext, assets: Map<string, MediaAsset>,
  size: { width: number; height: number },
): Promise<string | undefined> {
  const margins = subtitleSafeMargins(plan, ctx, size);
  const events: string[] = [];
  // ASS has centisecond precision. Rounding up can leave a caption on the first frame of the card.
  const subtitleEnd = Math.floor(contentFrames(plan) * 100 / plan.fps) / 100;
  const dialogue = (layer: number, style: string, start: number, end: number, text: string, marginV = 0) => {
    const stop = style === "Subtitles" && plan.closingCard.enabled ? Math.min(end, subtitleEnd) : end;
    if (stop > start && assTime(stop) !== assTime(start)) events.push(
      "Dialogue: " + [layer, assTime(start), assTime(stop), style, "", 0, 0, marginV, "", text].join(","),
    );
  };
  const total = durationSec(plan);
  for (const overlay of plan.overlays) {
    const overlayMarginV = overlay.position === "bottom" ? margins.overlayBottomMarginV : 0;
    dialogue(1, "Overlay", overlay.start, Math.min(total, overlay.end),
      "{\\an" + align[overlay.position] + "}" + escapeText(overlay.text), overlayMarginV);
  }

  const sizePx = margins.sizePx;
  const textCase = plan.subtitles.textCase ?? ctx.editing.subtitles.textCase;
  if (plan.subtitles.enabled) {
    const highlight = assColor(plan.subtitles.activeWordColor);
    const usableWidth = Math.max(size.width * 0.5, size.width - margins.marginL - margins.marginR);
    const maxChars = Math.max(12, Math.floor(usableWidth * 1.85 / sizePx));
    const transcripts = new Map<string, Transcript>();
    let offset = 0;
    for (const clip of plan.clips) {
      ctx.signal?.throwIfAborted();
      const length = clipFrames(clip, plan.fps) / plan.fps;
      if (clip.keepAudio && assets.get(clip.assetId)?.probe.hasAudio) {
        const transcript = transcripts.get(clip.assetId) ?? await ctx.getTranscript(clip.assetId);
        if (!transcript) throw new Error("Falta la transcripción del recurso " + clip.assetId);
        const languageCode = (language: string) => language.toLowerCase().split(/[-_]/)[0];
        if (plan.subtitles.language && languageCode(transcript.language) !== languageCode(plan.subtitles.language)) {
          throw new Error("El idioma de la transcripción no coincide para " + clip.assetId);
        }
        transcripts.set(clip.assetId, transcript);
        const words = transcript.words
          .filter((word) => word.end > clip.start && word.start < clip.end && word.end > word.start && word.text.trim())
          .map((word) => ({
            ...word, text: word.text.trim(),
            start: offset + Math.min(length, Math.max(0, (word.start - clip.start) / clip.speed)),
            end: offset + Math.min(length, (Math.min(word.end, clip.end) - clip.start) / clip.speed),
          }))
          .filter(({ start, end }) => end > start)
          .sort((a, b) => a.start - b.start);
        const groups = chunkWords(words, maxChars);
        for (const [groupIndex, group] of groups.entries()) {
          const start = group[0]!.start;
          const end = Math.min(Math.max(...group.map((word) => word.end)), groups[groupIndex + 1]?.[0]?.start ?? Infinity);
          const line = (active?: number) => group.map((word, index) => {
            const text = escapeText(textCase === "upper" ? word.text.toLocaleUpperCase() : textCase === "lower" ? word.text.toLocaleLowerCase() : word.text);
            const space = index > 0 && !/^['’.,!?;:…]/u.test(word.text) && !/['’]$/u.test(group[index - 1]!.text) ? " " : "";
            return space + (index === active ? "{\\1c" + highlight + "}" + text + "{\\1c}" : text);
          }).join("");
          if (plan.subtitles.style === "static") {
            dialogue(0, "Subtitles", start, end, line());
            continue;
          }
          let cursor = start;
          for (const [index, word] of group.entries()) {
            if (word.start >= end) break;
            const nextStart = Math.min(end, group[index + 1]?.start ?? end);
            if (word.start > cursor) dialogue(0, "Subtitles", cursor, word.start, line());
            const highlightEnd = Math.min(word.end, nextStart);
            dialogue(0, "Subtitles", word.start, highlightEnd, line(index));
            cursor = Math.max(cursor, highlightEnd);
          }
        }
      }
      offset += length;
    }
  }
  if (!events.length) return;
  const font = (ctx.editing.subtitles.font ?? "Arial").replace(/[,\r\n]/g, "").trim() || "Arial";
  const subtitleFont = plan.subtitles.font?.replace(/[,\r\n]/g, "").trim() || font;
  const subtitleColor = plan.subtitles.textColor ? assColor(plan.subtitles.textColor) : "&H00FFFFFF";
  const style = (name: string, fontSize: number, position: number, marginV: number, isSubtitle = false) => [
    name, isSubtitle ? subtitleFont : font, fontSize, isSubtitle ? subtitleColor : "&H00FFFFFF",
    "&H00FFFFFF", "&H00151515", "&H90000000",
    isSubtitle && plan.subtitles.bold === false ? 0 : -1, 0, 0, 0, 100, 100, 0, 0, 1, Math.max(2, Math.round(fontSize * 0.067)), margins.shadow,
    position, margins.marginL, margins.marginR, marginV, 1,
  ].join(",");
  return [
    "[Script Info]", "ScriptType: v4.00+", "PlayResX: " + size.width, "PlayResY: " + size.height,
    "WrapStyle: 0", "ScaledBorderAndShadow: yes", "", "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: " + style("Subtitles", sizePx, align[plan.subtitles.position], margins.subtitleMarginV, true),
    "Style: " + style("Overlay", Math.round(sizePx * 1.1), 8, margins.overlayTopMarginV),
    "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events, "",
  ].join("\n");
}

export function verifyAssSafeZone(
  ass: string,
  plan: EditPlan,
  ctx: RenderContext,
  size: { width: number; height: number },
): { passed: boolean; detail: string } {
  const margins = subtitleSafeMargins(plan, ctx, size);
  const styles = new Map<string, { alignment: number; marginL: number; marginR: number; marginV: number }>();
  let playResX: number | undefined;
  let playResY: number | undefined;
  const issues: string[] = [];

  for (const rawLine of ass.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("PlayResX:")) playResX = Number(line.slice(9).trim());
    if (line.startsWith("PlayResY:")) playResY = Number(line.slice(9).trim());
    if (line.startsWith("Style:")) {
      const fields = line.slice(6).split(",").map((f) => f.trim());
      if (fields.length >= 22) {
        styles.set(fields[0]!, {
          alignment: Number(fields[18]),
          marginL: Number(fields[19]),
          marginR: Number(fields[20]),
          marginV: Number(fields[21]),
        });
      }
    }
  }

  if (playResX !== size.width || playResY !== size.height) {
    issues.push(`PlayRes ${playResX}×${playResY} no coincide con ${size.width}×${size.height}`);
  }

  const subStyle = styles.get("Subtitles");
  if (plan.subtitles.enabled) {
    if (!subStyle) {
      issues.push("Falta el estilo Subtitles en el ASS");
    } else {
      if (subStyle.marginL < margins.minLeftPx) issues.push(`MarginL=${subStyle.marginL} < ${margins.minLeftPx} px`);
      if (subStyle.marginR < margins.minRightPx) issues.push(`MarginR=${subStyle.marginR} < ${margins.minRightPx} px`);
      if (plan.subtitles.position === "bottom" && subStyle.marginV < margins.minBottomPx) {
        issues.push(`Subtítulos MarginV=${subStyle.marginV} px invade la franja inferior de ${margins.minBottomPx} px`);
      }
      if (plan.subtitles.position === "top" && subStyle.marginV < margins.minTopPx) {
        issues.push(`Subtítulos MarginV=${subStyle.marginV} px invade la franja superior de ${margins.minTopPx} px`);
      }
    }
  }

  const ovStyle = styles.get("Overlay");
  if (plan.overlays.length > 0 && ovStyle) {
    for (const rawLine of ass.split(/\r?\n/)) {
      if (!rawLine.startsWith("Dialogue:")) continue;
      const fields = rawLine.split(",");
      if (fields[3] !== "Overlay") continue;
      const evMarginV = Number(fields[7]) || ovStyle.marginV;
      const text = fields.slice(9).join(",");
      const anMatch = /\\an([1-9])/.exec(text);
      const alignment = anMatch ? Number(anMatch[1]) : ovStyle.alignment;
      if (alignment <= 3 && evMarginV < margins.minBottomPx) {
        issues.push(`Overlay inferior MarginV=${evMarginV} px < ${margins.minBottomPx} px`);
      } else if (alignment >= 7 && evMarginV < margins.minTopPx) {
        issues.push(`Overlay superior MarginV=${evMarginV} px < ${margins.minTopPx} px`);
      }
    }
  }

  if (issues.length > 0) {
    return { passed: false, detail: issues.join("; ") };
  }
  return {
    passed: true,
    detail: `Subtitles MarginV=${subStyle?.marginV ?? "-"} px (mín. inferior ${margins.minBottomPx} px, superior ${margins.minTopPx} px; ref 1080×1920: ${margins.safeZone.bottomPx}/${margins.safeZone.topPx} px), MarginL=${subStyle?.marginL ?? "-"} px, MarginR=${subStyle?.marginR ?? "-"} px en ${size.width}×${size.height}.`,
  };
}
