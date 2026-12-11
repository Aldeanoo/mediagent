import { z } from "zod";
import { BusinessId, IsoDate, SnapshotId } from "./ids.ts";

export const ANALYTICS_EXTENSION_NAME = "Extensión de Marketing OS";

export const AnalyticsPlatform = z.enum(["instagram", "tiktok", "youtube", "facebook"]);
export const AnalyticsIngestSource = z.enum(["extension", "ytdlp", "instaloader", "csv"]);
const Count = z.number().int().nonnegative();
const Url = z.url({ protocol: /^https?$/ });
const PeriodDate = z.union([z.iso.date(), IsoDate]);

export const AnalyticsPublicationType = z.enum(["reel", "video", "short", "post", "carousel", "story", "live"]);

const AnalyticsIngestPost = z.object({
  url: Url,
  externalId: z.string().min(1),
  publishedAt: IsoDate.optional(),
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

export const AnalyticsIngestItem = z.object({
  platform: AnalyticsPlatform,
  profileUrl: Url,
  handle: z.string().min(1),
  isOwn: z.boolean(),
  status: z.enum(["ok", "login_wall", "captcha", "not_found", "error"]),
  message: z.string().optional(),
  profile: z.object({
    followers: Count.optional(),
    following: Count.optional(),
    posts: Count.optional(),
    totalLikes: Count.optional(),
    totalViews: Count.optional(),
  }).optional(),
  accountInsights: z.object({
    periodStart: PeriodDate,
    periodEnd: PeriodDate,
    reach: Count.optional(),
    impressions: Count.optional(),
    views: Count.optional(),
    profileVisits: Count.optional(),
    newFollowers: Count.optional(),
    interactions: Count.optional(),
  }).optional(),
  posts: z.array(AnalyticsIngestPost).max(100),
});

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

export const ExtensionProfile = AnalyticsIngestItem.pick({ platform: true, profileUrl: true, handle: true, isOwn: true })
  .extend({ enabled: z.boolean() });
export type ExtensionProfile = z.infer<typeof ExtensionProfile>;

export const ExtensionConfig = z.object({
  businesses: z.array(z.object({ businessId: BusinessId, name: z.string(), profiles: z.array(ExtensionProfile) })),
  schedule: z.object({ dailyAtLocal: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/) }),
  apiVersion: z.literal(1),
});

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
