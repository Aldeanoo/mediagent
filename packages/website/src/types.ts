import { z } from "zod";
import { BuildWebsiteBody, WebsiteBuildOutput, type WebsiteSettings } from "@mos/schemas";

export const ThemeArchetype = BuildWebsiteBody.shape.themeVariant.unwrap();
export type ThemeArchetype = z.infer<typeof ThemeArchetype>;

export const SiteLocale = BuildWebsiteBody.shape.locale.unwrap();
export type SiteLocale = z.infer<typeof SiteLocale>;

export const WebsiteBuildInput = BuildWebsiteBody.extend({
  outDir: z.string().min(1).optional(),
});
export type WebsiteBuildInput = z.infer<typeof WebsiteBuildInput>;

export const SiteMenuItem = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  category: z.string().optional(),
  price: z.string().optional(),
  featured: z.boolean().optional(),
  pricePending: z.boolean().default(true),
});
export type SiteMenuItem = z.infer<typeof SiteMenuItem>;

export const SiteMediaItem = z.object({
  id: z.string(),
  kind: z.enum(["reel", "photo", "frame", "placeholder"]),
  title: z.string(),
  caption: z.string().optional(),
  captionLang: z.string().optional(),
  videoSrc: z.string().optional(),
  imageSrc: z.string().optional(),
  webpSrc: z.string().optional(),
  webpSrcSet: z.string().optional(),
  posterSrc: z.string().optional(),
  posterWebpSrc: z.string().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  durationSec: z.number().nonnegative().optional(),
  hasTransparency: z.boolean().default(false),
  isPlaceholder: z.boolean().default(false),
  placeholderLabel: z.string().optional(),
  platform: z.string().optional(),
  scheduledFor: z.string().optional(),
});
export type SiteMediaItem = z.infer<typeof SiteMediaItem>;

export const SiteAction = z.object({
  id: z.enum(["reserve", "whatsapp", "call", "email", "instagram", "social"]),
  label: z.string(),
  href: z.string(),
  kind: z.enum(["primary", "secondary", "ghost"]),
  umamiEvent: z.string(),
  external: z.boolean().default(false),
  isExample: z.boolean().default(false),
});
export type SiteAction = z.infer<typeof SiteAction>;

export const BrandTheme = z.object({
  archetype: ThemeArchetype,
  colors: z.object({
    primary: z.string(),
    primaryDark: z.string(),
    primarySoft: z.string(),
    primaryText: z.string(),
    onPrimary: z.string(),
    canvas: z.string(),
    surface: z.string(),
    surfaceAlt: z.string(),
    ink: z.string(),
    muted: z.string(),
    border: z.string(),
    darkBg: z.string(),
    darkSurface: z.string(),
    onDark: z.string(),
    onDarkMuted: z.string(),
  }),
  fonts: z.object({
    heading: z.string(),
    body: z.string(),
    headingFallback: z.string(),
    bodyFallback: z.string(),
    googleFontsUrl: z.string().url(),
  }),
  radii: z.object({
    sm: z.string(),
    md: z.string(),
    lg: z.string(),
    pill: z.string(),
  }),
});
export type BrandTheme = z.infer<typeof BrandTheme>;

export const SiteModel = z.object({
  generatedAt: z.string(),
  businessId: z.string(),
  slug: z.string(),
  name: z.string(),
  monogram: z.string(),
  isExample: z.boolean(),
  locale: SiteLocale,
  contentLanguage: z.string(),
  sector: z.string().optional(),
  tagline: z.string(),
  offeringSummary: z.string().optional(),
  audience: z.string().optional(),
  tone: z.string().optional(),
  goals: z.array(z.string()),
  pending: z.array(z.string()),
  logoSrc: z.string().optional(),
  logoAlt: z.string().optional(),
  logoWidth: z.number().int().positive().optional(),
  logoHeight: z.number().int().positive().optional(),
  theme: BrandTheme,
  hero: z.object({
    headline: z.string(),
    subheadline: z.string(),
    media: SiteMediaItem.optional(),
    actions: z.array(SiteAction),
    exampleNote: z.string().optional(),
  }),
  menu: z.object({
    title: z.string(),
    subtitle: z.string(),
    isPending: z.boolean(),
    pricesPending: z.boolean(),
    pendingNote: z.string().optional(),
    items: z.array(SiteMenuItem),
  }),
  craft: z.object({
    visible: z.boolean(),
    title: z.string(),
    story: z.string().optional(),
    audienceNote: z.string().optional(),
    protagonists: z.array(
      z.object({
        name: z.string(),
        role: z.string().optional(),
      }),
    ),
    highlights: z.array(z.string()),
  }),
  gallery: z.object({
    title: z.string(),
    subtitle: z.string(),
    usingPlaceholders: z.boolean(),
    placeholderNotice: z.string().optional(),
    items: z.array(SiteMediaItem),
  }),
  visit: z.object({
    title: z.string(),
    isExample: z.boolean(),
    exampleBadge: z.string().optional(),
    locationLines: z.array(z.string()),
    locationPending: z.boolean(),
    hours: z.string().optional(),
    hoursPending: z.boolean(),
    phone: z.string().optional(),
    phoneHref: z.string().optional(),
    email: z.string().optional(),
    website: z.string().optional(),
    socialLinks: z.array(
      z.object({
        network: z.string(),
        handle: z.string(),
        href: z.string(),
      }),
    ),
    ctaTitle: z.string(),
    ctaBody: z.string(),
    ctaActions: z.array(SiteAction),
  }),
  seo: z.object({
    title: z.string(),
    description: z.string(),
    canonicalUrl: z.string().optional(),
    sitemapUrl: z.string().optional(),
    ogSiteName: z.string().optional(),
    ogImage: z.string(),
    ogImageWidth: z.number().int().positive().optional(),
    ogImageHeight: z.number().int().positive().optional(),
    ogImageAlt: z.string().optional(),
    ogLocale: z.string(),
    jsonLd: z.record(z.string(), z.unknown()),
    jsonLdGraph: z.record(z.string(), z.unknown()).optional(),
  }),
  analytics: z.object({
    umamiWebsiteId: z.string().optional(),
    umamiScriptUrl: z.string().optional(),
  }),
  copy: z.record(z.string(), z.string()),
  warnings: z.array(z.string()),
});
export type SiteModel = z.infer<typeof SiteModel>;

export interface GenerateSiteOptions {
  /** Settings captured when a remote build was queued. */
  websiteSettings?: Partial<WebsiteSettings>;
  /** Public base URL used for canonical & Open Graph tags (e.g. "https://example.com"). */
  siteUrl?: string;
  /** Public Umami website ID, enabled explicitly per site. */
  umamiWebsiteId?: string;
  /** Explicit public script URL; defaults to the Umami Cloud script. */
  umamiScriptUrl?: string;
  /** Optional lower cap for the encoded MP4, up to 8,000,000 bytes. */
  maxVideoSizeBytes?: number;
  /** Maximum edge for optimized raster images, up to 1600 px. */
  maxImageWidth?: number;
  /** JPEG compression quality 1-100 (defaults to 82). */
  imageQuality?: number;
  /** Override the public site language ("es" | "it" | "en"). */
  locale?: SiteLocale;
  /** Override derived visual archetype ("artisan" | "modern" | "bold"). */
  themeVariant?: ThemeArchetype;
  /** Optional explicit menu/services items (until Business schema supports structured menu). */
  menuItems?: SiteMenuItem[];
  /** Skip running `astro build` (only emit template + data + media). Defaults to false. */
  skipBuild?: boolean;
  /** Show verbose Astro build output. */
  verbose?: boolean;
}

export interface GenerateSiteInput {
  /** Root workspaces directory (e.g. "./workspaces") OR direct path to a single business workspace. */
  workspaceDir: string;
  /** Slug or ID of the business inside workspaceDir. */
  businessSlug: string;
  /** Output directory under `<workspace>/website` (defaults to that directory). */
  outDir?: string;
  /** Optional build and content configuration. */
  options?: GenerateSiteOptions;
  signal?: AbortSignal;
}

export interface GenerateSiteResult {
  projectDir: string;
  distDir: string;
  pages: string[];
  sizeBytes: number;
  warnings: string[];
  site: SiteModel;
}

export const LocalWebsiteBuildResult = WebsiteBuildOutput.extend({
  previewPath: z.string(),
  screenshotPath: z.string().optional(),
});
export type LocalWebsiteBuildResult = z.infer<typeof LocalWebsiteBuildResult>;

export interface PreviewSiteOptions {
  distDir: string;
  port?: number;
  host?: string;
}

export interface PreviewSiteHandle {
  url: string;
  host: string;
  port: number;
  close: () => Promise<void>;
}
