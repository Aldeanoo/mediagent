import { expect, test } from "vitest";
import { createApp } from "./app.ts";
import { MemoryRepo } from "./memory-repo.ts";

test("pairs a single-use extension, enforces route and business scope, and deduplicates reads", async () => {
  const repo = new MemoryRepo();
  const app = createApp({ repo, verifyUser: async (token) => token === "test-user" ? token : null });
  const origin = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
  const req = (path: string, method = "GET", data?: unknown, token = "test-user") => app.request(path, {
    method,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", Origin: origin },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const create = async (slug: string) => {
    const response = await req("/v1/businesses", "POST", {
      business: { slug, name: slug, socialLinks: { youtube: "@bakery" } },
    });
    expect(response.status).toBe(201);
    return (await response.json()).business;
  };
  const business = await create("analytics-tester");
  const other = await create("second-business");
  const root = "/v1/businesses/" + business.id;
  const patch = await req(root, "PATCH", {
    expectedVersion: business.version,
    competitors: [{ name: "Other bakery", socialLinks: { instagram: "@otherbakery" } }],
  });
  expect(patch.status).toBe(200);
  const link = await req(root + "/extension/link", "POST");
  expect(link.headers.get("access-control-allow-origin")).toBeNull();
  const { code } = await link.json();
  const wrongPurpose = await req("/v1/link/complete", "POST", { code, deviceName: "Local worker" });
  expect(wrongPurpose.status).toBe(400);

  const pair = await req("/v1/extension/pair", "POST", {
    code,
    client: {
      browser: "Chrome",
      browserVersion: "131",
      os: "Windows",
      platform: "Windows",
      extensionVersion: "1.0.0",
      extensionId: "boaceooedcmicgcmfklgcomgafdhddbc",
    },
  });
  expect(pair.status).toBe(200);
  expect(pair.headers.get("access-control-allow-origin")).toBe(origin);
  const { token } = await pair.json();
  expect((await req("/v1/extension/pair", "POST", { code })).status).toBe(400);
  expect((await req("/v1/businesses", "GET", undefined, token)).status).toBe(401);
  expect((await req("/v1/extension/config")).status).toBe(401);
  const config = await req("/v1/extension/config", "GET", undefined, token);
  expect(await config.json()).toMatchObject({
    apiVersion: 1,
    schedule: { dailyAtLocal: "08:00" },
    businesses: [{ businessId: business.id, profiles: [
      { platform: "youtube", isOwn: true, enabled: true },
      { platform: "instagram", isOwn: false, enabled: true },
    ] }],
  });

  const collectedAt = new Date().toISOString();
  const batch = {
    source: "extension", collectedAt, items: [
      { platform: "youtube", profileUrl: "https://youtube.com/@bakery", handle: "@bakery", isOwn: true,
        status: "ok", profile: { followers: 150 }, posts: [
          { externalId: "video1", url: "https://youtube.com/watch?v=video1", views: 27, publishedAt: collectedAt, type: "video" },
        ] },
      { platform: "instagram", profileUrl: "https://instagram.com/otherbakery", handle: "@otherbakery",
        isOwn: false, status: "login_wall", posts: [] },
    ],
  };
  const path = root + "/analytics/ingest";
  expect((await req(path, "POST", { ...batch, source: "ytdlp" }, token)).status).toBe(400);
  expect((await req("/v1/businesses/" + other.id + "/analytics/ingest", "POST", batch, token)).status).toBe(404);
  const initial = await req(path, "POST", batch, token);
  expect(initial.status).toBe(200);
  const result = await initial.json();
  expect(result).toMatchObject({ accepted: 2, warnings: [expect.stringContaining("login_wall")] });
  expect(result.snapshotIds).toHaveLength(3);
  expect(await (await req(path, "POST", batch, token)).json()).toEqual(result);
  const social = await (await req(root + "/analytics/social")).json();
  expect(social.topPosts).toHaveLength(1);
  expect(social.comparison[0]).toMatchObject({ followers: 150, averageViews: 27, source: "extension" });
  expect(social.readings).toHaveLength(2);
  const manual = await req(root + "/analytics/public-sync", "POST");
  expect(manual.status).toBe(202);
  const { jobId } = await manual.json();
  const workerLink = await (await req("/v1/link/start", "POST", { businessId: business.id })).json();
  const { deviceToken } = await (await req("/v1/link/complete", "POST", { code: workerLink.code, deviceName: "Local worker" })).json();
  const claim = await req("/v1/worker/claim", "POST", { types: ["analytics_public_sync"], leaseSeconds: 120 }, deviceToken);
  expect(claim.status).toBe(200);
  const { job } = await claim.json();
  expect(job).toMatchObject({ id: jobId, input: { profiles: [{ platform: "instagram", isOwn: false }] } });

  const devices = await (await req(root + "/devices")).json();
  expect(JSON.stringify(devices)).not.toContain(token);
  const extension = devices.find((device: { name: string }) => device.name === "Extensión de Marketing OS");
  expect(extension).toMatchObject({
    kind: "extension",
    workerOnline: true,
    metadata: {
      browser: "Chrome",
      browserVersion: "131",
      os: "Windows",
      extensionVersion: "1.0.0",
      lastIngestAccepted: 2,
    },
  });
  const extStatusRes = await req("/v1/extension/status?businessId=" + business.id);
  expect(extStatusRes.status).toBe(200);
  const extStatus = await extStatusRes.json();
  expect(extStatus).toMatchObject({
    paired: true,
    connected: true,
    activeCount: 1,
    browser: "Chrome",
    os: "Windows",
    extensionVersion: "1.0.0",
    recentReadingsCount: 2,
  });
  expect(extStatus.lastIngestAt).toBeTruthy();
  const sysStatusRes = await req("/v1/system/status");
  expect(sysStatusRes.status).toBe(200);
  expect(await sysStatusRes.json()).toMatchObject({ apiOk: true, database: "memory" });
  expect((await req("/v1/devices/" + extension.id + "/revoke", "POST")).status).toBe(200);
  expect((await req("/v1/extension/config", "GET", undefined, token)).status).toBe(401);
  const afterRevoke = await (await req("/v1/extension/status?businessId=" + business.id)).json();
  expect(afterRevoke.paired).toBe(false);
  expect(afterRevoke.activeCount).toBe(0);
});
