import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Business, ContentItem, newId } from "@mos/schemas";
import { Workspace } from "@mos/workspace";
import {
  LocalWorkspaceAnalyticsStore,
  MemoryAnalyticsStore,
  aggregateSocialAnalytics,
  buildMetaConnectUrl,
  buildTikTokConnectUrl,
  createUmamiWebsite,
  exchangeMetaCode,
  exchangeTikTokCode,
  fetchUmamiWebAnalytics,
  loginUmamiSelfHosted,
  metaConfigStatus,
  parseNativeAnalyticsCsv,
  parseYouTubeTarget,
  syncMetaInsights,
  syncTikTokDisplay,
  syncYouTubePublic,
  tiktokConfigStatus,
  toPublicIntegrationSummary,
  youtubeConfigStatus,
} from "../src/index.ts";

const tempDirs: string[] = [];
afterEach(async () => {
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const fixedNow = new Date("2026-12-11T18:00:00.000Z");

function fixtureBusiness(overrides: Partial<Business> = {}): Business {
  return Business.parse({
    id: newId("business"),
    slug: "fuoco-lento",
    name: "Pizzeria Fuoco Lento",
    isExample: true,
    languages: { ui: "es", content: "it" },
    socialLinks: {
      instagram: "@fuocolento.napoli",
      tiktok: "@fuocolento.napoli",
      youtube: "@FuocoLentoTV",
      website: "https://fuocolento.example",
    },
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  });
}

function fixtureContent(businessId: string, title: string): ContentItem {
  return ContentItem.parse({
    id: newId("content"),
    businessId,
    campaignId: newId("campaign"),
    kind: "reel",
    title,
    copy: { caption: `${title}: due pizze, un solo impasto.`, hashtags: [] },
    status: "final_ready",
    createdAt: "2026-12-05T10:00:00.000Z",
    updatedAt: "2026-12-06T10:00:00.000Z",
  });
}

describe("YouTube Data API v3 public provider", () => {
  it("parses handles, URLs, and channel IDs", () => {
    expect(parseYouTubeTarget("@FuocoLentoTV")).toEqual({ kind: "handle", value: "FuocoLentoTV" });
    expect(parseYouTubeTarget("https://youtube.com/@FuocoLentoTV")).toEqual({ kind: "handle", value: "FuocoLentoTV" });
    expect(parseYouTubeTarget("https://www.youtube.com/channel/UC1234567890123456789012")).toEqual({
      kind: "id",
      value: "UC1234567890123456789012",
    });
    expect(youtubeConfigStatus({}).configured).toBe(false);
    expect(youtubeConfigStatus({}).missingEnv).toEqual(["YOUTUBE_API_KEY"]);
  });

  it("fetches public channel stats and latest videos using fixtures and matches contentId", async () => {
    const biz = fixtureBusiness();
    const content = fixtureContent(biz.id, "Dal banco al forno");
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/youtube/v3/channels")) {
        expect(url).toContain("forHandle=FuocoLentoTV");
        expect(url).toContain("key=yt-fixture-key");
        return Response.json({
          items: [
            {
              id: "UC_FUOCO_LENTO_1234567890",
              snippet: { title: "Pizzeria Fuoco Lento", customUrl: "@FuocoLentoTV" },
              statistics: { subscriberCount: "2840", viewCount: "64200", videoCount: "18" },
              contentDetails: { relatedPlaylists: { uploads: "UU_FUOCO_LENTO" } },
            },
          ],
        });
      }
      if (url.includes("/youtube/v3/playlistItems")) {
        return Response.json({
          items: [
            { contentDetails: { videoId: "vid_forno_01" } },
            { contentDetails: { videoId: "vid_impasto_02" } },
          ],
        });
      }
      if (url.includes("/youtube/v3/videos")) {
        return Response.json({
          items: [
            {
              id: "vid_forno_01",
              snippet: { title: "Dal banco al forno · Pizza napoletana", publishedAt: "2026-12-08T17:00:00Z" },
              statistics: { viewCount: "12450", likeCount: "890", commentCount: "47" },
            },
            {
              id: "vid_impasto_02",
              snippet: { title: "Impasto 24 ore a mano", publishedAt: "2026-12-04T19:00:00Z" },
              statistics: { viewCount: "6320", likeCount: "410", commentCount: "22" },
            },
          ],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const result = await syncYouTubePublic({
      env: { YOUTUBE_API_KEY: "yt-fixture-key" },
      business: biz,
      contents: [content],
      fetchImpl: fetchMock,
      now: fixedNow,
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.accountId).toBe("UC_FUOCO_LENTO_1234567890");
    expect(result.accountHandle).toBe("@FuocoLentoTV");
    expect(result.daily).toHaveLength(1);
    expect(result.daily[0]).toMatchObject({
      provider: "youtube",
      source: "public_api",
      followers: 2840,
      views: 64200,
      interactions: 1369,
    });
    expect(result.posts).toHaveLength(2);
    expect(result.posts[0]).toMatchObject({
      externalId: "vid_forno_01",
      contentId: content.id,
      views: 12450,
      likes: 890,
      comments: 47,
      interactions: 937,
    });
    expect(result.posts[1]?.contentId).toBeUndefined();
  });
});

describe("Meta & TikTok OAuth connectors", () => {
  it("reports not_configured cleanly when credentials are missing", () => {
    expect(metaConfigStatus({}).configured).toBe(false);
    expect(buildMetaConnectUrl({ env: {}, redirectUri: "http://localhost:8787/cb", state: "s1" })).toMatchObject({
      status: "not_configured",
      missingEnv: ["META_APP_ID", "META_APP_SECRET"],
    });

    expect(tiktokConfigStatus({}).configured).toBe(false);
    expect(buildTikTokConnectUrl({ env: {}, redirectUri: "http://localhost:8787/cb", state: "s2" })).toMatchObject({
      status: "not_configured",
      missingEnv: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
    });
  });

  it("builds OAuth URLs, exchanges codes, and syncs Meta insights from fixtures", async () => {
    const env = { META_APP_ID: "meta_id_123", META_APP_SECRET: "meta_secret_456" };
    const connect = buildMetaConnectUrl({ env, redirectUri: "https://api.example/cb", state: "csrf_1" });
    expect(connect.authUrl).toContain("facebook.com/v22.0/dialog/oauth");
    expect(connect.authUrl).toContain("client_id=meta_id_123");
    expect(connect.authUrl).toContain("state=csrf_1");

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("fb_exchange_token")) {
        return Response.json({ access_token: "meta_long_token", expires_in: 5184000 });
      }
      if (url.includes("/oauth/access_token")) {
        return Response.json({ access_token: "meta_short_token", expires_in: 3600 });
      }
      if (url.includes("/me/accounts")) {
        return Response.json({
          data: [
            {
              id: "pg_1",
              name: "Fuoco Lento Page",
              instagram_business_account: { id: "ig_99", username: "fuocolento.napoli", name: "Fuoco Lento" },
            },
          ],
        });
      }
      if (url.includes("/ig_99/media")) {
        return Response.json({
          data: [
            {
              id: "media_1",
              caption: "Dal banco al forno\n#pizza",
              permalink: "https://instagram.com/reel/abc/",
              timestamp: "2026-12-09T18:00:00+0000",
              like_count: 320,
              comments_count: 28,
              insights: {
                data: [
                  { name: "reach", values: [{ value: 4820 }] },
                  { name: "views", values: [{ value: 6150 }] },
                  { name: "saved", values: [{ value: 94 }] },
                  { name: "shares", values: [{ value: 41 }] },
                ],
              },
            },
          ],
        });
      }
      if (url.includes("/ig_99")) {
        return Response.json({ id: "ig_99", username: "fuocolento.napoli", name: "Fuoco Lento", followers_count: 4120 });
      }
      throw new Error(`Unexpected Meta URL: ${url}`);
    });

    const exchanged = await exchangeMetaCode({ env, code: "auth_code_1", redirectUri: "https://api.example/cb", fetchImpl: fetchMock });
    expect(exchanged.secrets.accessToken).toBe("meta_long_token");
    expect(exchanged.accountId).toBe("ig_99");
    expect(exchanged.accountHandle).toBe("@fuocolento.napoli");

    const biz = fixtureBusiness();
    const content = fixtureContent(biz.id, "Dal banco al forno");
    const synced = await syncMetaInsights({
      business: biz,
      contents: [content],
      fetchImpl: fetchMock,
      now: fixedNow,
      integration: {
        id: newId("integration"),
        businessId: biz.id,
        provider: "meta",
        status: "connected",
        mode: "oauth",
        accountId: exchanged.accountId,
        accountHandle: exchanged.accountHandle,
        config: {},
        secrets: exchanged.secrets as unknown as Record<string, unknown>,
        version: 1,
        createdAt: fixedNow.toISOString(),
        updatedAt: fixedNow.toISOString(),
      },
    });
    expect(synced.daily[0]).toMatchObject({ followers: 4120, reach: 4820, views: 6150, interactions: 483 });
    expect(synced.posts[0]).toMatchObject({ contentId: content.id, saves: 94, shares: 41 });
  });

  it("builds OAuth URLs, exchanges codes, and syncs TikTok Display API from fixtures", async () => {
    const env = { TIKTOK_CLIENT_KEY: "tt_key", TIKTOK_CLIENT_SECRET: "tt_secret" };
    const connect = buildTikTokConnectUrl({ env, redirectUri: "https://api.example/tt", state: "csrf_tt" });
    expect(connect.authUrl).toContain("tiktok.com/v2/auth/authorize/");
    expect(connect.authUrl).toContain("client_key=tt_key");

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/v2/oauth/token/")) {
        return Response.json({ access_token: "tt_access", refresh_token: "tt_refresh", open_id: "open_1", expires_in: 86400 });
      }
      if (url.includes("/v2/user/info/")) {
        return Response.json({
          data: {
            user: { open_id: "open_1", display_name: "Fuoco Lento", username: "fuocolento", follower_count: 1950, likes_count: 18400 },
          },
        });
      }
      if (url.includes("/v2/video/list/")) {
        return Response.json({
          data: {
            videos: [
              {
                id: "741234567890",
                title: "Dal banco al forno",
                create_time: 1796800000,
                share_url: "https://www.tiktok.com/@fuocolento/video/741234567890",
                view_count: 9300,
                like_count: 612,
                comment_count: 33,
                share_count: 45,
              },
            ],
          },
        });
      }
      throw new Error(`Unexpected TikTok URL: ${url}`);
    });

    const exchanged = await exchangeTikTokCode({ env, code: "tt_code", redirectUri: "https://api.example/tt", fetchImpl: fetchMock });
    expect(exchanged.secrets.accessToken).toBe("tt_access");
    const biz = fixtureBusiness();
    const content = fixtureContent(biz.id, "Dal banco al forno");
    const synced = await syncTikTokDisplay({
      business: biz,
      contents: [content],
      fetchImpl: fetchMock,
      now: fixedNow,
      integration: {
        id: newId("integration"),
        businessId: biz.id,
        provider: "tiktok",
        status: "connected",
        mode: "oauth",
        accountId: exchanged.accountId,
        config: {},
        secrets: exchanged.secrets as unknown as Record<string, unknown>,
        version: 1,
        createdAt: fixedNow.toISOString(),
        updatedAt: fixedNow.toISOString(),
      },
    });
    expect(synced.daily[0]).toMatchObject({ provider: "tiktok", followers: 1950, views: 9300, interactions: 690 });
    expect(synced.posts[0]).toMatchObject({ contentId: content.id, externalId: "741234567890", views: 9300 });
  });
});

describe("Native CSV export parsers", () => {
  it("parses Meta Business Suite CSV (ES & EN) and links matching Content Studio piece", () => {
    const biz = fixtureBusiness();
    const content = fixtureContent(biz.id, "Dal banco al forno");
    const metaCsv = [
      "Identificador de la publicación,Descripción,Hora de publicación,Alcance,Impresiones,Visualizaciones,Me gusta,Comentarios,Veces que se ha compartido,Veces que se ha guardado,Enlace permanente",
      '18001,"Dal banco al forno — pizza napoletana",2026-12-08 19:30,5240,6890,7120,418,31,52,109,https://instagram.com/reel/18001',
      '18002,"Focaccia croccante",2026-12-05 13:00,2810,3420,3600,195,12,18,44,https://instagram.com/reel/18002',
    ].join("\n");

    const parsed = parseNativeAnalyticsCsv({
      businessId: biz.id,
      provider: "instagram",
      csv: metaCsv,
      contents: [content],
      now: fixedNow,
    });
    expect(parsed.posts).toHaveLength(2);
    expect(parsed.daily).toHaveLength(2);
    expect(parsed.matchedContentCount).toBe(1);
    expect(parsed.posts[0]).toMatchObject({
      provider: "instagram",
      contentId: content.id,
      reach: 5240,
      impressions: 6890,
      views: 7120,
      interactions: 610,
      saves: 109,
    });
  });

  it("parses TikTok Studio CSV including retention percentage and watch time", () => {
    const biz = fixtureBusiness();
    const tiktokCsv = [
      "Video title;Post time;Video views;Likes;Comments;Shares;Average watch time;Watched full video;Video link",
      "Dal banco al forno;2026-12-09;11400;790;44;67;18.4s;36.5%;https://www.tiktok.com/@fuocolento/video/740000111",
    ].join("\n");

    const parsed = parseNativeAnalyticsCsv({
      businessId: biz.id,
      provider: "tiktok",
      csv: tiktokCsv,
      now: fixedNow,
    });
    expect(parsed.posts).toHaveLength(1);
    expect(parsed.posts[0]).toMatchObject({
      provider: "tiktok",
      externalId: "740000111",
      views: 11400,
      interactions: 901,
      retentionPct: 36.5,
      avgWatchSec: 18.4,
    });
  });

  it("parses YouTube Studio Table data CSV, skips Total row, and extracts retention", () => {
    const biz = fixtureBusiness();
    const ytCsv = [
      "Content,Video title,Video publish time,Views,Impressions,Average percentage viewed (%),Average view duration,Likes,Comments",
      "Total,,,15000,45000,52.1,0:28,900,45",
      "dQw4w9WgXcQ,Dal banco al forno,2026-12-07,9800,31000,64.2,0:31,620,30",
      "abc12345678,Forno a legna 480 gradi,2026-12-02,5200,14000,41.8,0:22,280,15",
    ].join("\n");

    const parsed = parseNativeAnalyticsCsv({
      businessId: biz.id,
      provider: "youtube",
      csv: ytCsv,
      now: fixedNow,
    });
    expect(parsed.posts).toHaveLength(2);
    expect(parsed.posts[0]).toMatchObject({
      provider: "youtube",
      externalId: "dQw4w9WgXcQ",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      views: 9800,
      impressions: 31000,
      retentionPct: 64.2,
      avgWatchSec: 31,
      interactions: 650,
    });
  });
});

describe("Umami Cloud and Self-Hosted client", () => {
  const siteId = "11111111-1111-4111-8111-111111111111";

  it("queries Umami Cloud with x-umami-api-key and parses full web analytics", async () => {
    const biz = fixtureBusiness();
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      if (url.includes("/stats?")) {
        return Response.json({
          pageviews: 1420,
          visitors: 512,
          visits: 640,
          bounces: 224,
          totaltime: 49920,
          comparison: { pageviews: 1100, visitors: 420, visits: 520, bounces: 208, totaltime: 36400 },
        });
      }
      if (url.includes("/pageviews?")) {
        return Response.json({
          pageviews: [{ x: "2026-12-10 00:00:00", y: 210 }, { x: "2026-12-11 00:00:00", y: 290 }],
          sessions: [{ x: "2026-12-10 00:00:00", y: 95 }, { x: "2026-12-11 00:00:00", y: 120 }],
        });
      }
      if (url.includes("type=path")) return Response.json([{ x: "/", y: 910 }, { x: "/#carta", y: 310 }]);
      if (url.includes("type=referrer")) return Response.json([{ x: "instagram.com", y: 280 }, { x: "google.com", y: 145 }]);
      if (url.includes("type=country")) return Response.json([{ x: "ES", y: 390 }, { x: "IT", y: 122 }]);
      if (url.includes("type=device")) return Response.json([{ x: "mobile", y: 410 }, { x: "desktop", y: 102 }]);
      throw new Error(`Unexpected Umami URL: ${url}`);
    });

    const report = await fetchUmamiWebAnalytics({
      businessId: biz.id,
      config: { mode: "cloud", websiteId: siteId, apiKey: "umami_cloud_key_test" },
      days: 30,
      now: fixedNow,
      fetchImpl: fetchMock,
    });

    expect(calls[0]?.url).toContain(`https://api.umami.is/v1/websites/${siteId}/stats`);
    expect(calls[0]?.headers["x-umami-api-key"]).toBe("umami_cloud_key_test");
    expect(report.status).toBe("ready");
    expect(report.metrics).toEqual({
      visitors: 512,
      visits: 640,
      pageviews: 1420,
      bounces: 224,
      bounceRate: 35,
      totaltime: 49920,
      avgDurationSec: 78,
    });
    expect(report.previous?.visitors).toBe(420);
    expect(report.timeseries).toEqual([
      { date: "2026-12-10", pageviews: 210, visitors: 95 },
      { date: "2026-12-11", pageviews: 290, visitors: 120 },
    ]);
    expect(report.topPages[0]).toEqual({ label: "/", value: 910 });
    expect(report.referrers[0]).toEqual({ label: "instagram.com", value: 280 });
    expect(report.countries[0]).toEqual({ label: "ES", value: 390 });
    expect(report.devices[0]).toEqual({ label: "mobile", value: 410 });
  });

  it("supports creating a website and self-hosted login against a real loopback HTTP fixture", async () => {
    const server = createServer(async (req, res) => {
      if (req.method === "POST" && req.url === "/api/auth/login") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ token: "self_hosted_jwt_token" }));
        return;
      }
      if (req.method === "POST" && req.url === "/api/websites" && req.headers.authorization === "Bearer self_hosted_jwt_token") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: siteId, name: "Fuoco Lento", domain: "fuocolento.example" }));
        return;
      }
      res.writeHead(401).end();
    }).listen(0, "127.0.0.1");

    try {
      await once(server, "listening");
      const addr = server.address();
      if (!addr || typeof addr === "string") throw new Error("Missing address");
      const base = `http://127.0.0.1:${addr.port}`;
      const { token } = await loginUmamiSelfHosted({ apiBaseUrl: base, username: "admin", password: "secret" });
      expect(token).toBe("self_hosted_jwt_token");
      const created = await createUmamiWebsite({
        mode: "self_hosted",
        apiBaseUrl: base,
        token,
        name: "Fuoco Lento",
        domain: "https://fuocolento.example/",
      });
      expect(created).toEqual({ websiteId: siteId, name: "Fuoco Lento", domain: "fuocolento.example" });
    } finally {
      server.close();
      await once(server, "close");
    }
  });
});

describe("LocalWorkspaceAnalyticsStore & aggregation", () => {
  it("isolates secrets from public integration metadata and aggregates period comparisons", async () => {
    const root = await mkdtemp(join(tmpdir(), "mos-analytics-ws-"));
    tempDirs.push(root);
    const ws = await Workspace.create(
      {
        business: {
          slug: "fuoco-test",
          name: "Fuoco Test",
          isExample: true,
          location: {},
          languages: { ui: "es", content: "it" },
          goals: [],
          channels: ["instagram"],
          contact: { social: {} },
          pending: [],
        },
      },
      root,
    );
    const biz = await ws.business();
    const store = new LocalWorkspaceAnalyticsStore(ws);

    await store.upsertIntegration({
      id: newId("integration"),
      businessId: biz.id,
      provider: "meta",
      status: "connected",
      mode: "oauth",
      accountHandle: "@fuocotest",
      config: {},
      secrets: { accessToken: "super-secret-oauth-token" },
    });

    const publicJson = await readFile(ws.p("analytics", "integrations.json"), "utf8");
    expect(publicJson).not.toContain("super-secret-oauth-token");
    const loaded = await store.getIntegration(biz.id, "meta");
    expect(loaded?.secrets.accessToken).toBe("super-secret-oauth-token");
    const summary = toPublicIntegrationSummary(loaded, {
      provider: "meta",
      mode: "oauth",
      configuredOnServer: true,
      missingEnv: [],
    });
    expect(JSON.stringify(summary)).not.toContain("super-secret-oauth-token");

    const mem = new MemoryAnalyticsStore();
    await mem.upsertDailySnapshots([
      {
        id: newId("snapshot"),
        businessId: biz.id,
        provider: "instagram",
        source: "csv_import",
        date: "2026-12-08",
        followers: 1200,
        reach: 4000,
        views: 5000,
        interactions: 400,
        capturedAt: fixedNow.toISOString(),
      },
      {
        id: newId("snapshot"),
        businessId: biz.id,
        provider: "instagram",
        source: "csv_import",
        date: "2026-11-28",
        followers: 1000,
        reach: 2000,
        views: 2500,
        interactions: 200,
        capturedAt: fixedNow.toISOString(),
      },
    ]);

    const agg = aggregateSocialAnalytics({
      business: biz,
      days: 5,
      integrations: [summary],
      daily: await mem.listDailySnapshots(biz.id),
      posts: [],
      now: fixedNow,
    });
    expect(agg.summary.views).toEqual({ current: 5000, previous: null, deltaPct: null });

    const agg7 = aggregateSocialAnalytics({
      business: biz,
      days: 7,
      integrations: [summary],
      daily: await mem.listDailySnapshots(biz.id),
      posts: [],
      now: fixedNow,
    });
    expect(agg7.summary.views).toEqual({ current: 5000, previous: 2500, deltaPct: 100 });
  });
});
