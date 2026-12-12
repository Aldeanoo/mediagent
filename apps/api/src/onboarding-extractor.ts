import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { normalizeSocialLink, type SocialLinkKey } from "@mos/schemas";

export interface ExtractedPageData {
  url: string;
  finalUrl: string;
  title?: string;
  lang?: string;
  description?: string;
  siteName?: string;
  businessName?: string;
  sector?: string;
  address?: string;
  city?: string;
  region?: string;
  country?: string;
  postalCode?: string;
  phone?: string;
  email?: string;
  hours?: string;
  website?: string;
  priceRange?: string;
  cuisine?: string[];
  servicesOrProducts: string[];
  socialLinks: Partial<Record<SocialLinkKey, string>>;
  colors: string[];
  jsonLdTypes: string[];
  plainTextExcerpt: string;
  extractedFields: string[];
  isGoogleBusiness: boolean;
}

export interface SafeFetchOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  allowPrivateHosts?: boolean;
  userAgent?: string;
  signal?: AbortSignal;
}

const DEFAULT_USER_AGENT = "MarketingOSBot/1.0 (+https://marketing-os.local/onboarding-research)";
const DEFAULT_TIMEOUT_MS = 7_500;
const DEFAULT_MAX_BYTES = 512 * 1024;
const ROBOTS_MAX_BYTES = 64 * 1024;
const ROBOTS_TTL_MS = 10 * 60_000;

interface RobotsRules {
  fetchedAt: number;
  allow: string[];
  disallow: string[];
}

const robotsCache = new Map<string, RobotsRules>();

export function clearRobotsCache(): void {
  robotsCache.clear();
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.replace(/^::ffff:/i, "").toLowerCase();
  const kind = isIP(normalized);
  if (kind === 4) {
    const parts = normalized.split(".").map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b !== undefined && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && parts[2] === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a !== undefined && a >= 224) return true;
    return false;
  }
  if (kind === 6) {
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
    if (/^fe[89ab]/i.test(normalized)) return true;
    if (normalized.startsWith("ff")) return true;
    return false;
  }
  return true;
}

export async function assertSafePublicUrl(rawUrl: string, allowPrivateHosts = false): Promise<URL> {
  const parsed = URL.parse(rawUrl);
  if (!parsed) throw new Error("URL no válida.");
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Solo se permiten enlaces http:// o https://.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("No se permiten credenciales en el enlace.");
  }
  const host = parsed.hostname.toLowerCase();
  if (!host) throw new Error("El enlace no contiene un host válido.");
  if (!allowPrivateHosts) {
    if (
      host === "localhost"
      || host.endsWith(".localhost")
      || host.endsWith(".local")
      || host.endsWith(".internal")
      || host.endsWith(".arpa")
      || !host.includes(".")
    ) {
      throw new Error("No se permiten direcciones locales o privadas.");
    }
    if (isIP(host)) {
      if (isPrivateOrReservedIp(host)) throw new Error("No se permiten direcciones IP privadas.");
      return parsed;
    }
    const records = await lookup(host, { all: true });
    if (!records.length || records.some(({ address }) => isPrivateOrReservedIp(address))) {
      throw new Error("El dominio resuelve a una dirección privada o no permitida.");
    }
  }
  return parsed;
}

export function parseRobotsTxt(content: string, botName = "marketingosbot"): { allow: string[]; disallow: string[] } {
  const lines = content.split(/\r?\n/);
  const specific = { allow: [] as string[], disallow: [] as string[] };
  const wildcard = { allow: [] as string[], disallow: [] as string[] };
  let targets: Array<{ allow: string[]; disallow: string[] }> = [];
  let sawRule = false;

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const directive = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (directive === "user-agent") {
      if (sawRule) {
        targets = [];
        sawRule = false;
      }
      const agent = value.toLowerCase();
      if (agent === botName || agent.startsWith(botName)) targets.push(specific);
      else if (agent === "*") targets.push(wildcard);
    } else if (directive === "disallow" || directive === "allow") {
      sawRule = true;
      if (!value) continue;
      for (const target of targets) {
        target[directive].push(value);
      }
    }
  }

  return specific.allow.length || specific.disallow.length ? specific : wildcard;
}

function matchesRobotsPattern(pathWithQuery: string, pattern: string): boolean {
  if (!pattern) return false;
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\\\$$/, "$");
  return new RegExp("^" + escaped).test(pathWithQuery);
}

export function isPathAllowedByRules(pathWithQuery: string, rules: { allow: string[]; disallow: string[] }): boolean {
  let longestAllow = -1;
  let longestDisallow = -1;
  for (const pattern of rules.allow) {
    if (matchesRobotsPattern(pathWithQuery, pattern)) longestAllow = Math.max(longestAllow, pattern.length);
  }
  for (const pattern of rules.disallow) {
    if (matchesRobotsPattern(pathWithQuery, pattern)) longestDisallow = Math.max(longestDisallow, pattern.length);
  }
  if (longestDisallow < 0) return true;
  return longestAllow >= longestDisallow;
}

export async function isAllowedByRobots(url: URL, options: SafeFetchOptions = {}): Promise<boolean> {
  const origin = url.origin;
  const now = Date.now();
  const cached = robotsCache.get(origin);
  const pathWithQuery = url.pathname + url.search;
  if (cached && now - cached.fetchedAt < ROBOTS_TTL_MS) {
    return isPathAllowedByRules(pathWithQuery, cached);
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const robotsUrl = new URL("/robots.txt", origin);
    const timeout = AbortSignal.timeout(Math.min(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, 3_500));
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const res = await fetchImpl(robotsUrl.href, {
      headers: { "User-Agent": options.userAgent ?? DEFAULT_USER_AGENT, Accept: "text/plain,*/*" },
      redirect: "follow",
      signal,
    });
    if (!res.ok) {
      const empty = { fetchedAt: now, allow: [], disallow: [] };
      robotsCache.set(origin, empty);
      return true;
    }
    const text = await readResponseTextBounded(res, ROBOTS_MAX_BYTES);
    const rules = { fetchedAt: now, ...parseRobotsTxt(text) };
    robotsCache.set(origin, rules);
    return isPathAllowedByRules(pathWithQuery, rules);
  } catch {
    return true;
  }
}

export async function readResponseTextBounded(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return (await response.text()).slice(0, maxBytes);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - total;
      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      chunks.push(slice);
      total += slice.byteLength;
      if (total >= maxBytes) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(combined);
}

export function isGoogleBusinessUrl(rawUrl: string): boolean {
  const parsed = URL.parse(rawUrl);
  if (!parsed) return false;
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();
  return (
    host === "maps.app.goo.gl"
    || host === "g.page"
    || host === "share.google"
    || (host === "goo.gl" && path.startsWith("/maps"))
    || ((host === "google.com" || host.endsWith(".google.com") || host.endsWith(".google.es"))
      && (path.startsWith("/maps") || parsed.searchParams.has("cid") || host.startsWith("maps.")))
  );
}

export function parseGoogleMapsUrl(rawUrl: string): {
  placeName?: string;
  query?: string;
  coordinates?: { lat: number; lng: number };
} {
  const parsed = URL.parse(rawUrl);
  if (!parsed) return {};
  const result: { placeName?: string; query?: string; coordinates?: { lat: number; lng: number } } = {};

  const placeMatch = parsed.pathname.match(/\/maps\/place\/([^/]+)/i);
  if (placeMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(placeMatch[1].replace(/\+/g, " ")).trim();
      if (decoded && decoded.length < 200) result.placeName = decoded;
    } catch {
      // Ignore malformed URI segment
    }
  }

  const queryParam = parsed.searchParams.get("q") || parsed.searchParams.get("query");
  if (queryParam && !/^-?\d+\.\d+,-?\d+\.\d+$/.test(queryParam.trim())) {
    result.query = queryParam.trim().slice(0, 200);
    if (!result.placeName) result.placeName = result.query;
  }

  const coordMatch = parsed.href.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (coordMatch?.[1] && coordMatch[2]) {
    const lat = Number(coordMatch[1]);
    const lng = Number(coordMatch[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) result.coordinates = { lat, lng };
  }

  return result;
}

export interface FetchPageResult {
  status: "ok" | "blocked_robots" | "timeout" | "error";
  finalUrl: string;
  html?: string;
  contentType?: string;
  error?: string;
}

export async function fetchPublicPage(rawUrl: string, options: SafeFetchOptions = {}): Promise<FetchPageResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const allowPrivateHosts = options.allowPrivateHosts ?? false;
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;

  let currentUrl: URL;
  try {
    currentUrl = await assertSafePublicUrl(rawUrl, allowPrivateHosts);
  } catch (err) {
    return { status: "error", finalUrl: rawUrl, error: err instanceof Error ? err.message : "URL no válida" };
  }

  const googleLink = isGoogleBusinessUrl(currentUrl.href);

  // Respect robots.txt for standard websites (skip only initial shortener redirect check until resolved)
  const isShortRedirect = currentUrl.hostname === "maps.app.goo.gl" || currentUrl.hostname === "goo.gl" || currentUrl.hostname === "g.page";
  if (!isShortRedirect && !googleLink) {
    const allowed = await isAllowedByRobots(currentUrl, options);
    if (!allowed) {
      return { status: "blocked_robots", finalUrl: currentUrl.href };
    }
  }

  try {
    let hops = 0;
    while (hops <= 4) {
      const timeout = AbortSignal.timeout(timeoutMs);
      const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
      const res = await fetchImpl(currentUrl.href, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": userAgent,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "es-ES,es;q=0.9,en;q=0.7",
        },
        signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) return { status: "error", finalUrl: currentUrl.href, error: "Redirección sin destino" };
        const nextUrl = new URL(location, currentUrl);
        currentUrl = await assertSafePublicUrl(nextUrl.href, allowPrivateHosts);
        if (!isGoogleBusinessUrl(currentUrl.href)) {
          const allowed = await isAllowedByRobots(currentUrl, options);
          if (!allowed) return { status: "blocked_robots", finalUrl: currentUrl.href };
        }
        hops += 1;
        continue;
      }

      if (!res.ok) {
        return { status: "error", finalUrl: currentUrl.href, error: `HTTP ${res.status}` };
      }

      const contentType = res.headers.get("content-type") ?? "";
      if (contentType && !/html|xml|json|text\/plain/i.test(contentType)) {
        return { status: "error", finalUrl: currentUrl.href, error: "Tipo de contenido no soportado" };
      }

      const html = await readResponseTextBounded(res, maxBytes);
      return { status: "ok", finalUrl: currentUrl.href, html, contentType };
    }
    return { status: "error", finalUrl: currentUrl.href, error: "Demasiadas redirecciones" };
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      status: isTimeout ? "timeout" : "error",
      finalUrl: currentUrl.href,
      error: err instanceof Error ? err.message : "Error de red",
    };
  }
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : "";
    });
}

function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = decodeHtmlEntities(value).replace(/\s+/g, " ").trim();
  return normalized || undefined;
}

function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(tag)) !== null) {
    const key = match[1]?.toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? "";
    if (key) attrs[key] = decodeHtmlEntities(val).trim();
  }
  return attrs;
}

const DAY_LABELS_ES: Record<string, string> = {
  monday: "Lun",
  tuesday: "Mar",
  wednesday: "Mié",
  thursday: "Jue",
  friday: "Vie",
  saturday: "Sáb",
  sunday: "Dom",
  mo: "Lun",
  tu: "Mar",
  we: "Mié",
  th: "Jue",
  fr: "Vie",
  sa: "Sáb",
  su: "Dom",
};

function formatDayName(raw: string): string {
  const token = raw.replace(/^https?:\/\/schema\.org\//i, "").trim().toLowerCase();
  return DAY_LABELS_ES[token] ?? raw;
}

function formatOpeningHoursSpec(spec: unknown): string[] {
  const lines: string[] = [];
  for (const item of toArray(spec)) {
    if (typeof item === "string") {
      const cleaned = cleanText(item);
      if (cleaned) lines.push(cleaned);
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const days = toArray(record.dayOfWeek)
      .map((d) => (typeof d === "string" ? formatDayName(d) : ""))
      .filter(Boolean);
    const opens = cleanText(record.opens);
    const closes = cleanText(record.closes);
    if (days.length && opens && closes) {
      lines.push(`${days.join(", ")} ${opens}–${closes}`);
    } else if (opens && closes) {
      lines.push(`${opens}–${closes}`);
    }
  }
  return lines;
}

function normalizeHexColor(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [r, g, b] = trimmed.slice(1).split("");
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return undefined;
}

function isNeutralColor(hex: string): boolean {
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max === 0 ? 0 : (max - min) / max;
  const lightness = (max + min) / 510;
  // Filter pure black, pure white, and near-achromatic grays
  return saturation < 0.14 || lightness < 0.08 || lightness > 0.94;
}

function detectSocialFromUrl(rawUrl: string): { network: SocialLinkKey; normalized: string } | undefined {
  const parsed = URL.parse(rawUrl);
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) return undefined;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const path = parsed.pathname.toLowerCase();

  let network: SocialLinkKey | undefined;
  if (host === "instagram.com" || host === "instagr.am") {
    if (/^\/(p|reel|reels|explore|stories|accounts)\b/.test(path) || path === "/") return undefined;
    network = "instagram";
  } else if (host === "tiktok.com" || host === "m.tiktok.com") {
    if (!path.startsWith("/@")) return undefined;
    network = "tiktok";
  } else if (host === "facebook.com" || host === "fb.com" || host === "m.facebook.com") {
    if (/^\/(sharer|share|dialog|plugins|tr|events|hashtag)\b/.test(path) || path === "/") return undefined;
    network = "facebook";
  } else if (host === "youtube.com" || host === "m.youtube.com") {
    if (!/^\/(@|channel\/|c\/|user\/)/.test(path)) return undefined;
    network = "youtube";
  } else if (host === "x.com" || host === "twitter.com") {
    if (/^\/(intent|share|home|search|hashtag|i)\b/.test(path) || path === "/") return undefined;
    network = "x";
  } else if (host === "linkedin.com") {
    if (!/^\/(company|in)\//.test(path)) return undefined;
    network = "linkedin";
  } else if (isGoogleBusinessUrl(rawUrl)) {
    network = "googleBusiness";
  }
  if (!network) return undefined;
  const normalized = normalizeSocialLink(network, rawUrl);
  return normalized ? { network, normalized } : undefined;
}

const BUSINESS_SCHEMA_TYPES = new Set([
  "localbusiness",
  "restaurant",
  "foodestablishment",
  "bakery",
  "barorpub",
  "cafeorcoffeeshop",
  "fastfoodrestaurant",
  "icecreamshop",
  "winery",
  "store",
  "beautysalon",
  "hairsalon",
  "healthandbeautybusiness",
  "dentist",
  "medicalclinic",
  "physician",
  "lodgingbusiness",
  "hotel",
  "sportsactivitylocation",
  "exerciseplan",
  "healthclub",
  "professionalservice",
  "legalservice",
  "accountingservice",
  "realestateagent",
  "autorepair",
  "homeandconstructionbusiness",
  "organization",
  "corporation",
]);

const SCHEMA_TYPE_SECTOR_ES: Record<string, string> = {
  restaurant: "Restaurante",
  foodestablishment: "Hostelería y restauración",
  bakery: "Panadería / Pastelería",
  barorpub: "Bar / Taberna",
  cafeorcoffeeshop: "Cafetería",
  fastfoodrestaurant: "Comida rápida",
  icecreamshop: "Heladería",
  winery: "Bodega",
  beautysalon: "Salón de belleza",
  hairsalon: "Peluquería",
  dentist: "Clínica dental",
  medicalclinic: "Clínica médica",
  hotel: "Hotel / Alojamiento",
  healthclub: "Gimnasio / Centro deportivo",
  store: "Comercio",
  autorepair: "Taller mecánico",
};

function flattenJsonLdNodes(input: unknown, out: Array<Record<string, unknown>>): void {
  if (!input) return;
  if (Array.isArray(input)) {
    for (const item of input) flattenJsonLdNodes(item, out);
    return;
  }
  if (typeof input !== "object") return;
  const record = input as Record<string, unknown>;
  if (Array.isArray(record["@graph"])) {
    flattenJsonLdNodes(record["@graph"], out);
  }
  out.push(record);
}

function extractMenuItemsFromJsonLd(node: Record<string, unknown>, items: Set<string>): void {
  const menuCandidates = [...toArray(node.hasMenu), ...toArray(node.hasMenuSection), ...toArray(node.hasMenuItem), ...toArray(node.makesOffer), ...toArray(node.hasOfferCatalog)];
  for (const entry of menuCandidates) {
    if (typeof entry === "string") {
      if (!/^https?:\/\//i.test(entry)) {
        const cleaned = cleanText(entry);
        if (cleaned && cleaned.length <= 120) items.add(cleaned);
      }
      continue;
    }
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const type = toArray(rec["@type"]).map((t) => String(t).toLowerCase());
    if (type.includes("menuitem") || type.includes("offer") || type.includes("product") || type.includes("service")) {
      const name = cleanText(rec.name) ?? cleanText((rec.itemOffered as Record<string, unknown> | undefined)?.name);
      if (name && name.length <= 120) items.add(name);
    }
    extractMenuItemsFromJsonLd(rec, items);
    for (const nested of toArray(rec.itemListElement)) {
      if (nested && typeof nested === "object") extractMenuItemsFromJsonLd(nested as Record<string, unknown>, items);
    }
  }
}

export function extractStructuredPageData(html: string, url: string, finalUrl = url): ExtractedPageData {
  const socialLinks: Partial<Record<SocialLinkKey, string>> = {};
  const servicesSet = new Set<string>();
  const colorsSet = new Set<string>();
  const cuisineSet = new Set<string>();
  const jsonLdTypes = new Set<string>();
  const hoursParts: string[] = [];

  const data: ExtractedPageData = {
    url,
    finalUrl,
    servicesOrProducts: [],
    socialLinks,
    colors: [],
    jsonLdTypes: [],
    plainTextExcerpt: "",
    extractedFields: [],
    isGoogleBusiness: isGoogleBusinessUrl(url) || isGoogleBusinessUrl(finalUrl),
  };

  // 0. If this is a Google Maps / Business URL, extract place name from the URL immediately
  if (data.isGoogleBusiness) {
    const mapsMeta = parseGoogleMapsUrl(finalUrl);
    if (mapsMeta.placeName) data.businessName = mapsMeta.placeName;
    const normalizedGbp = normalizeSocialLink("googleBusiness", finalUrl) ?? normalizeSocialLink("googleBusiness", url);
    if (normalizedGbp) socialLinks.googleBusiness = normalizedGbp;
  }

  // 1. HTML lang & <title>
  const htmlLangMatch = html.match(/<html\b[^>]*\blang\s*=\s*["']([^"']+)["']/i);
  if (htmlLangMatch?.[1]) data.lang = htmlLangMatch[1].trim().slice(0, 16);

  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch?.[1]) data.title = cleanText(titleMatch[1])?.slice(0, 200);

  // 2. Meta tags (OpenGraph, description, theme-color, business:contact_data)
  const metaRe = /<meta\b[^>]*>/gi;
  let metaMatch: RegExpExecArray | null;
  while ((metaMatch = metaRe.exec(html)) !== null) {
    const attrs = parseAttributes(metaMatch[0]);
    const key = (attrs.property || attrs.name || "").toLowerCase();
    const content = attrs.content?.trim();
    if (!key || !content) continue;

    if (key === "og:title" && !data.title) data.title = content.slice(0, 200);
    if (key === "og:site_name" && !data.siteName) data.siteName = content.slice(0, 150);
    if ((key === "og:description" || key === "description" || key === "twitter:description") && !data.description) {
      data.description = content.slice(0, 600);
    }
    if (key === "og:url" && !data.website && /^https?:\/\//i.test(content) && !isGoogleBusinessUrl(content)) {
      data.website = content;
    }
    if (key === "og:locale" && !data.lang) data.lang = content.slice(0, 16);
    if (key === "business:contact_data:street_address" && !data.address) data.address = content;
    if (key === "business:contact_data:locality" && !data.city) data.city = content;
    if (key === "business:contact_data:region" && !data.region) data.region = content;
    if (key === "business:contact_data:country_name" && !data.country) data.country = content;
    if (key === "business:contact_data:postal_code" && !data.postalCode) data.postalCode = content;
    if (key === "business:contact_data:phone_number" && !data.phone) data.phone = content;
    if (key === "business:contact_data:email" && !data.email) data.email = content;
    if (key === "theme-color" || key === "msapplication-tilecolor") {
      const hex = normalizeHexColor(content);
      if (hex && !isNeutralColor(hex)) colorsSet.add(hex);
    }
  }

  // 3. JSON-LD extraction (highest priority for structured fields)
  const jsonLdRe = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let scriptMatch: RegExpExecArray | null;
  const nodes: Array<Record<string, unknown>> = [];
  while ((scriptMatch = jsonLdRe.exec(html)) !== null) {
    const raw = scriptMatch[1]?.trim();
    if (!raw) continue;
    try {
      flattenJsonLdNodes(JSON.parse(raw), nodes);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  // Sort so LocalBusiness/Restaurant nodes are processed before generic WebSite/Organization
  nodes.sort((a, b) => {
    const score = (node: Record<string, unknown>) => {
      const types = toArray(node["@type"]).map((t) => String(t).toLowerCase());
      if (types.some((t) => t !== "organization" && t !== "corporation" && BUSINESS_SCHEMA_TYPES.has(t))) return 2;
      if (types.includes("organization") || types.includes("corporation")) return 1;
      return 0;
    };
    return score(b) - score(a);
  });

  for (const node of nodes) {
    const types = toArray(node["@type"]).map((t) => String(t).trim()).filter(Boolean);
    const lowerTypes = types.map((t) => t.toLowerCase());
    for (const t of types) jsonLdTypes.add(t);

    const isBusinessNode = lowerTypes.some((t) => BUSINESS_SCHEMA_TYPES.has(t));
    extractMenuItemsFromJsonLd(node, servicesSet);
    if (!isBusinessNode) continue;

    const name = cleanText(node.name);
    if (name && !data.businessName) data.businessName = name;

    const description = cleanText(node.description);
    if (description) data.description = description.slice(0, 800);

    for (const lowerType of lowerTypes) {
      if (!data.sector && SCHEMA_TYPE_SECTOR_ES[lowerType]) {
        data.sector = SCHEMA_TYPE_SECTOR_ES[lowerType];
      }
    }

    for (const cuisine of toArray(node.servesCuisine)) {
      const cleaned = cleanText(cuisine);
      if (cleaned) cuisineSet.add(cleaned);
    }

    const priceRange = cleanText(node.priceRange);
    if (priceRange && !data.priceRange) data.priceRange = priceRange;

    const telephone = cleanText(node.telephone);
    if (telephone && !data.phone) data.phone = telephone;

    const email = cleanText(node.email);
    if (email && !data.email) data.email = email.replace(/^mailto:/i, "");

    const nodeUrl = cleanText(node.url);
    if (nodeUrl && /^https?:\/\//i.test(nodeUrl) && !isGoogleBusinessUrl(nodeUrl) && !data.website) {
      data.website = nodeUrl;
    }

    const addr = node.address;
    if (typeof addr === "string" && !data.address) {
      data.address = cleanText(addr);
    } else if (addr && typeof addr === "object") {
      const a = addr as Record<string, unknown>;
      const street = cleanText(a.streetAddress);
      const locality = cleanText(a.addressLocality);
      const region = cleanText(a.addressRegion);
      const postal = cleanText(a.postalCode);
      const countryRaw = typeof a.addressCountry === "string"
        ? cleanText(a.addressCountry)
        : cleanText((a.addressCountry as Record<string, unknown> | undefined)?.name);

      if (locality && !data.city) data.city = locality;
      if (region && !data.region) data.region = region;
      if (postal && !data.postalCode) data.postalCode = postal;
      if (countryRaw && !data.country) data.country = countryRaw;
      if (street && !data.address) {
        data.address = [street, postal, locality].filter(Boolean).join(", ");
      }
    }

    hoursParts.push(...formatOpeningHoursSpec(node.openingHoursSpecification));
    hoursParts.push(...formatOpeningHoursSpec(node.openingHours));

    for (const sameAs of toArray(node.sameAs)) {
      if (typeof sameAs !== "string") continue;
      const detected = detectSocialFromUrl(sameAs);
      if (detected && !socialLinks[detected.network]) {
        socialLinks[detected.network] = detected.normalized;
      }
    }
  }

  if (cuisineSet.size > 0 && data.sector === "Restaurante") {
    data.sector = `Restaurante (${Array.from(cuisineSet).slice(0, 2).join(", ")})`;
  } else if (cuisineSet.size > 0 && !data.sector) {
    data.sector = `Restaurante de cocina ${Array.from(cuisineSet).slice(0, 2).join(", ")}`;
  }

  // 4. Microdata itemprop fallbacks
  const itempropRe = /itemprop\s*=\s*["'](streetAddress|addressLocality|addressRegion|addressCountry|telephone|email|openingHours)["'][^>]*>([^<]{1,200})</gi;
  let itemMatch: RegExpExecArray | null;
  while ((itemMatch = itempropRe.exec(html)) !== null) {
    const prop = itemMatch[1];
    const value = cleanText(itemMatch[2]);
    if (!value) continue;
    if (prop === "streetAddress" && !data.address) data.address = value;
    if (prop === "addressLocality" && !data.city) data.city = value;
    if (prop === "addressRegion" && !data.region) data.region = value;
    if (prop === "addressCountry" && !data.country) data.country = value;
    if (prop === "telephone" && !data.phone) data.phone = value;
    if (prop === "email" && !data.email) data.email = value;
    if (prop === "openingHours") hoursParts.push(value);
  }

  // 5. Links: tel:, mailto:, social networks, Google Maps
  const hrefRe = /href\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;
  let hrefMatch: RegExpExecArray | null;
  while ((hrefMatch = hrefRe.exec(html)) !== null) {
    const href = decodeHtmlEntities((hrefMatch[1] ?? hrefMatch[2] ?? "").trim());
    if (!href) continue;
    if (href.startsWith("tel:") && !data.phone) {
      const phone = href.slice(4).split("?")[0]?.trim();
      if (phone && phone.length >= 7 && phone.length <= 28) data.phone = phone;
    } else if (href.startsWith("mailto:") && !data.email) {
      const email = href.slice(7).split("?")[0]?.trim();
      if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) data.email = email;
    } else if (/^https?:\/\//i.test(href)) {
      const detected = detectSocialFromUrl(href);
      if (detected && !socialLinks[detected.network]) {
        socialLinks[detected.network] = detected.normalized;
      }
    }
  }

  // 6. <address> tag fallback
  if (!data.address) {
    const addrMatch = html.match(/<address\b[^>]*>([\s\S]{5,300}?)<\/address>/i);
    if (addrMatch?.[1]) {
      const addrText = cleanText(addrMatch[1].replace(/<[^>]+>/g, " "));
      if (addrText) data.address = addrText;
    }
  }

  // 7. Brand colors from CSS custom properties in <style> blocks
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let styleMatch: RegExpExecArray | null;
  while ((styleMatch = styleRe.exec(html)) !== null) {
    const css = styleMatch[1] ?? "";
    const varRe = /--(?:color-)?(?:primary|brand|accent|theme|secondary|main)[a-z0-9_-]*\s*:\s*(#[0-9a-fA-F]{3,6})\b/gi;
    let varMatch: RegExpExecArray | null;
    while ((varMatch = varRe.exec(css)) !== null) {
      const hex = normalizeHexColor(varMatch[1] ?? "");
      if (hex && !isNeutralColor(hex)) colorsSet.add(hex);
    }
  }

  // Deduplicate hours
  const uniqueHours = Array.from(new Set(hoursParts.map((h) => h.trim()).filter(Boolean)));
  if (uniqueHours.length > 0) {
    data.hours = uniqueHours.slice(0, 7).join(" · ");
  }

  // Fallback website if fetched page itself is not a social/Maps domain
  if (!data.website && !data.isGoogleBusiness && !detectSocialFromUrl(finalUrl)) {
    const parsedFinal = URL.parse(finalUrl);
    if (parsedFinal) data.website = parsedFinal.origin;
  }

  // Plain text excerpt (stripped of scripts, styles, svg, noscript)
  const stripped = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<(?:br|p|div|li|tr|h[1-6]|section|article)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  data.plainTextExcerpt = decodeHtmlEntities(stripped)
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim()
    .slice(0, 5_500);

  data.servicesOrProducts = Array.from(servicesSet).slice(0, 20);
  data.colors = Array.from(colorsSet).slice(0, 5);
  data.cuisine = Array.from(cuisineSet);
  data.jsonLdTypes = Array.from(jsonLdTypes);

  // Record which fields were deterministically extracted
  const extractedFields: string[] = [];
  if (data.businessName || data.siteName || data.title) extractedFields.push("name");
  if (data.sector) extractedFields.push("sector");
  if (data.description) extractedFields.push("description");
  if (data.address) extractedFields.push("address");
  if (data.city) extractedFields.push("city");
  if (data.phone) extractedFields.push("phone");
  if (data.email) extractedFields.push("email");
  if (data.hours) extractedFields.push("hours");
  if (data.website) extractedFields.push("website");
  if (data.servicesOrProducts.length) extractedFields.push("servicesOrProducts");
  if (data.colors.length) extractedFields.push("brandColors");
  for (const key of Object.keys(socialLinks)) extractedFields.push(key);
  data.extractedFields = extractedFields;

  return data;
}
