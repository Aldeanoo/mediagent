import { createHash } from "node:crypto";
import {
  AnalyticsPlatform, formatSocialLinkDisplay,
  type AnalyticsDailySnapshot, type AnalyticsIngestBatch, type AnalyticsPostSnapshot,
  type AnalyticsReading, type Business, type ExtensionProfile,
} from "@mos/schemas";
import type { AnalyticsStore } from "./types.ts";

export const extensionName = "Extensión de Marketing OS";
export const dailyAtLocal = "08:00";

const domains = {
  instagram: "instagram.com", facebook: "facebook.com", tiktok: "tiktok.com", youtube: "youtube.com",
};

export function canonicalProfile(platform: ExtensionProfile["platform"], raw: string): string | undefined {
  const url = URL.parse(raw);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) return;
  const domain = domains[platform];
  if (![domain, "www." + domain, "m." + domain].includes(url.hostname)) return;
  const segments = url.pathname.split("/").filter(Boolean);
  const first = segments[0];
  if (!first || !/^@?[\w.-]+$/.test(first)) return;
  if (platform === "youtube") {
    if (first.startsWith("@")) return `https://www.${domain}/${first}`;
    const second = segments[1];
    if (["channel", "user", "c"].includes(first) && second && /^[\w.-]+$/.test(second)) {
      return `https://www.${domain}/${first}/${second}`;
    }
    return;
  }
  if (platform === "tiktok" && !first.startsWith("@")) return;
  if (platform === "instagram" && ["p", "reel", "stories", "accounts", "explore"].includes(first)) return;
  if (platform === "facebook" && first === "profile.php") {
    const id = url.searchParams.get("id");
    return id && /^\d+$/.test(id) ? `https://www.${domain}/profile.php?id=${id}` : undefined;
  }
  return `https://www.${domain}/${first}`;
}

export function analyticsProfiles(business: Business): Array<ExtensionProfile & { name: string }> {
  const profiles = new Map<string, ExtensionProfile & { name: string }>();
  const accounts = [
    { name: business.name, socialLinks: { ...business.contact.social, ...business.socialLinks }, isOwn: true },
    ...(business.competitors ?? []).map((competitor) => ({ ...competitor, isOwn: false })),
  ];
  for (const { name, socialLinks, isOwn } of accounts) {
    for (const platform of AnalyticsPlatform.options) {
      const link = socialLinks[platform];
      const profileUrl = link && canonicalProfile(platform, link);
      if (!profileUrl || profiles.has(profileUrl)) continue;
      const handle = formatSocialLinkDisplay(platform, profileUrl) ?? profileUrl;
      profiles.set(profileUrl, { name, platform, profileUrl, handle, isOwn, enabled: true });
    }
  }
  return [...profiles.values()];
}

function snapshotId(...parts: string[]) {
  return "snp_" + createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 26).toUpperCase();
}

export async function ingestAnalytics(store: AnalyticsStore, business: Business, batch: AnalyticsIngestBatch) {
  const collectedAt = new Date(batch.collectedAt).toISOString();
  const date = collectedAt.slice(0, 10);
  const source = batch.source === "csv" ? "csv_import" : batch.source;
  const known = new Map(analyticsProfiles(business).map((profile) => [profile.profileUrl, profile]));
  const daily = new Map<string, AnalyticsDailySnapshot>();
  const posts = new Map<string, AnalyticsPostSnapshot>();
  const warnings: string[] = [];
  let accepted = 0;
  for (const item of batch.items) {
    const profileUrl = canonicalProfile(item.platform, item.profileUrl);
    if (!profileUrl) {
      warnings.push(`Se omitió un perfil de ${item.platform} con enlace no válido.`);
      continue;
    }
    const configured = known.get(profileUrl);
    const isOwn = configured?.isOwn ?? item.isOwn;
    const { posts: publications, ...metadata } = item;
    const reading = { ...metadata, profileUrl, isOwn, source: batch.source, collectedAt };
    const profileId = snapshotId(business.id, source, profileUrl, collectedAt);
    const details = item.status === "ok";
    daily.set(profileId, {
      id: profileId, businessId: business.id, provider: item.platform, source, date, reading,
      followers: details ? item.profile?.followers : undefined, capturedAt: collectedAt,
    });
    accepted++;
    if (!details) {
      warnings.push(`${item.platform} · ${item.handle}: ${item.status}`);
      continue;
    }
    for (const post of publications) {
      const id = snapshotId(business.id, source, profileUrl, date, post.externalId);
      const { avgWatchTimeSec, caption, ...fields } = post;
      posts.set(id, {
        ...fields, id, businessId: business.id, provider: item.platform, source, profileUrl, isOwn,
        title: caption?.trim().slice(0, 140) || post.externalId, avgWatchSec: avgWatchTimeSec,
        publishedAt: post.publishedAt ? new Date(post.publishedAt).toISOString() : undefined,
        capturedAt: collectedAt,
        interactions: [post.likes, post.comments, post.shares, post.saves].some((value) => value !== undefined)
          ? (post.likes ?? 0) + (post.comments ?? 0) + (post.shares ?? 0) + (post.saves ?? 0) : undefined,
      });
    }
  }
  await store.upsertPostSnapshots([...posts.values()]);
  await store.upsertDailySnapshots([...daily.values()]);
  return { accepted, snapshotIds: [...daily.keys(), ...posts.keys()], warnings };
}

const priority: Record<AnalyticsPostSnapshot["source"], number> = {
  csv_import: 4, extension: 3, oauth_api: 2, public_api: 1, ytdlp: 1, instaloader: 1,
};

export function latestPosts(posts: AnalyticsPostSnapshot[]) {
  const result = new Map<string, AnalyticsPostSnapshot>();
  for (const post of [...posts].sort((a, b) => priority[b.source] - priority[a.source] || b.capturedAt.localeCompare(a.capturedAt))) {
    const key = `${post.provider}:${post.externalId}`;
    if (!result.has(key)) result.set(key, post);
  }
  return [...result.values()];
}

export function compareProfiles(business: Business, readings: AnalyticsReading[], posts: AnalyticsPostSnapshot[], start: string, days: number) {
  return analyticsProfiles(business).map((profile) => {
    const successes = readings.filter((reading) => reading.profileUrl === profile.profileUrl && reading.status === "ok");
    const counts = successes.filter((reading) => reading.profile?.followers !== undefined);
    const current = counts[0];
    const previous = counts.find((reading) => reading.collectedAt < start && reading.collectedAt < (current?.collectedAt ?? ""));
    const publications = latestPosts(posts.filter((post) => (post.profileUrl === profile.profileUrl || (!post.profileUrl && profile.isOwn && post.provider === profile.platform)) && (post.publishedAt ?? post.capturedAt) >= start));
    const views = publications.map((post) => post.views).filter((value) => value !== undefined);
    const followerCount = current?.profile?.followers;
    const previousCount = previous?.profile?.followers;
    return {
      ...profile,
      followers: followerCount,
      growth: followerCount === undefined || previousCount === undefined ? undefined : followerCount - previousCount,
      averageViews: views.length ? views.reduce((sum, value) => sum + value, 0) / views.length : undefined,
      postsPerWeek: publications.some((post) => post.publishedAt)
        ? publications.filter((post) => post.publishedAt).length * 7 / days : undefined,
      source: (current ?? successes[0])?.source ?? (publications[0]?.source === "csv_import" ? "csv" : undefined),
      collectedAt: (current ?? successes[0])?.collectedAt ?? publications[0]?.capturedAt,
    };
  });
}
