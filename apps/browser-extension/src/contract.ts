import { z } from "zod";

export const Platform = z.enum(["instagram", "tiktok", "youtube", "facebook"]);
export type Platform = z.infer<typeof Platform>;
export const DailyTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const IsoTimestamp = z.iso.datetime({ offset: true });
const PeriodDate = z.union([z.iso.date(), IsoTimestamp]);
const Count = z.number().int().nonnegative();

export const PairRequest = z.object({ code: z.string().min(1) });
export const PairResponse = z.object({ token: z.string().min(1), apiBaseUrl: z.url() });
const ProfileIdentity = z.object({
  platform: Platform,
  profileUrl: z.url(),
  handle: z.string().min(1),
  isOwn: z.boolean(),
});
export const ConfiguredProfile = ProfileIdentity.extend({ enabled: z.boolean() });
export type ConfiguredProfile = z.infer<typeof ConfiguredProfile>;
export const ExtensionConfig = z.object({
  businesses: z.array(z.object({
    businessId: z.string().min(1),
    name: z.string(),
    profiles: z.array(ConfiguredProfile),
  })),
  schedule: z.object({ dailyAtLocal: DailyTime }),
  apiVersion: z.literal(1),
});
export type ExtensionConfig = z.infer<typeof ExtensionConfig>;

export const CollectionStatus = z.enum(["ok", "login_wall", "captcha", "not_found", "error"]);
export type CollectionStatus = z.infer<typeof CollectionStatus>;
export const ProfileMetrics = z.object({
  followers: Count.optional(),
  following: Count.optional(),
  posts: Count.optional(),
  totalLikes: Count.optional(),
  totalViews: Count.optional(),
});
export type ProfileMetrics = z.infer<typeof ProfileMetrics>;
export const AccountInsights = z.object({
  periodStart: PeriodDate,
  periodEnd: PeriodDate,
  reach: Count.optional(),
  impressions: Count.optional(),
  views: Count.optional(),
  profileVisits: Count.optional(),
  newFollowers: Count.optional(),
  interactions: Count.optional(),
});
export type AccountInsights = z.infer<typeof AccountInsights>;
export const PostType = z.enum(["reel", "video", "short", "post", "carousel", "story", "live"]);
export const Post = z.object({
  url: z.url(),
  externalId: z.string().min(1),
  publishedAt: IsoTimestamp.optional(),
  caption: z.string().optional(),
  type: PostType,
  views: Count.optional(),
  likes: Count.optional(),
  comments: Count.optional(),
  shares: Count.optional(),
  saves: Count.optional(),
  reach: Count.optional(),
  avgWatchTimeSec: z.number().nonnegative().optional(),
  retentionPct: z.number().min(0).max(100).optional(),
});
export type Post = z.infer<typeof Post>;
export const AnalyticsItem = ProfileIdentity.extend({
  status: CollectionStatus,
  message: z.string().optional(),
  profile: ProfileMetrics.optional(),
  accountInsights: AccountInsights.optional(),
  posts: z.array(Post).max(100),
});
export type AnalyticsItem = z.infer<typeof AnalyticsItem>;
export const AnalyticsIngestBatch = z.object({
  source: z.literal("extension"),
  collectedAt: IsoTimestamp,
  items: z.array(AnalyticsItem).max(50),
});
export const IngestResponse = z.object({
  accepted: Count,
  snapshotIds: z.array(z.string()),
  warnings: z.array(z.string()),
});
export const ExternalRequest = z.discriminatedUnion("type", [
  z.object({ type: z.literal("mos.sync_now"), businessId: z.string().min(1).optional() }),
  z.object({ type: z.literal("mos.status") }),
]);
