import type { EditPlan, MediaAsset, RenderContext, Transcript } from "@mos/schemas";
import { clipFrames, contentFrames, durationSec } from "./timeline.ts";

type Word = Transcript["words"][number];
const align = { bottom: 2, middle: 5, top: 8 } as const;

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
  const events: string[] = [];
  // ASS has centisecond precision. Rounding up can leave a caption on the first frame of the card.
  const subtitleEnd = Math.floor(contentFrames(plan) * 100 / plan.fps) / 100;
  const dialogue = (layer: number, style: string, start: number, end: number, text: string) => {
    const stop = style === "Subtitles" && plan.closingCard.enabled ? Math.min(end, subtitleEnd) : end;
    if (stop > start && assTime(stop) !== assTime(start)) events.push(
      "Dialogue: " + [layer, assTime(start), assTime(stop), style, "", 0, 0, 0, "", text].join(","),
    );
  };
  const total = durationSec(plan);
  for (const overlay of plan.overlays) {
    dialogue(1, "Overlay", overlay.start, Math.min(total, overlay.end),
      "{\\an" + align[overlay.position] + "}" + escapeText(overlay.text));
  }

  const sizePx = ctx.editing.subtitles.sizePx ?? Math.round(Math.min(size.width, size.height) * 0.085);
  if (plan.subtitles.enabled) {
    const highlight = assColor(plan.subtitles.activeWordColor);
    const maxChars = Math.max(12, Math.floor(size.width * 1.6 / sizePx));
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
            const text = escapeText(word.text);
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
  const style = (name: string, fontSize: number, position: number, marginV: number) => [
    name, font, fontSize, "&H00FFFFFF", "&H00FFFFFF", "&H00151515", "&H90000000",
    -1, 0, 0, 0, 100, 100, 0, 0, 1, Math.max(2, Math.round(fontSize * 0.067)), 1,
    position, Math.round(size.width * 0.08), Math.round(size.width * 0.08), marginV, 1,
  ].join(",");
  return [
    "[Script Info]", "ScriptType: v4.00+", "PlayResX: " + size.width, "PlayResY: " + size.height,
    "WrapStyle: 0", "ScaledBorderAndShadow: yes", "", "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: " + style("Subtitles", sizePx, align[plan.subtitles.position], Math.round(size.height * 0.12)),
    "Style: " + style("Overlay", Math.round(sizePx * 1.1), 8, Math.round(size.height * 0.1)),
    "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events, "",
  ].join("\n");
}
