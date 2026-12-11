import { z } from "zod";

export const SOCIAL_LINK_KEYS = [
  "instagram",
  "tiktok",
  "youtube",
  "facebook",
  "x",
  "linkedin",
  "googleBusiness",
  "website",
] as const;

export type SocialLinkKey = (typeof SOCIAL_LINK_KEYS)[number];

const HANDLE_RE = /^[a-zA-Z0-9._-]{1,100}$/;
const BARE_DOMAIN_RE = /^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(?::\d{1,5})?(?:[/?#].*)?$/;

function parseSafeHttpUrl(raw: string): URL | undefined {
  if (/[\s\\<>]/u.test(raw)) return undefined;
  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) {
    if (!BARE_DOMAIN_RE.test(candidate)) return undefined;
    candidate = `https://${candidate}`;
  }
  const parsed = URL.parse(candidate);
  if (!parsed) return undefined;
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined;
  if (parsed.username || parsed.password) return undefined;
  if (!parsed.hostname || !parsed.hostname.includes(".")) return undefined;
  return parsed;
}

function cleanCanonicalUrl(url: URL): string {
  url.hash = "";
  if (url.pathname.length > 1) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }
  const href = url.href;
  return url.pathname === "/" && !url.search ? href.replace(/\/$/, "") : href;
}

/**
 * Validates and normalizes a business social link or website.
 * Accepts either a full HTTP(S) URL or a `@handle` / username for social networks.
 * Returns `undefined` for blank inputs and `null` when invalid.
 */
export function normalizeSocialLink(network: SocialLinkKey, raw: string | undefined): string | undefined | null {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 300 || /[\s\\<>]/u.test(trimmed)) return null;

  // Reject dangerous schemes explicitly
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:/i.test(trimmed)) {
    return null;
  }

  if (network === "website" || network === "googleBusiness") {
    const parsed = parseSafeHttpUrl(trimmed);
    return parsed ? cleanCanonicalUrl(parsed) : null;
  }

  // If it looks like a URL or domain, validate as URL
  if (/^https?:\/\//i.test(trimmed) || BARE_DOMAIN_RE.test(trimmed)) {
    const parsed = parseSafeHttpUrl(trimmed);
    if (!parsed) return null;
    return cleanCanonicalUrl(parsed);
  }

  // Otherwise treat as @username or username
  const stripped = trimmed.replace(/^@+/, "");
  if (!HANDLE_RE.test(stripped) || /^\.+$/.test(stripped)) return null;

  switch (network) {
    case "instagram":
      return `https://instagram.com/${stripped}`;
    case "tiktok":
      return `https://tiktok.com/@${stripped}`;
    case "youtube":
      if (/^UC[a-zA-Z0-9_-]{20,}$/.test(stripped)) {
        return `https://youtube.com/channel/${stripped}`;
      }
      return `https://youtube.com/@${stripped}`;
    case "facebook":
      return `https://facebook.com/${stripped}`;
    case "x":
      return `https://x.com/${stripped}`;
    case "linkedin":
      return `https://linkedin.com/company/${stripped}`;
  }
}

/** Extracts a clean handle or short domain label for UI display. */
export function formatSocialLinkDisplay(network: SocialLinkKey, value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  const parsed = parseSafeHttpUrl(value.trim());
  if (!parsed) return value.trim();
  if (network === "website" || network === "googleBusiness") {
    const host = parsed.hostname.replace(/^www\./i, "");
    const path = parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : "";
    return `${host}${path}`;
  }
  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length === 0) return parsed.hostname.replace(/^www\./i, "");
  if (network === "youtube" && segments[0]?.startsWith("@")) return segments[0];
  if (network === "youtube" && segments[0] === "channel" && segments[1]) return segments[1];
  if (network === "tiktok") {
    const seg = segments[0]!;
    return seg.startsWith("@") ? seg : `@${seg}`;
  }
  if (network === "linkedin" && (segments[0] === "company" || segments[0] === "in") && segments[1]) {
    return `${segments[0]}/${segments[1]}`;
  }
  const handle = segments[0]!.replace(/^@+/, "");
  return `@${handle}`;
}

function socialLinkField(network: SocialLinkKey) {
  return z.preprocess(
    (value) => {
      if (value === undefined || value === null) return undefined;
      if (typeof value !== "string") return value;
      const trimmed = value.trim();
      return trimmed === "" ? undefined : trimmed;
    },
    z
      .string()
      .transform((val, ctx) => {
        const normalized = normalizeSocialLink(network, val);
        if (normalized === null) {
          ctx.addIssue({
            code: "custom",
            message: `Enlace o usuario de ${network} no válido. Usa una URL https:// o un @usuario.`,
          });
          return z.NEVER;
        }
        return normalized;
      })
      .optional(),
  );
}

export const SocialLinks = z
  .object({
    instagram: socialLinkField("instagram"),
    tiktok: socialLinkField("tiktok"),
    youtube: socialLinkField("youtube"),
    facebook: socialLinkField("facebook"),
    x: socialLinkField("x"),
    linkedin: socialLinkField("linkedin"),
    googleBusiness: socialLinkField("googleBusiness"),
    website: socialLinkField("website"),
  })
  .strict();

export type SocialLinks = z.output<typeof SocialLinks>;
export type SocialLinksInput = z.input<typeof SocialLinks>;
