import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { AnalyticsIngestBatch } from "../src/contract.ts";
import { readDocument } from "../src/extractors/index.ts";
import { count, duration, percent } from "../src/extractors/reading.ts";
import type { PageRequest, ProfileIdentity } from "../src/extractors/types.ts";
import { postFromUrl, profileUrlFor } from "../src/extractors/urls.ts";

const youtube: ProfileIdentity = { platform: "youtube", handle: "@sample-studio", profileUrl: "https://www.youtube.com/@sample-studio", isOwn: true };
const tiktok: ProfileIdentity = { platform: "tiktok", handle: "@sample_studio", profileUrl: "https://www.tiktok.com/@sample_studio", isOwn: true };
const instagram: ProfileIdentity = { platform: "instagram", handle: "@sample_studio", profileUrl: "https://www.instagram.com/sample_studio/", isOwn: true };
const facebook: ProfileIdentity = { platform: "facebook", handle: "sample_studio", profileUrl: "https://www.facebook.com/sample_studio", isOwn: true };
const profiles = { youtube, tiktok, instagram, facebook };

function read(
  fixture: string,
  profile: ProfileIdentity,
  page: PageRequest = { kind: "profile", url: profile.profileUrl + (profile.platform === "youtube" ? "/videos" : "") },
  html = readFileSync(new URL(`./fixtures/${fixture}.html`, import.meta.url), "utf8"),
) {
  const dom = new JSDOM(html, { url: page.url });
  try {
    const result = readDocument(dom.window.document, profile, page);
    AnalyticsIngestBatch.parse({ source: "extension", collectedAt: "2026-01-29T11:00:00Z", items: [result.item] });
    return result;
  } finally {
    dom.window.close();
  }
}

describe("localized numeric metrics", () => {
  it.each([
    ["1,2 mil seguidores", 1_200], ["1.2K", 1_200], ["3,4 M", 3_400_000],
    ["12.345 visualizaciones", 12_345], ["12 345", 12_345], ["12,345", 12_345],
    ["2,1 mil millones", 2_100_000_000], ["1,4 mila", 1_400], [0, 0],
    ["–", undefined], ["12,5%", undefined], ["-5", undefined], [Number.NaN, undefined],
  ])("converts %s to %s", (source, expected) => {
    expect(count(source)).toBe(expected);
  });

  it("reads neutral durations and percentages", () => {
    expect(duration("1:01:07")).toBe(3667);
    expect(duration("14,2 s")).toBe(14.2);
    expect(percent("61,4 %")).toBe(61.4);
    expect(percent("104%")).toBeUndefined();
  });
});

it("reads YouTube header, grid, watch page and channel/video Studio analytics", () => {
  const result = read("youtube-profile", youtube);
  expect(result.item.profile).toMatchObject({ followers: 1200, posts: 14 });
  expect(result.item.posts).toMatchObject([{ externalId: "AaFixture01", views: 3400, likes: 13, comments: 2 }]);
  const watch = postFromUrl("youtube", "https://www.youtube.com/watch?v=AaFixture01")!;
  expect(read("youtube-watch", youtube, { url: watch.url, kind: "post", post: watch }).item.posts[0]).toMatchObject({
    views: 3650, likes: 19, publishedAt: "2026-01-03T10:00:00.000Z",
  });
  const account = result.next.find(({ kind }) => kind === "account")!;
  const studio = read("youtube-studio", youtube, account);
  expect(studio.item.accountInsights).toMatchObject({ periodStart: "2026-01-01", periodEnd: "2026-01-28", views: 8600, impressions: 17000, newFollowers: 17 });
  const content = read("youtube-studio-content", youtube, studio.next[0]!);
  expect(content.item.posts[0]).toMatchObject({ views: 3400, likes: 13, comments: 2 });
  const video = read("youtube-studio-video", youtube, content.next[0]!);
  expect(video.item.posts[0]).toMatchObject({ avgWatchTimeSec: 68, retentionPct: 61.4 });
});

it("reads TikTok embedded stats and selects only posts by the configured user", () => {
  const result = read("tiktok-profile", tiktok);
  expect(result.item.profile).toEqual({ followers: 1200, following: 38, posts: 21, totalLikes: 3_400_000 });
  expect(result.item.posts).toMatchObject([{ views: 15000, likes: 1350, comments: 48, shares: 17 }]);
  expect(result.item.posts[0]?.saves).toBeUndefined();
  expect(JSON.stringify(result)).not.toContain("synthetic-sentinel");
  const post = result.item.posts[0]!;
  expect(read("tiktok-video", tiktok, { kind: "post", url: post.url, post }).item.posts[0]).toMatchObject({ views: 18300, likes: 1550, shares: 21 });
});

it("reads verified TikTok Studio metrics and curated content links", () => {
  const account = read("tiktok-profile", tiktok).next.find(({ kind }) => kind === "account")!;
  const studio = read("tiktok-studio", tiktok, account);
  expect(studio.item.accountInsights).toMatchObject({ views: 12500, profileVisits: 189, newFollowers: 31 });
  const listing = read("tiktok-studio-content", tiktok, studio.next[0]!);
  expect(listing.item.posts[0]).toMatchObject({ views: 15100, saves: 37 });
  const insight = listing.next[0]!;
  expect(read("tiktok-studio-video", tiktok, insight).item.posts[0]).toMatchObject({ avgWatchTimeSec: 18.5, retentionPct: 42 });
  const wrongAccount = read("tiktok-studio", { ...tiktok, handle: "another_fixture" }, account);
  expect(wrongAccount.item.status).toBe("error");
  expect(wrongAccount.item.accountInsights).toBeUndefined();
  expect(wrongAccount.next).toEqual([]);
});

it("reads Instagram profile, reel, professional dashboard and reel insights", () => {
  const profile = read("instagram-profile", instagram);
  expect(profile.item.profile).toEqual({ followers: 1205, following: 38, posts: 15 });
  expect(profile.item.posts).toMatchObject([{ externalId: "FixtureReel", type: "reel", views: 3500, likes: 85, comments: 13 }]);
  const account = profile.next.find(({ kind }) => kind === "account")!;
  expect(read("instagram-professional", instagram, account).item.accountInsights).toMatchObject({ reach: 8200, interactions: 449 });
  const reelPage = profile.next.find(({ kind }) => kind === "post")!;
  expect(reelPage.url).toBe("https://www.instagram.com/reel/FixtureReel/");
  const reel = read("instagram-reel", instagram, reelPage);
  expect(reel.item.posts).toMatchObject([{ views: 3560, likes: 87, comments: 14 }]);
  expect(reel.next[0]?.url).toBe("https://www.instagram.com/insights/media/710000001/");
  const insight = read("instagram-reel-insights", instagram, reel.next[0]!);
  expect(insight.item.posts[0]).toMatchObject({ reach: 2101, saves: 21, shares: 31, avgWatchTimeSec: 14.2 });
});

it("reads Facebook page, page-only public posts and selected Business Suite asset", () => {
  const result = read("facebook-profile", facebook);
  expect(result.item.profile).toMatchObject({ followers: 4700, totalLikes: 4600 });
  expect(result.item.posts).toMatchObject([{ externalId: "790000002", likes: 91, comments: 21, shares: 12 }]);
  const panel = result.next.find(({ kind }) => kind === "account")!;
  const business = read("facebook-business", facebook, panel);
  expect(business.item.accountInsights).toMatchObject({ reach: 9500, interactions: 506, newFollowers: 61 });
  expect(read("facebook-business-content", facebook, business.next[0]!).item.posts).toMatchObject([{ reach: 1100, views: 1470, avgWatchTimeSec: 23 }]);
  expect(read("facebook-business", facebook, { ...panel, accountId: "790000099" }).item.accountInsights).toBeUndefined();
});

it.each(Object.entries(profiles))("never discovers private pages for a competitor on %s", (platform, profile) => {
  const result = read(`${platform}-profile`, { ...profile, isOwn: false });
  expect(result.item.status).toBe("ok");
  expect(result.next.every(({ kind }) => kind === "listing" || kind === "post")).toBe(true);
});

it.each([
  ["captcha", "captcha"],
  ["login-wall", "login_wall"],
  ["not-found", "not_found"],
])("reports %s and extracts no data", (fixture, status) => {
  expect(read(fixture, instagram)).toMatchObject({ item: { status, posts: [] }, next: [] });
});

it("falls back to profile HTML with counters in the Instagram description", () => {
  const html = `<meta property="og:description" content="1,2 mil seguidores, 38 seguidos, 15 publicaciones – Instagram">
    <main><article><a href="/p/FixturePost">Foto</a></article></main>`;
  const result = read("instagram-profile", instagram, { kind: "profile", url: instagram.profileUrl }, html);
  expect(result.item.profile).toEqual({ followers: 1200, following: 38, posts: 15 });
  expect(result.item.posts[0]?.externalId).toBe("FixturePost");
});

it("rejects foreign profile URLs and removes tracking and fragments", () => {
  expect(profileUrlFor("instagram", "https://www.instagram.com.example.net/sample_studio")).toBeUndefined();
  expect(profileUrlFor("instagram", "https://www.instagram.com/accounts/login/")).toBeUndefined();
  expect(profileUrlFor("facebook", "https://www.facebook.com/profile.php?id=790000001&secret=fixture#fragment"))
    .toBe("https://www.facebook.com/profile.php?id=790000001");
  expect(postFromUrl("youtube", "https://youtube.com/watch?v=AaFixture01&auth=fixture#note")?.url)
    .toBe("https://www.youtube.com/watch?v=AaFixture01");
});
