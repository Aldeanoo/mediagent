import { z } from "zod";
import { BusinessId, ContentId, IntegrationId, IsoDate, SnapshotId } from "./ids.ts";
import { JobHandle } from "./jobs.ts";
import { SocialLinks } from "./social.ts";

/**
 * Public, non-secret Umami configuration stored in WebsiteSettings.
 * API keys, passwords, and Bearer tokens live exclusively on the server.
 */
export const UmamiWebsiteConfig = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(["cloud", "self_hosted"]).default("cloud"),
  websiteId: z.uuid().optional(),
  scriptUrl: z.url({ protocol: /^https?$/ }).optional(),
  apiBaseUrl: z.url({ protocol: /^https?$/ }).optional(),
  domain: z.string().trim().min(1).max(255).optional(),
});
export type UmamiWebsiteConfig = z.infer<typeof UmamiWebsiteConfig>;

export const AnalyticsProviderId = z.enum([
  "instagram",
  "facebook",
  "meta",
  "tiktok",
  "youtube",
  "google_business",
  "x",
  "linkedin",
  "umami",
]);
export type AnalyticsProviderId = z.infer<typeof AnalyticsProviderId>;

export const SocialSnapshotProvider = z.enum([
  "instagram",
  "facebook",
  "tiktok",
  "youtube",
  "google_business",
  "x",
  "linkedin",
]);
export type SocialSnapshotProvider = z.infer<typeof SocialSnapshotProvider>;

export const AnalyticsDataSource = z.enum([
  "oauth_api",
  "public_api",
  "csv_import",
  "umami_api",
]);
export type AnalyticsDataSource = z.infer<typeof AnalyticsDataSource>;

export const IntegrationStatus = z.enum([
  "connected",
  "public_only",
  "disconnected",
  "not_configured",
  "error",
]);
export type IntegrationStatus = z.infer<typeof IntegrationStatus>;

export const IntegrationMode = z.enum([
  "oauth",
  "public_api_key",
  "csv_import",
  "umami_cloud",
  "umami_self_hosted",
  "none",
]);
export type IntegrationMode = z.infer<typeof IntegrationMode>;

/** Public integration state returned to clients. Never contains secrets or tokens. */
export const IntegrationSummary = z.object({
  id: IntegrationId.optional(),
  provider: AnalyticsProviderId,
  status: IntegrationStatus,
  mode: IntegrationMode,
  configuredOnServer: z.boolean(),
  missingEnv: z.array(z.string()).default([]),
  accountId: z.string().optional(),
  accountHandle: z.string().optional(),
  accountName: z.string().optional(),
  profileUrl: z.string().optional(),
  websiteId: z.uuid().optional(),
  scriptUrl: z.string().optional(),
  apiBaseUrl: z.string().optional(),
  domain: z.string().optional(),
  hasCredentials: z.boolean().default(false),
  lastSyncAt: IsoDate.optional(),
  lastError: z.string().optional(),
  note: z.string().optional(),
});
export type IntegrationSummary = z.infer<typeof IntegrationSummary>;

const NonNegInt = z.number().int().nonnegative();
const Pct = z.number().min(0).max(100);
const IsoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const AnalyticsDailySnapshot = z.object({
  id: SnapshotId,
  businessId: BusinessId,
  provider: AnalyticsProviderId,
  source: AnalyticsDataSource,
  date: IsoDay,
  followers: NonNegInt.optional(),
  reach: NonNegInt.optional(),
  impressions: NonNegInt.optional(),
  views: NonNegInt.optional(),
  interactions: NonNegInt.optional(),
  likes: NonNegInt.optional(),
  comments: NonNegInt.optional(),
  shares: NonNegInt.optional(),
  saves: NonNegInt.optional(),
  retentionPct: Pct.optional(),
  capturedAt: IsoDate,
});
export type AnalyticsDailySnapshot = z.infer<typeof AnalyticsDailySnapshot>;

export const AnalyticsPostSnapshot = z.object({
  id: SnapshotId,
  businessId: BusinessId,
  contentId: ContentId.optional(),
  provider: SocialSnapshotProvider,
  source: z.enum(["oauth_api", "public_api", "csv_import"]),
  externalId: z.string().min(1),
  title: z.string().min(1),
  url: z.string().optional(),
  publishedAt: IsoDate.optional(),
  reach: NonNegInt.optional(),
  impressions: NonNegInt.optional(),
  views: NonNegInt.optional(),
  interactions: NonNegInt.optional(),
  likes: NonNegInt.optional(),
  comments: NonNegInt.optional(),
  shares: NonNegInt.optional(),
  saves: NonNegInt.optional(),
  retentionPct: Pct.optional(),
  avgWatchSec: z.number().nonnegative().optional(),
  capturedAt: IsoDate,
});
export type AnalyticsPostSnapshot = z.infer<typeof AnalyticsPostSnapshot>;

export const PeriodMetric = z.object({
  current: z.number().nonnegative(),
  previous: z.number().nonnegative().nullable(),
  deltaPct: z.number().nullable(),
});
export type PeriodMetric = z.infer<typeof PeriodMetric>;

export const SocialPlatformRollup = z.object({
  provider: SocialSnapshotProvider,
  followers: NonNegInt.nullable(),
  reach: NonNegInt,
  impressions: NonNegInt,
  views: NonNegInt,
  interactions: NonNegInt,
  avgRetentionPct: Pct.nullable(),
  postsCount: NonNegInt,
  sources: z.array(AnalyticsDataSource),
});
export type SocialPlatformRollup = z.infer<typeof SocialPlatformRollup>;

export const SocialDailyPoint = z.object({
  date: IsoDay,
  views: NonNegInt,
  reach: NonNegInt,
  impressions: NonNegInt,
  interactions: NonNegInt,
  followers: NonNegInt.nullable(),
});
export type SocialDailyPoint = z.infer<typeof SocialDailyPoint>;

export const SocialAnalyticsResponse = z.object({
  businessId: BusinessId,
  generatedAt: IsoDate,
  isExample: z.boolean().default(false),
  period: z.object({
    start: IsoDate,
    end: IsoDate,
    days: z.number().int().positive(),
  }),
  socialLinks: SocialLinks.default({}),
  integrations: z.array(IntegrationSummary),
  summary: z.object({
    followers: PeriodMetric,
    reach: PeriodMetric,
    impressions: PeriodMetric,
    views: PeriodMetric,
    interactions: PeriodMetric,
    avgRetentionPct: z.number().min(0).max(100).nullable(),
  }),
  daily: z.array(SocialDailyPoint),
  byPlatform: z.array(SocialPlatformRollup),
  topPosts: z.array(AnalyticsPostSnapshot),
});
export type SocialAnalyticsResponse = z.infer<typeof SocialAnalyticsResponse>;

export const WebMetricItem = z.object({
  label: z.string(),
  value: z.number().nonnegative(),
});
export type WebMetricItem = z.infer<typeof WebMetricItem>;

export const WebTimeseriesPoint = z.object({
  date: z.string(),
  pageviews: z.number().nonnegative(),
  visitors: z.number().nonnegative(),
});
export type WebTimeseriesPoint = z.infer<typeof WebTimeseriesPoint>;

export const WebAnalyticsMetrics = z.object({
  visitors: NonNegInt,
  visits: NonNegInt,
  pageviews: NonNegInt,
  bounces: NonNegInt,
  bounceRate: z.number().min(0).max(100),
  totaltime: z.number().nonnegative(),
  avgDurationSec: z.number().nonnegative(),
});
export type WebAnalyticsMetrics = z.infer<typeof WebAnalyticsMetrics>;

export const WebAnalyticsResponse = z.object({
  businessId: BusinessId,
  generatedAt: IsoDate,
  isExample: z.boolean().default(false),
  source: z.literal("Umami"),
  period: z.object({
    start: IsoDate,
    end: IsoDate,
    days: z.number().int().positive(),
  }),
  status: z.enum(["disconnected", "error", "empty", "ready"]),
  mode: z.enum(["cloud", "self_hosted"]).optional(),
  siteId: z.uuid().optional(),
  scriptUrl: z.string().optional(),
  reason: z.enum(["configuration", "access", "unavailable", "invalid_response"]).optional(),
  metrics: WebAnalyticsMetrics.optional(),
  previous: WebAnalyticsMetrics.optional(),
  timeseries: z.array(WebTimeseriesPoint).default([]),
  topPages: z.array(WebMetricItem).default([]),
  referrers: z.array(WebMetricItem).default([]),
  countries: z.array(WebMetricItem).default([]),
  devices: z.array(WebMetricItem).default([]),
});
export type WebAnalyticsResponse = z.infer<typeof WebAnalyticsResponse>;

export const ConnectIntegrationBody = z
  .object({
    redirectUri: z.url({ protocol: /^https?$/ }).optional(),
    channelHandleOrUrl: z.string().trim().min(1).max(300).optional(),
  })
  .strict();
export type ConnectIntegrationBody = z.infer<typeof ConnectIntegrationBody>;

export const ConnectIntegrationResponse = z.object({
  provider: AnalyticsProviderId,
  status: IntegrationStatus,
  authUrl: z.url({ protocol: /^https?$/ }).optional(),
  state: z.string().optional(),
  missingEnv: z.array(z.string()).default([]),
  message: z.string(),
  integration: IntegrationSummary.optional(),
});
export type ConnectIntegrationResponse = z.infer<typeof ConnectIntegrationResponse>;

export const OAuthCallbackResult = z.object({
  provider: AnalyticsProviderId,
  status: IntegrationStatus,
  message: z.string(),
  integration: IntegrationSummary.optional(),
});
export type OAuthCallbackResult = z.infer<typeof OAuthCallbackResult>;

export const CsvImportProvider = z.enum(["meta", "instagram", "facebook", "tiktok", "youtube"]);
export type CsvImportProvider = z.infer<typeof CsvImportProvider>;

export const ImportCsvBody = z
  .object({
    provider: CsvImportProvider,
    csv: z.string().min(1).max(5 * 1024 * 1024),
    fileName: z.string().max(255).optional(),
  })
  .strict();
export type ImportCsvBody = z.infer<typeof ImportCsvBody>;

export const ImportCsvResponse = z.object({
  provider: CsvImportProvider,
  importedDaily: NonNegInt,
  importedPosts: NonNegInt,
  matchedContentCount: NonNegInt,
  warnings: z.array(z.string()).default([]),
});
export type ImportCsvResponse = z.infer<typeof ImportCsvResponse>;

export const SyncAnalyticsBody = z
  .object({
    providers: z.array(AnalyticsProviderId).optional(),
  })
  .strict();
export type SyncAnalyticsBody = z.infer<typeof SyncAnalyticsBody>;

export const SyncAnalyticsResponse = z.object({
  syncedAt: IsoDate,
  results: z.array(
    z.object({
      provider: AnalyticsProviderId,
      status: IntegrationStatus,
      importedDaily: NonNegInt,
      importedPosts: NonNegInt,
      message: z.string().optional(),
    }),
  ),
});
export type SyncAnalyticsResponse = z.infer<typeof SyncAnalyticsResponse>;

export const SaveUmamiConfigBody = z
  .object({
    enabled: z.boolean(),
    mode: z.enum(["cloud", "self_hosted"]).default("cloud"),
    websiteId: z.uuid().optional(),
    apiKey: z.string().trim().min(1).max(512).optional(),
    apiBaseUrl: z.url({ protocol: /^https?$/ }).optional(),
    scriptUrl: z.url({ protocol: /^https?$/ }).optional(),
    token: z.string().trim().min(1).max(2048).optional(),
    username: z.string().trim().min(1).max(255).optional(),
    password: z.string().min(1).max(255).optional(),
    domain: z.string().trim().min(1).max(255).optional(),
    createWebsite: z.boolean().default(false),
    rebuild: z.boolean().default(true),
  })
  .strict();
export type SaveUmamiConfigBody = z.infer<typeof SaveUmamiConfigBody>;

export const SaveUmamiConfigResponse = z.object({
  umami: UmamiWebsiteConfig,
  integration: IntegrationSummary,
  buildJob: JobHandle.optional(),
  message: z.string(),
});
export type SaveUmamiConfigResponse = z.infer<typeof SaveUmamiConfigResponse>;
