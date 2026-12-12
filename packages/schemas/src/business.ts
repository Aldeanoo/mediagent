import { z } from "zod";
import { UmamiWebsiteConfig } from "./analytics.ts";
import { SubtitleSafeZone } from "./edit-plan.ts";
import { AttachmentId, BusinessId, IsoDate, OrganizationId, RevisionId, ContentId, RuleId, Slug } from "./ids.ts";
import { SocialLinks } from "./social.ts";
import { BusinessStyle } from "./style-reference.ts";

export const MenuItem = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  category: z.string().optional(),
  /** Formatted price entered by the owner. Omit when unknown. */
  price: z.string().optional(),
  featured: z.boolean().default(false),
});
export type MenuItem = z.infer<typeof MenuItem>;

export const WebsiteSettings = z.object({
  siteUrl: z.url({ protocol: /^https?$/ }).optional(),
  themeVariant: z.enum(["artisan", "modern", "bold"]).optional(),
  locale: z.enum(["es", "it", "en"]).optional(),
  whatsappPhone: z.string().optional(),
  reservationUrl: z.url({ protocol: /^https?$/ }).optional(),
  menu: z.array(MenuItem).default([]),
  umami: UmamiWebsiteConfig.optional(),
});
export type WebsiteSettings = z.infer<typeof WebsiteSettings>;

/**
 * Business profile, written by the `business-onboarding` skill (repo) or the
 * onboarding wizard (web). Unknown answers go to `pending`, never invented.
 * Stored as workspaces/<slug>/business.json and in Supabase `businesses`.
 */
export const Competitor = z.object({
  name: z.string().trim().min(1).max(120),
  socialLinks: SocialLinks.pick({ instagram: true, tiktok: true, youtube: true, facebook: true }),
});

export const Business = z.object({
  id: BusinessId,
  organizationId: OrganizationId.optional(),
  slug: Slug,
  name: z.string().min(1),
  /** true for demo/sample data so the UI can label it "ejemplo" */
  isExample: z.boolean().default(false),
  sector: z.string().optional(),
  offering: z.string().optional(),
  audience: z.string().optional(),
  location: z
    .object({ city: z.string().optional(), region: z.string().optional(), country: z.string().optional(), address: z.string().optional() })
    .default({}),
  /** ui = language for the owner (reports, chat); content = language spoken/written in posts and subtitles */
  languages: z.object({ ui: z.string().default("es"), content: z.string().default("es") }).default({ ui: "es", content: "es" }),
  goals: z.array(z.string()).default([]),
  channels: z.array(z.enum(["instagram", "facebook", "tiktok", "youtube", "website", "google_business", "other"])).default([]),
  contact: z
    .object({ phone: z.string().optional(), email: z.string().optional(), website: z.string().optional(), hours: z.string().optional(), social: z.record(z.string(), z.string()).default({}) })
    .default({ social: {} }),
  /** Validated & normalized social profile links and public website URL */
  socialLinks: SocialLinks.optional(),
  competitors: z.array(Competitor).max(11).optional(),
  /** Field paths the owner did not know yet, e.g. ["contact.hours"] */
  pending: z.array(z.string()).default([]),
  website: WebsiteSettings.optional(),
  version: z.number().int().nonnegative().default(1),
  createdAt: IsoDate,
  updatedAt: IsoDate,
});
export type Business = z.infer<typeof Business>;

/** workspaces/<slug>/brand.json */
export const Brand = z.object({
  businessId: BusinessId,
  tone: z.string().optional(),
  colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).default([]),
  fonts: z.object({ heading: z.string().optional(), body: z.string().optional(), subtitles: z.string().optional() }).default({}),
  /** Relative to the workspace root */
  logoPath: z.string().optional(),
  /** Protagonist(s) who should appear on camera, e.g. the pizzaiolo */
  protagonists: z.array(z.object({ name: z.string(), role: z.string().optional(), mustAppear: z.boolean().default(false) })).default([]),
  version: z.number().int().nonnegative().default(1),
});
export type Brand = z.infer<typeof Brand>;

export const MAX_RULE_ATTACHMENT_BYTES = 10 * 1024 ** 2;
export const RULE_ATTACHMENT_MIMES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] as const;

export const RuleAttachmentKind = z.enum(["do", "dont", "reference"]);
export type RuleAttachmentKind = z.infer<typeof RuleAttachmentKind>;

export const RuleAttachment = z.object({
  id: AttachmentId,
  kind: RuleAttachmentKind.default("reference"),
  caption: z.string().max(300).optional(),
  objectKey: z.string().max(512).optional(),
  localPath: z.string().max(512).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  mime: z.enum(RULE_ATTACHMENT_MIMES),
  sizeBytes: z.number().int().positive().max(MAX_RULE_ATTACHMENT_BYTES).optional(),
  createdAt: IsoDate.optional(),
});
export type RuleAttachment = z.infer<typeof RuleAttachment>;

/**
 * A persistent rule of the business. Created by onboarding, by hand, or LEARNED
 * from a correction on a revision (Q21: "corrección → regla → siguiente reel ya corregido").
 * Edit planning must respect active rules; Quality Control reviews against them.
 */
export const StyleRule = z.object({
  id: RuleId,
  text: z.string().min(3),
  scope: z.enum(["video", "photo", "copy", "web", "all"]).default("all"),
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("onboarding") }),
    z.object({ kind: z.literal("manual") }),
    z.object({ kind: z.literal("correction"), contentId: ContentId, revisionId: RevisionId, feedback: z.string() }),
  ]),
  /** Optional machine-checkable hint for QA, e.g. { check: "subtitle_position", value: "bottom" } */
  check: z.object({ check: z.string(), value: z.unknown() }).optional(),
  /** Optional visual reference images ("así sí" / "así no" / "referencia") */
  attachments: z.array(RuleAttachment).max(20).default([]),
  active: z.boolean().default(true),
  createdAt: IsoDate,
});
export type StyleRule = z.infer<typeof StyleRule>;

/** Editing defaults; every field configurable per business at onboarding. */
export const EditingPreferences = z.object({
  previewResolution: z.enum(["720p", "1080p"]).default("720p"),
  finalResolution: z.enum(["1080p", "2160p"]).default("1080p"),
  defaultFormat: z.enum(["9:16", "4:5", "1:1", "16:9"]).default("9:16"),
  fps: z.union([z.literal(30), z.literal(60)]).default(30),
  colorProfile: z.enum(["natural", "warm-natural", "none"]).default("natural"),
  dialogueLed: z.boolean().default(false),
  hookSeconds: z.number().positive().default(3),
  shotChangeSeconds: z.tuple([z.number(), z.number()]).default([2, 3]),
  subtitles: z
    .object({
      enabled: z.boolean().default(true),
      language: z.string().optional(),
      position: z.enum(["bottom", "middle", "top"]).default("bottom"),
      style: z.enum(["karaoke", "static", "none"]).default("karaoke"),
      activeWordColor: z.string().default("#E53935"),
      textCase: z.enum(["upper", "lower", "sentence"]).optional(),
      font: z.string().optional(),
      sizePx: z.number().int().positive().optional(),
      safeZone: SubtitleSafeZone.optional(),
    })
    .default({ enabled: true, position: "bottom", style: "karaoke", activeWordColor: "#E53935" }),
  closingCard: z
    .object({ enabled: z.boolean().default(false), assetPath: z.string().optional(), durationSec: z.number().positive().default(4) })
    .default({ enabled: false, durationSec: 4 }),
  music: z
    .object({
      enabled: z.boolean().default(false),
      source: z.enum(["epidemic", "local", "none"]).default("none"),
      mood: z.string().optional(),
      duckUnderVoiceDb: z.number().default(-14),
    })
    .default({ enabled: false, source: "none", duckUnderVoiceDb: -14 }),
});
export type EditingPreferences = z.infer<typeof EditingPreferences>;

/** workspaces/<slug>/preferences.json */
export const Preferences = z.object({
  businessId: BusinessId,
  website: WebsiteSettings.optional(),
  editing: EditingPreferences.default(EditingPreferences.parse({})),
  photo: z.object({ aspect: z.enum(["4:5", "1:1", "9:16", "original"]).default("4:5"), keepNaturalColor: z.boolean().default(true) }).default({ aspect: "4:5", keepNaturalColor: true }),
  rules: z.array(StyleRule).default([]),
  styles: z.array(BusinessStyle).max(100).optional(),
  version: z.number().int().nonnegative().default(1),
});
export type Preferences = z.infer<typeof Preferences>;
