import type { ContentItem } from "@mos/schemas";

function normalizeTitle(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Best-effort deterministic match between an external social post title/caption
 * and an existing ContentItem in Content Studio. Never fabricates matches.
 */
export function matchContentId(
  title: string,
  contents: readonly ContentItem[] | undefined,
): string | undefined {
  if (!contents?.length) return undefined;
  const target = normalizeTitle(title);
  if (target.length < 4) return undefined;

  for (const item of contents) {
    const normalizedItemTitle = normalizeTitle(item.title);
    if (normalizedItemTitle.length >= 4 && (target === normalizedItemTitle || target.includes(normalizedItemTitle) || normalizedItemTitle.includes(target))) {
      return item.id;
    }
    const normalizedCaption = normalizeTitle(item.copy.caption);
    if (normalizedCaption.length >= 10 && (target === normalizedCaption || target.includes(normalizedCaption) || normalizedCaption.includes(target))) {
      return item.id;
    }
  }
  return undefined;
}
