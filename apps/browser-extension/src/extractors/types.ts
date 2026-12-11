import type { AccountInsights, AnalyticsItem, Platform, Post } from "../contract.ts";

export type ProfileIdentity = Pick<AnalyticsItem, "platform" | "profileUrl" | "handle" | "isOwn">;
export type PageKind = "profile" | "listing" | "post" | "account" | "content" | "insight";
export type PageRequest = {
  url: string;
  kind: PageKind;
  accountId?: string;
  post?: Pick<Post, "externalId" | "url" | "type">;
};
export type PageReading = {
  item: AnalyticsItem;
  next: PageRequest[];
};
export type PageContext = {
  document: Document;
  profile: ProfileIdentity;
  page: PageRequest;
  roots: unknown[];
  item: AnalyticsItem;
  next: PageRequest[];
};
export type SiteReader = (context: PageContext) => void;
export type InsightMetrics = Omit<AccountInsights, "periodStart" | "periodEnd">;
export type PostMetrics = Pick<Post, "views" | "likes" | "comments" | "shares" | "saves" | "reach" | "avgWatchTimeSec" | "retentionPct">;
export type PostLocator = (platform: Platform, value: string) => PageRequest["post"];
