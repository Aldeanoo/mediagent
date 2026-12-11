export interface SiteAction {
  id: string;
  label: string;
  href: string;
  kind: "primary" | "secondary" | "ghost";
  umamiEvent: string;
  external?: boolean;
  isExample?: boolean;
}

export interface SiteMediaItem {
  id: string;
  kind: "reel" | "photo" | "frame" | "placeholder";
  title: string;
  caption?: string;
  captionLang?: string;
  videoSrc?: string;
  imageSrc?: string;
  webpSrc?: string;
  webpSrcSet?: string;
  posterSrc?: string;
  posterWebpSrc?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  hasTransparency?: boolean;
  isPlaceholder?: boolean;
  placeholderLabel?: string;
  platform?: string;
  scheduledFor?: string;
}

export interface SiteMenuItem {
  name: string;
  description?: string;
  category?: string;
  price?: string;
  featured?: boolean;
  pricePending?: boolean;
}

export interface SiteSocialLink {
  network: string;
  handle: string;
  href: string;
}

export interface SiteData {
  businessId: string;
  slug: string;
  name: string;
  monogram: string;
  isExample: boolean;
  locale: string;
  contentLanguage: string;
  sector?: string;
  tagline: string;
  offeringSummary?: string;
  audience?: string;
  tone?: string;
  goals: string[];
  pending: string[];
  logoSrc?: string;
  logoAlt?: string;
  logoWidth?: number;
  logoHeight?: number;
  theme: {
    archetype: string;
    colors: Record<string, string>;
    fonts: {
      heading: string;
      body: string;
      headingFallback: string;
      bodyFallback: string;
      googleFontsUrl: string;
    };
    radii: Record<string, string>;
  };
  hero: {
    headline: string;
    subheadline: string;
    media?: SiteMediaItem;
    actions: SiteAction[];
    exampleNote?: string;
  };
  menu: {
    title: string;
    subtitle: string;
    isPending: boolean;
    pricesPending: boolean;
    pendingNote?: string;
    items: SiteMenuItem[];
  };
  craft: {
    visible: boolean;
    title: string;
    story?: string;
    audienceNote?: string;
    protagonists: Array<{ name: string; role?: string }>;
    highlights: string[];
  };
  gallery: {
    title: string;
    subtitle: string;
    usingPlaceholders: boolean;
    placeholderNotice?: string;
    items: SiteMediaItem[];
  };
  visit: {
    title: string;
    isExample: boolean;
    exampleBadge?: string;
    locationLines: string[];
    locationPending: boolean;
    hours?: string;
    hoursPending: boolean;
    phone?: string;
    phoneHref?: string;
    email?: string;
    website?: string;
    socialLinks: SiteSocialLink[];
    ctaTitle: string;
    ctaBody: string;
    ctaActions: SiteAction[];
  };
  seo: {
    title: string;
    description: string;
    canonicalUrl?: string;
    sitemapUrl?: string;
    ogSiteName?: string;
    ogImage: string;
    ogImageWidth?: number;
    ogImageHeight?: number;
    ogImageAlt?: string;
    ogLocale: string;
    jsonLd: Record<string, unknown>;
    jsonLdGraph?: Record<string, unknown>;
  };
  analytics?: {
    umamiWebsiteId?: string;
    umamiScriptUrl?: string;
  };
  copy: Record<string, string>;
  warnings: string[];
}
