export const locales = ["es", "en"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "es";

export const LOCALE_COOKIE = "mos_locale";
export const LOCALE_HEADER = "x-mos-locale";

export function isLocale(value: string | null | undefined): value is Locale {
  return value === "es" || value === "en";
}

export function getOtherLocale(locale: Locale): Locale {
  return locale === "es" ? "en" : "es";
}

/**
 * Parses an HTTP Accept-Language header and returns the highest-priority
 * supported locale ("es" or "en"), or null if neither is requested.
 */
export function detectPreferredLocale(acceptLanguage: string | null | undefined): Locale | null {
  if (!acceptLanguage) return null;

  const candidates: Array<{ locale: Locale; q: number; order: number }> = [];
  const parts = acceptLanguage.split(",");

  for (let index = 0; index < parts.length; index += 1) {
    const rawPart = parts[index]?.trim();
    if (!rawPart) continue;

    const segments = rawPart.split(";").map((segment) => segment.trim());
    const tag = segments[0]?.toLowerCase() ?? "";
    if (!tag || tag === "*") continue;

    const base = tag.split("-")[0];
    if (!isLocale(base)) continue;

    let q = 1;
    for (let i = 1; i < segments.length; i += 1) {
      const param = segments[i];
      if (!param || !param.toLowerCase().startsWith("q=")) continue;
      const parsed = Number.parseFloat(param.slice(2));
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
        q = parsed;
      } else {
        q = 0;
      }
    }

    if (q <= 0) continue;
    candidates.push({ locale: base, q, order: index });
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => (b.q !== a.q ? b.q - a.q : a.order - b.order));
  return candidates[0]?.locale ?? null;
}

export function localeFromPathname(pathname: string): Locale {
  if (pathname === "/en" || pathname.startsWith("/en/")) {
    return "en";
  }
  return "es";
}
