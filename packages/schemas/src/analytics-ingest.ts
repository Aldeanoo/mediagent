import { z } from "zod";
import { BusinessId, IsoDate, SnapshotId } from "./ids.ts";

export const ANALYTICS_EXTENSION_NAME = "Extensión de Marketing OS";
export const ANALYTICS_EXTENSION_ID = "boaceooedcmicgcmfklgcomgafdhddbc" as const;

export const AnalyticsPlatform = z.enum(["instagram", "tiktok", "youtube", "facebook"]);
export type AnalyticsPlatform = z.infer<typeof AnalyticsPlatform>;
export const AnalyticsIngestSource = z.enum(["extension", "ytdlp", "instaloader", "csv"]);
export type AnalyticsIngestSource = z.infer<typeof AnalyticsIngestSource>;
export const AnalyticsCollectionStatus = z.enum(["ok", "login_wall", "captcha", "not_found", "error"]);
export type AnalyticsCollectionStatus = z.infer<typeof AnalyticsCollectionStatus>;
export const ExtensionDailyTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const Count = z.number().int().nonnegative();
const Url = z.url({ protocol: /^https?$/ });
const PeriodDate = z.union([z.iso.date(), IsoDate]);

export const AnalyticsPublicationType = z.enum(["reel", "video", "short", "post", "carousel", "story", "live"]);
export type AnalyticsPublicationType = z.infer<typeof AnalyticsPublicationType>;

export const AnalyticsProfileMetrics = z.object({
  followers: Count.optional(),
  following: Count.optional(),
  posts: Count.optional(),
  totalLikes: Count.optional(),
  totalViews: Count.optional(),
});
export type AnalyticsProfileMetrics = z.infer<typeof AnalyticsProfileMetrics>;

export const AnalyticsAccountInsights = z.object({
  periodStart: PeriodDate,
  periodEnd: PeriodDate,
  reach: Count.optional(),
  impressions: Count.optional(),
  views: Count.optional(),
  profileVisits: Count.optional(),
  newFollowers: Count.optional(),
  interactions: Count.optional(),
});
export type AnalyticsAccountInsights = z.infer<typeof AnalyticsAccountInsights>;

export const AnalyticsIngestPost = z.object({
  url: Url,
  externalId: z.string().min(1),
  publishedAt: PeriodDate.optional(),
  caption: z.string().optional(),
  type: AnalyticsPublicationType,
  views: Count.optional(),
  likes: Count.optional(),
  comments: Count.optional(),
  shares: Count.optional(),
  saves: Count.optional(),
  reach: Count.optional(),
  avgWatchTimeSec: z.number().nonnegative().optional(),
  retentionPct: z.number().min(0).max(100).optional(),
});
export type AnalyticsIngestPost = z.infer<typeof AnalyticsIngestPost>;

export const AnalyticsIngestItem = z.object({
  platform: AnalyticsPlatform,
  profileUrl: Url,
  handle: z.string(),
  isOwn: z.boolean(),
  status: AnalyticsCollectionStatus,
  message: z.string().optional(),
  profile: AnalyticsProfileMetrics.optional(),
  accountInsights: AnalyticsAccountInsights.optional(),
  posts: z.array(AnalyticsIngestPost).max(100),
});
export type AnalyticsIngestItem = z.infer<typeof AnalyticsIngestItem>;

export const AnalyticsIngestBatch = z.object({
  source: AnalyticsIngestSource,
  collectedAt: IsoDate,
  items: z.array(AnalyticsIngestItem).max(50),
});
export type AnalyticsIngestBatch = z.infer<typeof AnalyticsIngestBatch>;

export const AnalyticsIngestResponse = z.object({
  accepted: Count,
  snapshotIds: z.array(SnapshotId),
  warnings: z.array(z.string()),
});
export type AnalyticsIngestResponse = z.infer<typeof AnalyticsIngestResponse>;

export const ExtensionProfile = AnalyticsIngestItem.pick({ platform: true, profileUrl: true, handle: true, isOwn: true })
  .extend({ enabled: z.boolean() });
export type ExtensionProfile = z.infer<typeof ExtensionProfile>;

export const ExtensionConfig = z.object({
  businesses: z.array(z.object({ businessId: BusinessId, name: z.string(), profiles: z.array(ExtensionProfile) })),
  schedule: z.object({ dailyAtLocal: ExtensionDailyTime }),
  apiVersion: z.literal(1),
});
export type ExtensionConfig = z.infer<typeof ExtensionConfig>;

export const ExtensionPairRequest = z.object({ code: z.string().trim().length(8) });
export type ExtensionPairRequest = z.infer<typeof ExtensionPairRequest>;

export const ExtensionPairResponse = z.object({ token: z.string().min(1), apiBaseUrl: z.url() });
export type ExtensionPairResponse = z.infer<typeof ExtensionPairResponse>;

export const ExtensionExternalRequest = z.discriminatedUnion("type", [
  z.object({ type: z.literal("mos.sync_now"), businessId: BusinessId.optional() }),
  z.object({ type: z.literal("mos.status") }),
]);
export type ExtensionExternalRequest = z.infer<typeof ExtensionExternalRequest>;

export const ExtensionExternalNetworkResult = z.object({
  platform: AnalyticsPlatform,
  status: z.union([AnalyticsCollectionStatus, z.literal("skipped")]),
  profiles: Count,
});
export type ExtensionExternalNetworkResult = z.infer<typeof ExtensionExternalNetworkResult>;

export const ExtensionExternalStatus = z.object({
  paired: z.boolean(),
  lastRunAt: IsoDate.nullable(),
  lastResults: z.array(ExtensionExternalNetworkResult),
});
export type ExtensionExternalStatus = z.infer<typeof ExtensionExternalStatus>;

export const ExtensionExternalSyncResponse = z.object({
  started: z.boolean(),
  reason: z.string().optional(),
});
export type ExtensionExternalSyncResponse = z.infer<typeof ExtensionExternalSyncResponse>;

export const AnalyticsReading = AnalyticsIngestItem.omit({ posts: true }).extend({
  source: AnalyticsIngestSource,
  collectedAt: IsoDate,
});
export type AnalyticsReading = z.infer<typeof AnalyticsReading>;

export const AnalyticsComparison = ExtensionProfile.extend({
  name: z.string(),
  followers: Count.optional(),
  growth: z.number().int().optional(),
  averageViews: z.number().nonnegative().optional(),
  postsPerWeek: z.number().nonnegative().optional(),
  source: AnalyticsIngestSource.optional(),
  collectedAt: IsoDate.optional(),
});
