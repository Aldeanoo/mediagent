import { z } from "zod";
import { AnalyticsComparison, AnalyticsPublicationType, AnalyticsReading } from "./analytics-ingest.ts";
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
  "extension",
  "ytdlp",
  "instaloader",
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
  reading: AnalyticsReading.optional(),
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
  source: AnalyticsDataSource.exclude(["umami_api"]),
  profileUrl: z.string().optional(),
  isOwn: z.boolean().optional(),
  type: AnalyticsPublicationType.optional(),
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
  capturedAt: IsoDate.optional(),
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

export const SocialMetricProvenance = z.object({
  sources: z.array(AnalyticsDataSource),
  capturedAt: IsoDate,
});
export type SocialMetricProvenance = z.infer<typeof SocialMetricProvenance>;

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
  provenance: z.object({
    followers: SocialMetricProvenance.optional(),
    reach: SocialMetricProvenance.optional(),
    impressions: SocialMetricProvenance.optional(),
    views: SocialMetricProvenance.optional(),
    interactions: SocialMetricProvenance.optional(),
    retentionPct: SocialMetricProvenance.optional(),
  }).optional(),
  readings: z.array(AnalyticsReading).optional(),
  comparison: z.array(AnalyticsComparison).optional(),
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

export const WebAnalyticsRangePreset = z.enum(["24h", "7d", "30d", "90d", "custom"]);
export type WebAnalyticsRangePreset = z.infer<typeof WebAnalyticsRangePreset>;

export const WebAnalyticsCompareMode = z.enum(["prev", "none"]);
export type WebAnalyticsCompareMode = z.infer<typeof WebAnalyticsCompareMode>;

export const WebAnalyticsFilters = z.object({
  range: WebAnalyticsRangePreset.optional(),
  days: z.enum(["1", "7", "30", "90"]).optional(),
  startAt: z.string().trim().min(1).max(40).optional(),
  endAt: z.string().trim().min(1).max(40).optional(),
  compare: WebAnalyticsCompareMode.optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  path: z.string().trim().min(1).max(300).optional(),
  referrer: z.string().trim().min(1).max(255).optional(),
  country: z.string().trim().min(1).max(64).optional(),
  region: z.string().trim().min(1).max(120).optional(),
  city: z.string().trim().min(1).max(120).optional(),
  device: z.string().trim().min(1).max(64).optional(),
  browser: z.string().trim().min(1).max(64).optional(),
  os: z.string().trim().min(1).max(64).optional(),
  language: z.string().trim().min(1).max(64).optional(),
  utmSource: z.string().trim().min(1).max(120).optional(),
  utmMedium: z.string().trim().min(1).max(120).optional(),
  utmCampaign: z.string().trim().min(1).max(120).optional(),
  event: z.string().trim().min(1).max(120).optional(),
  hostname: z.string().trim().min(1).max(255).optional(),
}).strict();
export type WebAnalyticsFilters = z.infer<typeof WebAnalyticsFilters>;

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
  unit: z.enum(["hour", "day", "month"]).optional(),
  compareEnabled: z.boolean().optional(),
  activeVisitors: NonNegInt.optional(),
  appliedFilters: WebAnalyticsFilters.optional(),
  status: z.enum(["disconnected", "error", "empty", "ready"]),
  mode: z.enum(["cloud", "self_hosted"]).optional(),
  siteId: z.uuid().optional(),
  scriptUrl: z.string().optional(),
  reason: z.enum(["configuration", "access", "unavailable", "invalid_response"]).optional(),
  metrics: WebAnalyticsMetrics.optional(),
  previous: WebAnalyticsMetrics.optional(),
  timeseries: z.array(WebTimeseriesPoint).default([]),
  previousTimeseries: z.array(WebTimeseriesPoint).optional(),
  topPages: z.array(WebMetricItem).default([]),
  referrers: z.array(WebMetricItem).default([]),
  countries: z.array(WebMetricItem).default([]),
  devices: z.array(WebMetricItem).default([]),
  browsers: z.array(WebMetricItem).optional(),
  operatingSystems: z.array(WebMetricItem).optional(),
  events: z.array(WebMetricItem).optional(),
  regions: z.array(WebMetricItem).optional(),
  cities: z.array(WebMetricItem).optional(),
  languages: z.array(WebMetricItem).optional(),
  hostnames: z.array(WebMetricItem).optional(),
  utmSources: z.array(WebMetricItem).optional(),
  utmMediums: z.array(WebMetricItem).optional(),
  utmCampaigns: z.array(WebMetricItem).optional(),
});
export type WebAnalyticsResponse = z.infer<typeof WebAnalyticsResponse>;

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

export const AnalyticsFileImportBody = z.object({
  confirm: z.boolean().default(false),
  providerHint: CsvImportProvider.optional(),
  files: z.array(z.object({ name: z.string().min(1).max(255), base64: z.base64().min(1).max(11_184_812) })).min(1).max(10),
});
export type AnalyticsFileImportBody = z.infer<typeof AnalyticsFileImportBody>;
export const AnalyticsFileImportResult = z.object({
  files: z.array(z.object({
    fileName: z.string(), provider: CsvImportProvider.optional(), rows: NonNegInt, posts: NonNegInt,
    periodStart: IsoDay.optional(), periodEnd: IsoDay.optional(), warnings: z.array(z.string()),
  })),
  saved: z.boolean(),
});
export type AnalyticsFileImportResult = z.infer<typeof AnalyticsFileImportResult>;
