import type { Brand, Business, Calendar, ContentItem, Preferences, Revision, WebsiteSettings } from "@mos/schemas";
import { SITE_COPY, resolveSiteLocale, type SiteCopy } from "./i18n.ts";
import { deriveBrandTheme } from "./theme.ts";
import {
  SiteModel,
  type GenerateSiteOptions,
  type SiteAction,
  type SiteMediaItem,
  type SiteMenuItem,
} from "./types.ts";

export interface PreparedMediaBundle {
  logoSrc?: string;
  logoWidth?: number;
  logoHeight?: number;
  ogImageSrc: string;
  heroMedia?: SiteMediaItem;
  galleryItems: SiteMediaItem[];
  usingPlaceholders: boolean;
  warnings: string[];
}

export interface SiteMapperInput {
  business: Business;
  brand: Brand;
  preferences: Preferences;
  strategy?: string;
  contents?: ContentItem[];
  revisionsByContent?: Record<string, Revision[]>;
  calendar?: Calendar;
  media: PreparedMediaBundle;
  options?: GenerateSiteOptions;
  env?: Record<string, string | undefined>;
  now?: Date;
}

const FOOD_SECTOR_RE = /(pizzer|restauran|trattor|bistr|caf[eé]|bar|taberna|hamburgues|sushi|cocina|gastronom|comida)/i;
const BAKERY_SECTOR_RE = /(panader|pasteler|obrador|bakery|forno|boller)/i;

export function buildMonogram(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const meaningful = words.filter((w) => !/^(pizzeria|pizzería|la|el|los|las|de|del|the|da|di)$/i.test(w));
  const src = meaningful.length > 0 ? meaningful : words;
  if (src.length === 0) return "M";
  if (src.length === 1) return src[0]!.slice(0, 2).toUpperCase();
  return `${src[0]![0] ?? ""}${src[1]![0] ?? ""}`.toUpperCase();
}

/**
 * Splits a free-text `business.offering` string into clean menu/service items
 * without inventing descriptions or prices.
 */
export function parseOfferingItems(offering: string | undefined): SiteMenuItem[] {
  if (!offering || !offering.trim()) return [];
  const rawParts = offering
    .replace(/\r?\n/g, ", ")
    .split(/[;,]|\s+(?:y|e|and)\s+/i)
    .map((part) => part.trim().replace(/\.+$/, ""))
    .filter((part) => part.length >= 2);

  const seen = new Set<string>();
  const items: SiteMenuItem[] = [];
  for (const part of rawParts) {
    const normalized = part.charAt(0).toUpperCase() + part.slice(1);
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      name: normalized,
      pricePending: true,
    });
  }
  return items;
}

export function cleanPhoneForLinks(phone: string | undefined): { telHref?: string; waDigits?: string; looksExample: boolean } {
  if (!phone) return { looksExample: false };
  const looksExample = /\((?:ejemplo|example|esempio|ficticio)\)/i.test(phone);
  const stripped = phone.replace(/\([^)]*\)/g, "").trim();
  const hasPlus = stripped.startsWith("+");
  const digits = stripped.replace(/\D/g, "");
  if (digits.length < 6) return { looksExample };
  const allZeros = /^0+$/.test(digits.slice(-6));
  return {
    telHref: `tel:${hasPlus ? "+" : ""}${digits}`,
    waDigits: digits,
    looksExample: looksExample || allZeros,
  };
}

export function normalizeSocialUrl(network: string, rawHandle: string): { network: string; handle: string; href: string } | undefined {
  const cleanNetwork = network.trim().toLowerCase();
  const trimmed = rawHandle.trim();
  const url = parseWebUrl(trimmed);
  if (url) {
    return { network: capitalize(cleanNetwork), handle: trimmed.replace(/^https?:\/\//i, ""), href: url.href };
  }
  const user = trimmed.replace(/^@+/, "");
  if (cleanNetwork === "whatsapp") {
    const phone = cleanPhoneForLinks(user);
    if (!phone.waDigits || !/^\+?[\d\s().-]+$/.test(user)) return undefined;
    return { network: "WhatsApp", handle: trimmed, href: `https://wa.me/${phone.waDigits}` };
  }
  if (!/^[\w.-]+$/.test(user) || /^\.+$/.test(user)) return undefined;
  const bases = new Map([
    ["instagram", "https://instagram.com/"],
    ["tiktok", "https://tiktok.com/@"],
    ["facebook", "https://facebook.com/"],
    ["youtube", "https://youtube.com/@"],
    ["x", "https://x.com/"],
    ["twitter", "https://x.com/"],
  ]);
  const base = bases.get(cleanNetwork);
  if (!base) return undefined;
  return {
    network: capitalize(cleanNetwork),
    handle: trimmed.startsWith("@") ? trimmed : `@${user}`,
    href: base + user,
  };
}

function capitalize(str: string): string {
  return str.length > 0 ? str[0]!.toUpperCase() + str.slice(1) : str;
}

function buildActions(business: Business, copy: SiteCopy, settings: Partial<WebsiteSettings>, socialLinks: SiteModel["visit"]["socialLinks"]): SiteAction[] {
  const actions: SiteAction[] = [];
  const phone = cleanPhoneForLinks(business.contact?.phone);
  const whatsapp = settings.whatsappPhone ? cleanPhoneForLinks(settings.whatsappPhone) : phone;
  const isFood = FOOD_SECTOR_RE.test(`${business.sector ?? ""} ${business.offering ?? ""}`);
  const isExamplePhone = business.isExample || phone.looksExample;
  const reservation = parseWebUrl(settings.reservationUrl)?.href;

  if (reservation) {
    actions.push({
      id: "reserve", label: copy.ctaReserve, href: reservation, kind: "primary",
      umamiEvent: "cta-reserve", external: true, isExample: business.isExample,
    });
  }

  if (whatsapp.waDigits) {
    const message = isFood ? copy.whatsappBooking : copy.whatsappInquiry;
    const prefill = encodeURIComponent(message.replace("{name}", () => business.name));
    actions.push({
      id: "whatsapp",
      label: isFood && !reservation ? copy.ctaReserve : copy.ctaWhatsapp,
      href: `https://wa.me/${whatsapp.waDigits}?text=${prefill}`,
      kind: actions.length === 0 ? "primary" : "secondary",
      umamiEvent: "cta-whatsapp",
      external: true,
      isExample: business.isExample || whatsapp.looksExample,
    });
  }

  if (phone.telHref) {
    actions.push({
      id: "call",
      label: copy.ctaCall,
      href: phone.telHref,
      kind: actions.length === 0 ? "primary" : "secondary",
      umamiEvent: "cta-call",
      external: false,
      isExample: isExamplePhone,
    });
  }

  if (business.contact?.email) {
    actions.push({
      id: "email",
      label: copy.ctaEmail,
      href: `mailto:${business.contact.email}`,
      kind: actions.length === 0 ? "primary" : "ghost",
      umamiEvent: "cta-email",
      external: false,
      isExample: business.isExample,
    });
  }

  const ig = socialLinks.find((link) => link.network === "Instagram");
  if (ig) {
    actions.push({
      id: "instagram",
      label: copy.ctaInstagram,
      href: ig.href,
      kind: actions.length === 0 ? "primary" : "ghost",
      umamiEvent: "cta-instagram",
      external: true,
      isExample: business.isExample,
    });
  }

  if (actions.length === 0) {
    actions.push({
      id: "reserve",
      label: isFood ? copy.ctaReserve : copy.ctaOrder,
      href: "#contacto",
      kind: "primary",
      umamiEvent: "cta-contact",
      external: false,
      isExample: business.isExample,
    });
  }

  return actions;
}

function buildLocationLines(location: Business["location"]): string[] {
  const lines: string[] = [];
  if (location?.address?.trim()) lines.push(location.address.trim());
  const cityRegion = [location?.city?.trim(), location?.region?.trim()].filter(Boolean).join(", ");
  if (cityRegion) lines.push(cityRegion);
  if (location?.country?.trim()) lines.push(location.country.trim());
  return lines;
}

function parseWebUrl(value: string | undefined, allowBareDomain = false): URL | undefined {
  const raw = value?.trim();
  if (!raw || /[\s\\]/u.test(raw)) return undefined;
  const hasProtocol = /^https?:\/\/[^/]/i.test(raw);
  const bareDomain = /^[^/:?#@]+\.[^/:?#@]+(?::\d+)?(?:[/?#]|$)/u.test(raw);
  if (!hasProtocol && !(allowBareDomain && bareDomain)) return undefined;
  const parsed = URL.parse(hasProtocol ? raw : `https://${raw}`);
  if (!parsed || parsed.username || parsed.password) return undefined;
  return parsed;
}

function canonicalSiteUrl(siteUrl: string | undefined, publicWebsite: URL | undefined): string | undefined {
  const url = parseWebUrl(siteUrl) ?? (publicWebsite && new URL(publicWebsite));
  if (!url) return undefined;
  url.search = "";
  url.hash = "";
  url.pathname = url.pathname.replace(/\/+$/, "") + "/";
  return url.href;
}

const EXAMPLE_TAG_RE = /\s*\((?:ejemplo|example|esempio|ficticio|demo)\)\s*/gi;

const COUNTRY_ISO2: Record<string, string> = {
  italia: "IT",
  italy: "IT",
  españa: "ES",
  espana: "ES",
  spain: "ES",
  france: "FR",
  francia: "FR",
  portugal: "PT",
  germany: "DE",
  alemania: "DE",
  deutschland: "DE",
  "united kingdom": "GB",
  "reino unido": "GB",
  uk: "GB",
  "united states": "US",
  "estados unidos": "US",
  usa: "US",
  méxico: "MX",
  mexico: "MX",
  argentina: "AR",
  colombia: "CO",
  chile: "CL",
};

function normalizeCountryCode(country: string | undefined): string | undefined {
  const trimmed = country?.trim();
  if (!trimmed) return undefined;
  if (/^[A-Z]{2}$/.test(trimmed)) return trimmed;
  return COUNTRY_ISO2[trimmed.toLowerCase()] ?? trimmed;
}

function inferCuisine(sector: string | undefined, offering: string | undefined): string | undefined {
  const text = `${sector ?? ""} ${offering ?? ""}`.toLowerCase();
  if (/napolitan/.test(text)) return "Napoletana";
  if (/italian|trattor|pizzer/.test(text)) return "Italiana";
  if (/sushi|japon/.test(text)) return "Japonesa";
  if (/mexic|taco/.test(text)) return "Mexicana";
  return undefined;
}

function trimOnWordBoundary(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen).trimEnd();
  const lastBreak = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf(", "), slice.lastIndexOf(" "));
  const cut = lastBreak >= Math.floor(maxLen * 0.55) ? slice.slice(0, lastBreak) : slice;
  return cut
    .replace(/[,;:\-—\s]+$/, "")
    .replace(/\s+(?:y|e|o|u|de|del|con|para|a|en|and|or|of|to|in|di|da|per|con)$/i, "")
    .replace(/[,;:\-—\s]+$/, "")
    .trim();
}

export function buildSeoTitle(name: string, tagline: string, city: string | undefined, copy: SiteCopy): string {
  const cleanCity = city?.replace(EXAMPLE_TAG_RE, " ").replace(/\s+/g, " ").trim();
  const loc = cleanCity ? ` ${copy.seoLocation.replace("{city}", () => cleanCity)}` : "";
  const full = `${name} | ${tagline}${loc}`;
  if (full.length <= 60) return full;

  const budgetForTagline = 60 - name.length - 3 - loc.length;
  if (budgetForTagline >= 12) {
    const shortTagline = trimOnWordBoundary(tagline, budgetForTagline);
    if (shortTagline.length >= 8) return `${name} | ${shortTagline}${loc}`;
  }
  if (loc && `${name}${loc}`.length <= 60) return `${name}${loc}`;
  return trimOnWordBoundary(full, 60);
}

export function buildSeoDescription(
  sector: string | undefined,
  offering: string | undefined,
  city: string | undefined,
  copy: SiteCopy,
  fallbackName: string,
): string {
  const cleanCity = city?.replace(EXAMPLE_TAG_RE, " ").replace(/\s+/g, " ").trim();
  const lead = sector?.trim()
    ? cleanCity
      ? `${sector.trim()} ${copy.seoLocation.replace("{city}", () => cleanCity)}`
      : sector.trim()
    : cleanCity
      ? `${fallbackName} ${copy.seoLocation.replace("{city}", () => cleanCity)}`
      : "";
  const parts = [lead, offering?.trim()].filter(Boolean).map((p) => p!.replace(/\.+$/, ""));
  const combined = parts.join(". ");
  if (!combined) return fallbackName;
  if (combined.length <= 158) return `${combined}.`;
  return `${trimOnWordBoundary(combined, 157)}.`;
}

function inferSchemaOrgType(sector: string | undefined, offering: string | undefined): string {
  const text = `${sector ?? ""} ${offering ?? ""}`;
  if (FOOD_SECTOR_RE.test(text)) return "Restaurant";
  if (BAKERY_SECTOR_RE.test(text)) return "Bakery";
  return "LocalBusiness";
}

function buildJsonLd(params: {
  business: Business;
  description: string;
  canonicalUrl?: string;
  ogImage: string;
  logoUrl?: string;
  hours?: string;
  socialUrls: string[];
  menuItems: SiteMenuItem[];
  reservationUrl?: string;
  exampleBanner?: string;
}): Record<string, unknown> {
  const {
    business, description, canonicalUrl, ogImage, logoUrl,
    hours, socialUrls, menuItems, reservationUrl, exampleBanner,
  } = params;
  const schemaType = inferSchemaOrgType(business.sector, business.offering);
  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": schemaType,
    name: business.name,
    description,
    image: ogImage,
  };
  if (canonicalUrl) {
    ld["@id"] = `${canonicalUrl}#business`;
    ld.url = canonicalUrl;
  }
  if (logoUrl) ld.logo = logoUrl;
  if (business.isExample && exampleBanner) {
    ld.disambiguatingDescription = exampleBanner;
  }
  if (business.contact?.phone) ld.telephone = business.contact.phone;
  if (business.contact?.email) ld.email = business.contact.email;
  if (hours) ld.openingHours = hours;

  if (schemaType === "Restaurant") {
    const cuisine = inferCuisine(business.sector, business.offering);
    if (cuisine) ld.servesCuisine = cuisine;
  }

  const addr: Record<string, string> = { "@type": "PostalAddress" };
  if (business.location?.address) addr.streetAddress = business.location.address;
  if (business.location?.city) addr.addressLocality = business.location.city;
  if (business.location?.region) addr.addressRegion = business.location.region;
  const countryCode = normalizeCountryCode(business.location?.country);
  if (countryCode) addr.addressCountry = countryCode;
  if (Object.keys(addr).length > 1) ld.address = addr;

  if ((schemaType === "Restaurant" || schemaType === "Bakery") && menuItems.length > 0) {
    ld.hasMenu = {
      "@type": "Menu",
      hasMenuSection: [
        {
          "@type": "MenuSection",
          name: business.name,
          hasMenuItem: menuItems.map((item) => {
            const entry: Record<string, unknown> = {
              "@type": "MenuItem",
              name: item.name,
            };
            if (item.description) entry.description = item.description;
            // Only emit Offer when the owner actually entered a price; never invent prices.
            if (item.price && !item.pricePending) {
              entry.offers = {
                "@type": "Offer",
                priceSpecification: {
                  "@type": "PriceSpecification",
                  description: item.price,
                },
              };
            }
            return entry;
          }),
        },
      ],
    };
  }

  if (reservationUrl) {
    ld.potentialAction = {
      "@type": "ReserveAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: reservationUrl,
      },
    };
  }

  if (socialUrls.length > 0) ld.sameAs = socialUrls;
  return ld;
}

function buildJsonLdGraph(
  businessLd: Record<string, unknown>,
  businessName: string,
  locale: string,
  canonicalUrl?: string,
): Record<string, unknown> {
  const { "@context": _ctx, ...businessNode } = businessLd;
  const webSiteNode: Record<string, unknown> = {
    "@type": "WebSite",
    name: businessName,
    inLanguage: locale,
  };
  if (canonicalUrl) {
    webSiteNode["@id"] = `${canonicalUrl}#website`;
    webSiteNode.url = canonicalUrl;
    webSiteNode.publisher = { "@id": `${canonicalUrl}#business` };
  }
  return {
    "@context": "https://schema.org",
    "@graph": [businessNode, webSiteNode],
  };
}

/**
 * Pure deterministic data mapper from Marketing OS workspace entities to the static Astro `SiteModel`.
 */
export function buildSiteModel(input: SiteMapperInput): SiteModel {
  const { business, brand, media, preferences, options, env = {} } = input;
  const settings = options?.websiteSettings ?? { ...business.website, ...preferences.website };
  const locale = resolveSiteLocale(business.languages, options?.locale ?? settings.locale);
  const copy = SITE_COPY[locale];
  const theme = deriveBrandTheme(brand, business, options?.themeVariant ?? settings.themeVariant);
  const warnings = [...media.warnings];

  if (business.isExample) {
    warnings.push(`«${business.slug}» está marcado como negocio de ejemplo.`);
  }

  const pendingSet = new Set(business.pending ?? []);

  // Menu / services (NEVER invent prices)
  const explicitItems = (options?.menuItems ?? settings.menu)?.map((item) => ({
    ...item,
    pricePending: !item.price && (!("pricePending" in item) || item.pricePending),
  })).toSorted((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  const parsedItems = explicitItems && explicitItems.length > 0 ? explicitItems : parseOfferingItems(business.offering);
  const offeringIsPending = pendingSet.has("offering") || parsedItems.length === 0;
  const pricesPending = offeringIsPending || parsedItems.some((item) => item.pricePending || !item.price);

  if (offeringIsPending) {
    warnings.push("La carta o la lista de servicios está pendiente de completar.");
  } else if (pricesPending) {
    warnings.push("Los precios de la carta están pendientes de confirmar.");
  }

  // Contact / location / hours
  const locationLines = buildLocationLines(business.location);
  const locationPending = locationLines.length === 0 || pendingSet.has("location") || pendingSet.has("location.address");
  const hoursPending = !business.contact?.hours?.trim() || pendingSet.has("contact.hours");
  if (hoursPending) {
    warnings.push("El horario está pendiente de confirmar.");
  }
  if (pendingSet.has("brand.logoPath") && !media.logoSrc) {
    warnings.push("El logotipo está pendiente. La web muestra el monograma del negocio.");
  }

  const mergedSocialRecord: Record<string, string> = { ...(business.contact?.social ?? {}) };
  for (const [key, val] of Object.entries(business.socialLinks ?? {})) {
    if (!val || key === "website" || key === "googleBusiness") continue;
    mergedSocialRecord[key] = val;
  }
  const socialLinks = Object.entries(mergedSocialRecord)
    .map(([network, handle]) => normalizeSocialUrl(network, handle))
    .filter((link) => link !== undefined);

  const actions = buildActions(business, copy, settings, socialLinks);

  // SEO & Analytics
  const tagline = business.sector?.trim() || business.offering?.trim() || business.name;
  const headline = business.name;
  const subheadline = business.offering?.trim() || business.sector?.trim() || copy.menuSubtitle;
  const locationHint = business.location?.city?.trim();
  const seoTitle = buildSeoTitle(business.name, tagline, locationHint, copy);
  const seoDescription = buildSeoDescription(business.sector, business.offering, locationHint, copy, business.name);

  const publicWebsite = parseWebUrl(business.socialLinks?.website ?? business.contact?.website, true);
  const canonicalUrl = canonicalSiteUrl(options?.siteUrl ?? settings.siteUrl, business.isExample ? undefined : publicWebsite);
  const sitemapUrl = canonicalUrl ? new URL("sitemap.xml", canonicalUrl).href : undefined;
  const ogImage = canonicalUrl ? new URL(media.ogImageSrc.replace(/^\/+/, ""), canonicalUrl).href : media.ogImageSrc;
  const logoUrl = media.logoSrc
    ? (canonicalUrl ? new URL(media.logoSrc.replace(/^\/+/, ""), canonicalUrl).href : media.logoSrc)
    : undefined;
  const ogImageAlt = media.heroMedia && !media.heroMedia.isPlaceholder
    ? `${business.name} - ${media.heroMedia.title}`
    : `${business.name} - ${tagline}`;
  const reservationUrl = parseWebUrl(settings.reservationUrl)?.href;
  const jsonLd = buildJsonLd({
    business,
    description: seoDescription,
    canonicalUrl,
    ogImage,
    logoUrl,
    hours: hoursPending ? undefined : business.contact?.hours?.trim(),
    socialUrls: socialLinks.map((s) => s.href),
    menuItems: offeringIsPending ? [] : parsedItems,
    reservationUrl,
    exampleBanner: business.isExample ? copy.exampleBanner : undefined,
  });
  const jsonLdGraph = buildJsonLdGraph(jsonLd, business.name, locale, canonicalUrl);

  const umamiSettings = settings.umami;
  let analyticsId: string | undefined;
  let umamiScriptUrl: string | undefined;
  if (umamiSettings) {
    if (umamiSettings.enabled && umamiSettings.websiteId?.trim()) {
      analyticsId = umamiSettings.websiteId.trim();
      const selfHostedScript =
        umamiSettings.mode === "self_hosted" && umamiSettings.apiBaseUrl
          ? `${umamiSettings.apiBaseUrl.replace(/\/+$/, "").replace(/\/api$/i, "")}/script.js`
          : undefined;
      umamiScriptUrl = parseWebUrl(
        umamiSettings.scriptUrl ?? selfHostedScript ?? "https://cloud.umami.is/script.js",
      )?.href;
    }
  } else {
    analyticsId = (
      options?.umamiWebsiteId
      ?? env.MOS_UMAMI_WEBSITE_ID
      ?? env.UMAMI_WEBSITE_ID
      ?? ""
    ).trim() || undefined;
    umamiScriptUrl = analyticsId
      ? parseWebUrl(
          options?.umamiScriptUrl
          ?? env.MOS_UMAMI_SCRIPT_URL
          ?? env.UMAMI_SCRIPT_URL
          ?? "https://cloud.umami.is/script.js"
        )?.href
      : undefined;
  }

  const protagonists = (brand.protagonists ?? []).map((p) => ({
    name: p.name,
    role: p.role,
  }));
  const highlights = (business.goals ?? []).slice(0, 4);
  const craftVisible = Boolean(brand.tone || business.audience || protagonists.length > 0 || highlights.length > 0);

  const phone = cleanPhoneForLinks(business.contact?.phone);

  const model: SiteModel = {
    generatedAt: (input.now ?? new Date()).toISOString(),
    businessId: business.id,
    slug: business.slug,
    name: business.name,
    monogram: buildMonogram(business.name),
    isExample: business.isExample,
    locale,
    contentLanguage: business.languages?.content ?? locale,
    sector: business.sector,
    tagline,
    offeringSummary: business.offering,
    audience: business.audience,
    tone: brand.tone,
    goals: business.goals ?? [],
    pending: business.pending ?? [],
    logoSrc: media.logoSrc,
    logoAlt: media.logoSrc ? copy.logoAlt.replace("{name}", () => business.name) : undefined,
    logoWidth: media.logoWidth,
    logoHeight: media.logoHeight,
    theme,
    hero: {
      headline,
      subheadline,
      media: media.heroMedia,
      actions: actions.slice(0, 3),
      exampleNote: business.isExample ? copy.exampleBanner : undefined,
    },
    menu: {
      title: copy.menuTitle,
      subtitle: copy.menuSubtitle,
      isPending: offeringIsPending,
      pricesPending,
      pendingNote: offeringIsPending
        ? copy.menuPendingAll
        : pricesPending
          ? copy.menuPricesPending
          : undefined,
      items: parsedItems,
    },
    craft: {
      visible: craftVisible,
      title: copy.craftTitle,
      story: brand.tone,
      audienceNote: business.audience,
      protagonists,
      highlights,
    },
    gallery: {
      title: copy.galleryTitle,
      subtitle: copy.gallerySubtitle,
      usingPlaceholders: media.usingPlaceholders,
      placeholderNotice: media.usingPlaceholders ? copy.galleryPlaceholderNotice : undefined,
      items: media.galleryItems,
    },
    visit: {
      title: copy.visitTitle,
      isExample: business.isExample,
      exampleBadge: business.isExample ? copy.exampleBadge : undefined,
      locationLines,
      locationPending,
      hours: hoursPending ? undefined : business.contact?.hours?.trim(),
      hoursPending,
      phone: business.contact?.phone?.trim() || undefined,
      phoneHref: phone.telHref,
      email: business.contact?.email?.trim() || undefined,
      website: publicWebsite?.href,
      socialLinks,
      ctaTitle: copy.visitCtaTitle,
      ctaBody: business.audience?.trim()
        ? `${copy.visitCtaBody} ${business.audience.trim()}.`
        : copy.visitCtaBody,
      ctaActions: actions,
    },
    seo: {
      title: seoTitle,
      description: seoDescription,
      canonicalUrl,
      sitemapUrl,
      ogSiteName: business.name,
      ogImage,
      ogImageWidth: 1200,
      ogImageHeight: 630,
      ogImageAlt,
      ogLocale: copy.ogLocale,
      jsonLd,
      jsonLdGraph,
    },
    analytics: {
      umamiWebsiteId: umamiScriptUrl ? analyticsId : undefined,
      umamiScriptUrl,
    },
    copy: { ...copy },
    warnings,
  };

  return SiteModel.parse(model);
}
