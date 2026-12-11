import { once } from "node:events";
import { createServer } from "node:http";
import {
  AnalyticsReport, BusinessBundle, ConnectIntegrationResponse, ContentItem, Deliverable, ImportCsvResponse,
  IntegrationSummary, Job, ManualPreparationReceipt, OAuthCallbackResult, Revision, SaveUmamiConfigResponse,
  SocialAnalyticsResponse, WebAnalyticsResponse, newId,
} from "@mos/schemas";
import { expect, test, vi } from "vitest";
import { editorialAnalytics } from "./analytics-report.ts";
import { createAnalyticsService } from "./analytics-service.ts";
import { umamiTraffic } from "./analytics-umami.ts";
import { createApp } from "./app.ts";
import { MemoryRepo } from "./memory-repo.ts";

// Declared synthetic Umami v3 fixture. No credentials or external network are used.
const clock = "2026-07-14T12:00:00.000Z";
const createdAt = "2026-07-07T12:00:01.000Z";
const old = "2026-06-01T00:00:00.000Z";
const siteId = "11111111-1111-4111-8111-111111111111";
const secondSiteId = "22222222-2222-4222-8222-222222222222";
const token = "fixture-only-first";
const metrics = { pageviews: 42, visitors: 19, visits: 21, bounces: 8, totaltime: 120.5 };
const authorization = "Bearer fixture-user";

function harness(env: NodeJS.ProcessEnv = {}, fetchStats?: typeof fetch, manualEnabled = true) {
  const repo = new MemoryRepo(() => Date.parse(clock));
  // Business mappings are loaded on app creation in production.
  const analytics = editorialAnalytics(repo, umamiTraffic(env, fetchStats), manualEnabled);
  const app = createApp({
    repo, analytics,
    verifyUser: async (value) => ["fixture-user", "other-fixture-user"].includes(value) ? value : null,
  });
  const request = (path: string, method = "GET", body?: unknown, auth = authorization) =>
    app.request(path, {
      method,
      headers: { Authorization: auth, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  async function business(id: string = newId("business"), auth = authorization, slug = "fixture-one") {
    const response = await request("/v1/businesses", "POST", {
      business: { id, name: "Negocio de prueba", slug, languages: { content: "it" } },
    }, auth);
    expect(response.status).toBe(201);
    return BusinessBundle.parse(await response.json()).business;
  }
  return { repo, request, business };
}

function settings(entries: Record<string, { websiteId: string; apiBaseUrl: string; tokenEnv: string }>) {
  return {
    MOS_ANALYTICS_UMAMI_SITES: JSON.stringify(entries),
    MOS_UMAMI_READ_TOKEN_FIRST: token, MOS_UMAMI_READ_TOKEN_SECOND: "fixture-only-second",
  };
}

const reportPath = (id: string) => `/v1/businesses/${id}/analytics`;
const receiptPath = (id: string) => reportPath(id) + "/manual-preparation";

test("reads authorized businesses through their own Cloud or self-hosted bindings", async () => {
  const first = newId("business");
  const second = newId("business");
  const provider = vi.fn<typeof fetch>(async (input) => Response.json({
    ...metrics, pageviews: String(input).includes(secondSiteId) ? 5 : 42,
    comparison: { pageviews: 300 }, extra: token,
  }));
  const env = settings({
    [first]: { websiteId: siteId, apiBaseUrl: "https://api.umami.is/v1/eu/", tokenEnv: "MOS_UMAMI_READ_TOKEN_FIRST" },
    [second]: { websiteId: secondSiteId, apiBaseUrl: "https://umami.example/api", tokenEnv: "MOS_UMAMI_READ_TOKEN_SECOND" },
  });
  const { request, business } = harness(env, provider);
  await business(first);
  await business(second, "Bearer other-fixture-user", "fixture-two");
  expect((await request(reportPath(first), "GET", undefined, "")).status).toBe(401);
  expect((await request(reportPath(second))).status).toBe(404);
  expect((await request(reportPath(first) + "?days=13")).status).toBe(400);
  expect((await request(reportPath(first) + "?websiteId=" + secondSiteId)).status).toBe(400);
  expect(provider).not.toHaveBeenCalled();

  const response = await request(reportPath(first) + "?days=7");
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const raw = await response.text();
  expect(raw).not.toContain(token);
  expect(raw).not.toContain("comparison");
  const report = AnalyticsReport.parse(JSON.parse(raw));
  const end = Date.parse(report.generatedAt);
  const start = end - 7 * 86400_000;
  expect(report).toMatchObject({
    businessId: first, period: { start: new Date(start).toISOString(), end: report.generatedAt },
    traffic: { status: "ready", source: "Umami", siteId, metrics },
    social: { status: "disabled" },
  });
  const [url, options] = provider.mock.calls[0]!;
  expect(String(url)).toBe(`https://api.umami.is/v1/eu/websites/${siteId}/stats?startAt=${start}&endAt=${end}&timezone=UTC`);
  expect(options).toMatchObject({ headers: { Authorization: "Bearer " + token }, redirect: "error", signal: expect.any(AbortSignal) });
  const other = await request(reportPath(second), "GET", undefined, "Bearer other-fixture-user");
  expect(AnalyticsReport.parse(await other.json()).traffic).toMatchObject({ status: "ready", siteId: secondSiteId, metrics: { pageviews: 5 } });
  expect(String(provider.mock.calls[1]?.[0])).toContain(`https://umami.example/api/websites/${secondSiteId}/stats?`);
  expect(provider.mock.calls[1]?.[1]?.headers).toMatchObject({ Authorization: "Bearer fixture-only-second" });
});

test("distinguishes no binding, broken configuration, empty metrics, bad payload and upstream failures", async () => {
  const id = newId("business");
  const period = { start: createdAt, end: clock };
  const binding = { websiteId: siteId, apiBaseUrl: "https://umami.example/api", tokenEnv: "MOS_UMAMI_READ_TOKEN_FIRST" };
  const provider = vi.fn<typeof fetch>();
  const read = umamiTraffic(settings({ [id]: binding }), provider);
  expect(await umamiTraffic({}, provider)(id, period)).toMatchObject({ status: "disconnected" });
  expect(await umamiTraffic({ MOS_ANALYTICS_UMAMI_SITES: "{" }, provider)(id, period)).toMatchObject({ status: "error", reason: "configuration" });
  expect(await umamiTraffic(settings({ [id]: { ...binding, tokenEnv: "SUPABASE_SERVICE_ROLE_KEY" } }), provider)(id, period))
    .toMatchObject({ status: "error", reason: "configuration" });
  expect(await umamiTraffic(settings({ [id]: { ...binding, apiBaseUrl: "https://user:pass@umami.example" } }), provider)(id, period))
    .toMatchObject({ status: "error", reason: "configuration" });
  expect(provider).not.toHaveBeenCalled();

  provider.mockResolvedValueOnce(Response.json({ pageviews: 0, visitors: 0, visits: 0, bounces: 0, totaltime: 0 }));
  expect(await read(id, period)).toEqual({ status: "empty", source: "Umami", siteId, checkedAt: expect.any(String) });
  for (const [response, reason] of [
    [new Response(token, { status: 401 }), "access"],
    [new Response(token, { status: 429 }), "unavailable"],
    [Response.json({ ...metrics, pageviews: "42" }), "invalid_response"],
    [Response.json({ visitors: 2 }), "invalid_response"],
    [new Response("<html>login</html>"), "invalid_response"],
  ] as const) {
    provider.mockResolvedValueOnce(response);
    expect(await read(id, period)).toEqual({ status: "error", reason, source: "Umami", checkedAt: expect.any(String) });
  }
  provider.mockRejectedValueOnce(new DOMException(token, "TimeoutError"));
  expect(await read(id, period)).toMatchObject({ status: "error", reason: "unavailable" });
});

test("uses real HTTP against a loopback Umami fixture and refuses redirects", async () => {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url ?? "");
    if (request.headers.authorization !== "Bearer " + token) return response.writeHead(401).end();
    if (request.url?.startsWith("/redirect/")) return response.writeHead(302, { Location: "/redirect-target" }).end();
    return response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(metrics));
  }).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing fixture server address");
    const businessId = newId("business");
    const period = { start: createdAt, end: clock };
    const binding = { websiteId: siteId, apiBaseUrl: `http://127.0.0.1:${address.port}/api`, tokenEnv: "MOS_UMAMI_READ_TOKEN_FIRST" };
    expect(await umamiTraffic(settings({ [businessId]: binding }))(businessId, period)).toMatchObject({ status: "ready", metrics });
    const redirect = { ...binding, apiBaseUrl: binding.apiBaseUrl.replace("/api", "/redirect") };
    expect(await umamiTraffic(settings({ [businessId]: redirect }))(businessId, period))
      .toMatchObject({ status: "error", reason: "unavailable" });
    expect(requests.map((url) => url.split("?")[0])).toEqual([`/api/websites/${siteId}/stats`, `/redirect/websites/${siteId}/stats`]);
  } finally {
    server.close();
    await once(server, "close");
  }
});

async function editorialFixture(repo: MemoryRepo, businessId: string, stamp = createdAt) {
  const id = newId("content");
  const revisionId = newId("revision");
  const content = ContentItem.parse({
    id, businessId, campaignId: newId("campaign"), kind: "reel", title: "Test reel", status: "approved",
    currentRevisionId: revisionId, approvedRevisionId: revisionId, createdAt: old, updatedAt: old,
  });
  const file = Deliverable.parse({
    id: newId("deliverable"), revisionId, kind: "preview", width: 720, height: 1280, sizeBytes: 120, sha256: "a".repeat(64),
    path: "fixtures/preview.mp4", renderSeconds: 18.5, createdAt: stamp,
    qa: { passed: false, checks: [{ name: "test-blocker", passed: false }], fileSha256: "a".repeat(64), at: stamp },
  });
  const job = Job.parse({
    id: newId("job"), businessId, type: "render_preview", status: "review", attempts: 1, idempotencyKey: revisionId,
    input: { revisionId }, result: { privatePath: "fixtures/original.mp4" },
    createdAt: "2026-07-06T12:00:01.000Z", updatedAt: stamp, finishedAt: stamp,
  });
  await repo.run(async (tx) => {
    await tx.put("content", id, businessId, content, null);
    await tx.put("revision", revisionId, businessId, Revision.parse({
      id: revisionId, contentId: id, number: 2, preview: file, createdAt: old,
    }), null);
    await tx.put("job", job.id, businessId, job, null);
  });
  return { content, revisionId, file, job };
}

test("reports in-period records and older linked pieces even without Umami, preserving evidence without double counting", async () => {
  const { request, business, repo } = harness();
  const { id } = await business();
  const { id: other } = await business(undefined, authorization, "fixture-two");
  const { content, revisionId, file, job } = await editorialFixture(repo, id);
  const { content: excluded } = await editorialFixture(repo, other);

  const read = async () => {
    const response = await request(reportPath(id) + "?days=7");
    expect(response.status).toBe(200);
    const raw = await response.text();
    expect(raw).not.toContain("fixtures/");
    expect(raw).not.toContain(excluded.id);
    return AnalyticsReport.parse(JSON.parse(raw));
  };
  const report = await read();
  expect(report.traffic.status).toBe("disconnected");
  expect(report.operations).toMatchObject({
    source: "Marketing OS",
    pieces: [{ id: content.id, updatedAt: old }],
    renders: [{ id: file.id, contentId: content.id, renderSeconds: 18.5, qa: { passed: false, at: createdAt } }],
    jobs: [{ id: job.id, contentId: content.id, revisionId, elapsedSeconds: 86400, status: "review" }],
  });
  const mismatchedQa = { ...file, qa: { ...file.qa!, fileSha256: "b".repeat(64) } };
  await repo.run((tx) => tx.put("deliverable", file.id, id, mismatchedQa, null));
  const rerun = await read();
  expect(rerun.operations.renders).toHaveLength(1);
  expect(rerun.operations.renders[0]?.qa).toBeUndefined();
});

test("issues a manual confirmation for the current approved revision and refuses stale or unauthorized receipts", async () => {
  const { request, business, repo } = harness();
  const { id } = await business();
  const { id: other } = await business(undefined, authorization, "fixture-two");
  const { content, revisionId } = await editorialFixture(repo, id);
  const input = {
    contentId: content.id, revisionId, platform: "instagram", scheduledFor: "2026-08-01T10:00:00.000Z", copy: "  È pronto  ", confirmed: true,
  };
  const analytics = AnalyticsReport.parse(await (await request(reportPath(id))).json());
  expect(analytics.manualPreparation).toMatchObject({ status: "ready", language: "it",
    approvedRevisions: [{ contentId: content.id, revisionId, number: 2 }] });
  expect((await request(receiptPath(id), "POST", { ...input, confirmed: false })).status).toBe(400);
  expect((await request(receiptPath(id), "POST", { ...input, externalConfirmation: "untrusted" })).status).toBe(400);
  expect((await request(receiptPath(id), "POST", input, "Bearer other-fixture-user")).status).toBe(404);
  expect((await request(receiptPath(other), "POST", input)).status).toBe(404);
  const response = await request(receiptPath(id), "POST", input);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const receipt = ManualPreparationReceipt.parse(await response.json());
  expect(receipt).toMatchObject({
    businessId: id, contentId: content.id, revisionId, platform: input.platform, scheduledFor: input.scheduledFor,
    copy: "È pronto", confirmedBy: "fixture-user", status: "prepared", contentVersion: 1,
  });
  expect(Date.parse(receipt.confirmedAt)).toBeGreaterThanOrEqual(Date.parse(clock));
  expect(Date.parse(receipt.confirmedAt)).toBeLessThan(Date.parse(clock) + 1000);
  const row = await repo.run((tx) => tx.get("content", content.id));
  expect(row?.data.status).toBe("approved");
  expect((await repo.run((tx) => tx.get("calendar", id)))?.data.entries).toEqual([]);
  await repo.run((tx) => tx.put("content", content.id, id, { ...content, status: "in_review" }, row!.version));
  expect((await request(receiptPath(id), "POST", input)).status).toBe(409);

  const disabled = harness({}, undefined, false);
  await disabled.business(id);
  const disabledReport = AnalyticsReport.parse(await (await disabled.request(reportPath(id))).json());
  expect(disabledReport.manualPreparation).toEqual({ status: "disabled" });
  expect((await disabled.request(receiptPath(id), "POST", input)).status).toBe(503);
});

test("connects Meta OAuth, YouTube public API, CSV imports, and Umami Cloud without ever exposing server secrets", async () => {
  const repo = new MemoryRepo(() => Date.parse(clock));
  const secretMetaToken = "meta-secret-token-never-expose";
  const secretUmamiKey = "umami-cloud-key-never-expose";
  const providerFetch = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url.includes("/youtube/v3/channels")) {
      return Response.json({
        items: [{
          id: "UC_TEST_1234567890123456",
          snippet: { title: "Canal Fuoco", customUrl: "@fuocolento" },
          statistics: { subscriberCount: "1420", viewCount: "18900" },
          contentDetails: { relatedPlaylists: { uploads: "UU_TEST" } },
        }],
      });
    }
    if (url.includes("/youtube/v3/playlistItems")) {
      return Response.json({ items: [{ contentDetails: { videoId: "yt_vid_1" } }] });
    }
    if (url.includes("/youtube/v3/videos")) {
      return Response.json({
        items: [{
          id: "yt_vid_1",
          snippet: { title: "Test reel", publishedAt: createdAt },
          statistics: { viewCount: "3400", likeCount: "210", commentCount: "14" },
        }],
      });
    }
    if (url.includes("graph.facebook.com") && url.includes("oauth/access_token")) {
      return Response.json({ access_token: secretMetaToken, expires_in: 3600 });
    }
    if (url.includes("graph.facebook.com") && url.includes("/me/accounts")) {
      return Response.json({
        data: [{ id: "pg_1", name: "Fuoco", instagram_business_account: { id: "ig_1", username: "fuocolento" } }],
      });
    }
    if (url === "https://api.umami.is/v1/websites" && init?.method === "POST") {
      expect((init.headers as Record<string, string>)["x-umami-api-key"]).toBe(secretUmamiKey);
      return Response.json({ id: siteId, name: "Negocio de prueba", domain: "fuocolento.example" });
    }
    if (url.includes(`api.umami.is/v1/websites/${siteId}/stats`)) {
      return Response.json({ pageviews: 980, visitors: 320, visits: 410, bounces: 123, totaltime: 24600 });
    }
    if (url.includes(`api.umami.is/v1/websites/${siteId}/pageviews`)) {
      return Response.json({
        pageviews: [{ x: "2026-07-13 00:00:00", y: 400 }, { x: "2026-07-14 00:00:00", y: 580 }],
        sessions: [{ x: "2026-07-13 00:00:00", y: 150 }, { x: "2026-07-14 00:00:00", y: 170 }],
      });
    }
    if (url.includes("type=path")) return Response.json([{ x: "/", y: 650 }]);
    if (url.includes("type=referrer")) return Response.json([{ x: "instagram.com", y: 190 }]);
    if (url.includes("type=country")) return Response.json([{ x: "ES", y: 240 }]);
    if (url.includes("type=device")) return Response.json([{ x: "mobile", y: 270 }]);
    throw new Error(`Unexpected upstream URL: ${url}`);
  });

  const env = {
    YOUTUBE_API_KEY: "yt-key-fixture",
    META_APP_ID: "meta-app-id",
    META_APP_SECRET: "meta-app-secret",
  };
  const analyticsService = createAnalyticsService({
    repo, env, fetchImpl: providerFetch, now: () => new Date(clock),
  });
  const app = createApp({
    repo, analyticsService,
    verifyUser: async (value) => value === "fixture-user" ? value : null,
  });
  const req = (path: string, method = "GET", body?: unknown, auth: string | null = authorization) =>
    app.request(path, {
      method,
      headers: {
        ...(auth ? { Authorization: auth } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  const createdRes = await req("/v1/businesses", "POST", {
    business: {
      name: "Negocio de prueba",
      slug: "social-test",
      socialLinks: { youtube: "@fuocolento", instagram: "@fuocolento", website: "fuocolento.example" },
    },
  });
  expect(createdRes.status).toBe(201);
  const biz = BusinessBundle.parse(await createdRes.json()).business;
  const { content } = await editorialFixture(repo, biz.id);

  // 1. TikTok reports not_configured when missing env vars
  const ttConnect = ConnectIntegrationResponse.parse(
    await (await req(`/v1/businesses/${biz.id}/integrations/tiktok/connect`, "POST", {})).json(),
  );
  expect(ttConnect.status).toBe("not_configured");
  expect(ttConnect.missingEnv).toEqual(["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"]);

  // 2. Meta OAuth start + callback (no bearer needed on callback, authenticated via CSRF state)
  const metaStart = ConnectIntegrationResponse.parse(
    await (await req(`/v1/businesses/${biz.id}/integrations/meta/connect`, "POST", {})).json(),
  );
  expect(metaStart.authUrl).toContain("facebook.com");
  expect(metaStart.state).toBeTruthy();

  const cbRes = await req(
    `/v1/businesses/${biz.id}/integrations/meta/callback?code=code_ok&state=${metaStart.state}`,
    "GET",
    undefined,
    null,
  );
  expect(cbRes.status).toBe(200);
  const cbText = await cbRes.text();
  expect(cbText).not.toContain(secretMetaToken);
  expect(OAuthCallbackResult.parse(JSON.parse(cbText))).toMatchObject({
    provider: "meta", status: "connected", integration: { accountHandle: "@fuocolento", hasCredentials: true },
  });

  // 3. YouTube public API key sync
  const ytConnect = ConnectIntegrationResponse.parse(
    await (await req(`/v1/businesses/${biz.id}/integrations/youtube/connect`, "POST", {})).json(),
  );
  expect(ytConnect.status).toBe("public_only");

  // 4. Native Meta CSV import matching Content Studio item
  const csvRes = await req(`/v1/businesses/${biz.id}/analytics/import-csv`, "POST", {
    provider: "instagram",
    csv: "Post ID,Description,Publish time,Reach,Views,Likes,Comments,Saves\nig_post_1,Test reel,2026-07-10 18:00,4500,5900,340,22,88",
  });
  expect(csvRes.status).toBe(200);
  expect(ImportCsvResponse.parse(await csvRes.json())).toMatchObject({
    provider: "instagram", importedDaily: 1, importedPosts: 1, matchedContentCount: 1,
  });

  // 5. Social analytics aggregation includes matched contentId and zero leaked secrets
  const socialRes = await req(`/v1/businesses/${biz.id}/analytics/social?days=30`);
  const socialRaw = await socialRes.text();
  expect(socialRaw).not.toContain(secretMetaToken);
  const social = SocialAnalyticsResponse.parse(JSON.parse(socialRaw));
  expect(social.topPosts.some((p) => p.contentId === content.id)).toBe(true);
  expect(social.summary.views.current).toBeGreaterThanOrEqual(5900);

  // 6. Save Umami Cloud config (auto-creating website + enqueuing website rebuild)
  const umamiSaveRes = await req(`/v1/businesses/${biz.id}/website/umami`, "PUT", {
    enabled: true,
    mode: "cloud",
    apiKey: secretUmamiKey,
    domain: "fuocolento.example",
    createWebsite: true,
    rebuild: true,
  });
  expect(umamiSaveRes.status).toBe(200);
  const umamiSaveRaw = await umamiSaveRes.text();
  expect(umamiSaveRaw).not.toContain(secretUmamiKey);
  const savedUmami = SaveUmamiConfigResponse.parse(JSON.parse(umamiSaveRaw));
  expect(savedUmami.umami).toMatchObject({ enabled: true, mode: "cloud", websiteId: siteId });
  expect(savedUmami.buildJob?.status).toBe("queued");

  // 7. Web analytics reads full Umami stats, timeseries, pages, referrers, countries, devices
  const webRes = await req(`/v1/businesses/${biz.id}/analytics/web?days=30`);
  expect(webRes.status).toBe(200);
  const webRaw = await webRes.text();
  expect(webRaw).not.toContain(secretUmamiKey);
  const web = WebAnalyticsResponse.parse(JSON.parse(webRaw));
  expect(web).toMatchObject({
    status: "ready",
    siteId,
    metrics: { visitors: 320, visits: 410, pageviews: 980, bounces: 123, bounceRate: 30, avgDurationSec: 60 },
    topPages: [{ label: "/", value: 650 }],
    referrers: [{ label: "instagram.com", value: 190 }],
    countries: [{ label: "ES", value: 240 }],
    devices: [{ label: "mobile", value: 270 }],
  });

  // 8. List integrations never leaks secrets
  const intRes = await req(`/v1/businesses/${biz.id}/integrations`);
  const intRaw = await intRes.text();
  expect(intRaw).not.toContain(secretMetaToken);
  expect(intRaw).not.toContain(secretUmamiKey);
  const list = (JSON.parse(intRaw) as unknown[]).map((item) => IntegrationSummary.parse(item));
  expect(list.find((i) => i.provider === "umami")?.status).toBe("connected");
  expect(list.find((i) => i.provider === "youtube")?.status).toBe("public_only");
});
