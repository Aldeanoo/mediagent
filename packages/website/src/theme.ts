import type { Brand, Business } from "@mos/schemas";
import type { BrandTheme, ThemeArchetype } from "./types.ts";

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Hsl {
  h: number;
  s: number;
  l: number;
}

const HEX_RE = /^#?([0-9a-fA-F]{6})$/;

export function normalizeHex(hex: string): string | null {
  const m = HEX_RE.exec(hex.trim());
  if (!m?.[1]) return null;
  return `#${m[1].toUpperCase()}`;
}

export function hexToRgb(hex: string): Rgb {
  const clean = normalizeHex(hex) ?? "#2E2A24";
  const n = Number.parseInt(clean.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, weightB));
  return rgbToHex({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  });
}

/** WCAG 2.1 relative luminance (0 = black, 1 = white). */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG 2.1 contrast ratio between two hex colors (1..21). */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

/** Darken or lighten `fg` toward `target` until it meets `minRatio` contrast on `bg`. */
export function ensureContrast(fg: string, bg: string, minRatio: number): string {
  if (contrastRatio(fg, bg) >= minRatio) return fg;
  const target = relativeLuminance(bg) > 0.5 ? "#141210" : "#FFFFFF";
  for (let step = 1; step <= 20; step++) {
    const candidate = mixHex(fg, target, step / 20);
    if (contrastRatio(candidate, bg) >= minRatio) return candidate;
  }
  return target;
}

export function detectArchetype(brand: Pick<Brand, "tone">, business: Pick<Business, "sector" | "offering">): ThemeArchetype {
  const haystack = `${brand.tone ?? ""} ${business.sector ?? ""} ${business.offering ?? ""}`.toLowerCase();
  if (/(urbano|street|fitness|gym|deporte|música|musica|festival|joven|vibrante|burger|taco|barber)/.test(haystack)) {
    return "bold";
  }
  if (/(modern|minimal|estudio|arquitect|clínic|clinic|tech|consultor|agencia|diseño|diseno|software|dental|abogad)/.test(haystack)) {
    return "modern";
  }
  return "artisan";
}

interface FontPairing {
  heading: string;
  body: string;
  headingFallback: string;
  bodyFallback: string;
}

const DEFAULT_FONTS: Record<ThemeArchetype, FontPairing> = {
  artisan: {
    heading: "Fraunces",
    body: "Plus Jakarta Sans",
    headingFallback: "Georgia, 'Times New Roman', serif",
    bodyFallback: "system-ui, -apple-system, 'Segoe UI', sans-serif",
  },
  modern: {
    heading: "Syne",
    body: "DM Sans",
    headingFallback: "system-ui, -apple-system, 'Segoe UI', sans-serif",
    bodyFallback: "system-ui, -apple-system, 'Segoe UI', sans-serif",
  },
  bold: {
    heading: "Bricolage Grotesque",
    body: "Work Sans",
    headingFallback: "system-ui, -apple-system, 'Segoe UI', sans-serif",
    bodyFallback: "system-ui, -apple-system, 'Segoe UI', sans-serif",
  },
};

const SERIF_HINTS = /(fraunces|playfair|lora|merriweather|cormorant|editorial|libre baskerville|newsreader|crimson|garamond|serif|bodoni|bitter|spectral)/i;

function sanitizeFontName(name: string | undefined): string | undefined {
  if (!name) return undefined;
  const cleaned = name.replace(/["'<>;&]/g, "").trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

export function buildGoogleFontsUrl(heading: string, body: string): string {
  const encodeFamily = (family: string, weights: string) =>
    `family=${encodeURIComponent(family).replace(/%20/g, "+")}:wght@${weights}`;

  const families: string[] = [];
  if (heading.toLowerCase() === body.toLowerCase()) {
    families.push(encodeFamily(heading, "400;500;600;700"));
  } else {
    families.push(encodeFamily(heading, "500;600;700"));
    families.push(encodeFamily(body, "400;500;600;700"));
  }
  return `https://fonts.googleapis.com/css2?${families.join("&")}&display=swap`;
}

const ARCHETYPE_DEFAULTS: Record<ThemeArchetype, { primary: string; canvas: string; ink: string }> = {
  artisan: { primary: "#B3261E", canvas: "#F6EFE4", ink: "#2B2520" },
  modern: { primary: "#1D4ED8", canvas: "#F7F8FA", ink: "#14181F" },
  bold: { primary: "#C83214", canvas: "#F5F2EB", ink: "#191716" },
};

const ARCHETYPE_RADII: Record<ThemeArchetype, BrandTheme["radii"]> = {
  artisan: { sm: "4px", md: "10px", lg: "18px", pill: "999px" },
  modern: { sm: "2px", md: "6px", lg: "10px", pill: "999px" },
  bold: { sm: "4px", md: "8px", lg: "14px", pill: "999px" },
};

/**
 * Derive an accessible, brand-faithful visual theme from `brand` + `business`.
 * Guarantees WCAG AA/AAA text contrast even when raw brand hexes are tricky.
 */
export function deriveBrandTheme(
  brand: Pick<Brand, "colors" | "fonts" | "tone">,
  business: Pick<Business, "sector" | "offering">,
  overrideArchetype?: ThemeArchetype,
): BrandTheme {
  const archetype = overrideArchetype ?? detectArchetype(brand, business);
  const fallback = ARCHETYPE_DEFAULTS[archetype];

  const validColors = (brand.colors ?? [])
    .map(normalizeHex)
    .filter((c): c is string => c !== null);

  const analyzed = validColors.map((hex) => ({
    hex,
    lum: relativeLuminance(hex),
    hsl: rgbToHsl(hexToRgb(hex)),
  }));

  // 1. Canvas: lightest light color (lum > 0.68), or synthesized warm/cool tint
  const lightCandidate = [...analyzed]
    .filter((c) => c.lum > 0.68)
    .sort((a, b) => b.lum - a.lum)[0];

  // 2. Ink: darkest color (lum < 0.16), or archetype ink
  const darkCandidate = [...analyzed]
    .filter((c) => c.lum < 0.16)
    .sort((a, b) => a.lum - b.lum)[0];

  // 3. Primary: highest-chroma color that is not the light canvas or near-black ink
  const primaryCandidate = [...analyzed]
    .filter((c) => c.hex !== lightCandidate?.hex && c.hex !== darkCandidate?.hex)
    .sort((a, b) => b.hsl.s - a.hsl.s)[0]
    ?? [...analyzed].sort((a, b) => b.hsl.s - a.hsl.s)[0];

  const rawPrimary = primaryCandidate?.hex ?? fallback.primary;
  const rawCanvas = lightCandidate?.hex ?? mixHex("#FFFFFF", rawPrimary, archetype === "artisan" ? 0.06 : 0.03);
  const rawInk = darkCandidate?.hex ?? fallback.ink;

  const canvas = rawCanvas;
  const ink = ensureContrast(rawInk, canvas, 8.5);
  const surface = mixHex(canvas, "#FFFFFF", 0.55);
  const surfaceAlt = mixHex(canvas, ink, 0.06);
  const border = mixHex(canvas, ink, 0.18);
  const muted = ensureContrast(mixHex(ink, canvas, 0.34), canvas, 4.8);

  const primary = rawPrimary;
  const primaryDark = mixHex(primary, "#000000", 0.22);
  const primarySoft = mixHex(canvas, primary, 0.12);
  const primaryText = ensureContrast(primary, canvas, 4.6);

  const whiteContrast = contrastRatio("#FFFFFF", primary);
  const inkContrast = contrastRatio(ink, primary);
  const onPrimary = whiteContrast >= inkContrast
    ? (whiteContrast >= 4.5 ? "#FFFFFF" : ensureContrast("#FFFFFF", primaryDark, 4.5))
    : ensureContrast(ink, primary, 4.5);

  const darkBg = relativeLuminance(rawInk) < 0.12 ? rawInk : mixHex(rawInk, "#0E0D0C", 0.45);
  const darkSurface = mixHex(darkBg, "#FFFFFF", 0.06);
  const onDark = ensureContrast(canvas, darkBg, 8.0);
  const onDarkMuted = ensureContrast(mixHex(canvas, darkBg, 0.28), darkBg, 4.8);

  const defaultPairing = DEFAULT_FONTS[archetype];
  const headingFont = sanitizeFontName(brand.fonts?.heading) ?? defaultPairing.heading;
  const bodyFont = sanitizeFontName(brand.fonts?.body) ?? defaultPairing.body;

  const headingFallback = SERIF_HINTS.test(headingFont)
    ? "Georgia, 'Times New Roman', serif"
    : "system-ui, -apple-system, 'Segoe UI', sans-serif";
  const bodyFallback = SERIF_HINTS.test(bodyFont)
    ? "Georgia, 'Times New Roman', serif"
    : "system-ui, -apple-system, 'Segoe UI', sans-serif";

  return {
    archetype,
    colors: {
      primary,
      primaryDark,
      primarySoft,
      primaryText,
      onPrimary,
      canvas,
      surface,
      surfaceAlt,
      ink,
      muted,
      border,
      darkBg,
      darkSurface,
      onDark,
      onDarkMuted,
    },
    fonts: {
      heading: headingFont,
      body: bodyFont,
      headingFallback,
      bodyFallback,
      googleFontsUrl: buildGoogleFontsUrl(headingFont, bodyFont),
    },
    radii: ARCHETYPE_RADII[archetype],
  };
}

export function renderThemeCss(theme: BrandTheme): string {
  const { colors, fonts, radii } = theme;
  return `/* Generated by @mos/website from brand.json — do not edit manually */
:root {
  --color-primary: ${colors.primary};
  --color-primary-dark: ${colors.primaryDark};
  --color-primary-soft: ${colors.primarySoft};
  --color-primary-text: ${colors.primaryText};
  --color-on-primary: ${colors.onPrimary};
  --color-canvas: ${colors.canvas};
  --color-surface: ${colors.surface};
  --color-surface-alt: ${colors.surfaceAlt};
  --color-ink: ${colors.ink};
  --color-muted: ${colors.muted};
  --color-border: ${colors.border};
  --color-dark-bg: ${colors.darkBg};
  --color-dark-surface: ${colors.darkSurface};
  --color-on-dark: ${colors.onDark};
  --color-on-dark-muted: ${colors.onDarkMuted};

  --font-heading: "${fonts.heading}", ${fonts.headingFallback};
  --font-body: "${fonts.body}", ${fonts.bodyFallback};

  --radius-sm: ${radii.sm};
  --radius-md: ${radii.md};
  --radius-lg: ${radii.lg};
  --radius-pill: ${radii.pill};
}
`;
}
