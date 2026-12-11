export interface SearchMatchSegment {
  text: string;
  match: boolean;
}

export function normalizeForSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j++) {
    if (haystack[j] === needle[i]) i++;
  }
  return i === needle.length;
}

export function scoreTextMatch(rawQuery: string, rawText: string | undefined, weight = 1): number {
  const queryNorm = normalizeForSearch(rawQuery);
  if (!queryNorm || !rawText) return 0;
  const textNorm = normalizeForSearch(rawText);
  if (!textNorm) return 0;
  const tokens = queryNorm.split(" ").filter(Boolean);
  if (textNorm === queryNorm) return 100 * weight;
  if (textNorm.startsWith(queryNorm)) return 88 * weight;
  if (textNorm.includes(` ${queryNorm}`)) return 78 * weight;
  if (textNorm.includes(queryNorm)) return 66 * weight;
  if (tokens.length > 1 && tokens.every((t) => textNorm.includes(t))) return 52 * weight;
  if (tokens.length > 0 && tokens.every((t) => t.length >= 2 && isSubsequence(t, textNorm))) return 28 * weight;
  if (queryNorm.length >= 3 && isSubsequence(queryNorm, textNorm)) return 20 * weight;
  return 0;
}

/**
 * Accent-insensitive substring highlighter that preserves original diacritics & casing.
 */
export function highlightSegments(text: string, rawQuery: string): SearchMatchSegment[] {
  const queryNorm = normalizeForSearch(rawQuery);
  if (!queryNorm || !text) return [{ text, match: false }];

  // Build normalized character array mapped back to original UTF-16 code-unit indices.
  const normChars: string[] = [];
  const origStart: number[] = [];
  const origEnd: number[] = [];

  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    const nextIdx = i + ch.length;
    const stripped = ch
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase();
    for (const c of stripped) {
      normChars.push(c);
      origStart.push(i);
      origEnd.push(nextIdx);
    }
    i = nextIdx;
  }

  const normStr = normChars.join("");
  const tokens = [queryNorm, ...queryNorm.split(" ").filter((t) => t.length >= 2)];
  const ranges: Array<[number, number]> = [];

  for (const token of tokens) {
    let pos = 0;
    while (pos < normStr.length) {
      const idx = normStr.indexOf(token, pos);
      if (idx < 0) break;
      const s = origStart[idx];
      const e = origEnd[idx + token.length - 1];
      if (s !== undefined && e !== undefined) {
        ranges.push([s, e]);
      }
      pos = idx + token.length;
    }
    if (ranges.length > 0 && token === queryNorm) break;
  }

  if (ranges.length === 0) return [{ text, match: false }];
  ranges.sort((a, b) => a[0] - b[0]);

  const merged: Array<[number, number]> = [];
  for (const [s, e] of ranges) {
    const prev = merged.at(-1);
    if (prev && s <= prev[1]) {
      prev[1] = Math.max(prev[1], e);
    } else {
      merged.push([s, e]);
    }
  }

  const out: SearchMatchSegment[] = [];
  let cursor = 0;
  for (const [s, e] of merged) {
    if (s > cursor) out.push({ text: text.slice(cursor, s), match: false });
    out.push({ text: text.slice(s, e), match: true });
    cursor = e;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor), match: false });
  return out;
}

export interface RecentSearchEntry {
  id: string;
  kind: string;
  title: string;
  subtitle?: string;
  href: string;
}

const RECENTS_KEY = "mos_search_recents_v1";

export function readRecentSearches(businessId: string | null): RecentSearchEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, RecentSearchEntry[]>;
    return parsed[businessId ?? "global"] ?? [];
  } catch {
    return [];
  }
}

export function saveRecentSearch(businessId: string | null, entry: RecentSearchEntry): RecentSearchEntry[] {
  const key = businessId ?? "global";
  const current = readRecentSearches(businessId).filter(
    (item) => !(item.kind === entry.kind && item.id === entry.id)
  );
  const next = [entry, ...current].slice(0, 5);
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(RECENTS_KEY);
      const parsed = raw ? (JSON.parse(raw) as Record<string, RecentSearchEntry[]>) : {};
      parsed[key] = next;
      window.localStorage.setItem(RECENTS_KEY, JSON.stringify(parsed));
    } catch {
      // Ignore storage quota errors.
    }
  }
  return next;
}
