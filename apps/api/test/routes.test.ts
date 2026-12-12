import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { serve } from "@hono/node-server";
import {
  API_ROUTES, ApiError, Brand, BusinessBundle, Campaign, ContentItem, Deliverable, Device, EditPlan, Job, JobHandle, LinkCompleteResponse, MediaAsset,
  LinkStartResponse, MAX_UPLOAD_BYTES, Notification, Revision, SyncPushResponse, newId, type Business,
} from "@mos/schemas";
import { ObjectStorage } from "@mos/storage";
import { z } from "zod";
import { expect, test } from "vitest";
import { createApp } from "../src/app.ts";
import { minimaxChat } from "../src/chat.ts";
import { MemoryRepo } from "../src/memory-repo.ts";

const user = "test-user";
const secondUser = "other-user";
const startAt = Date.parse("2026-07-14T11:00:00Z");
const api = API_ROUTES;

function harness(storage?: ObjectStorage) {
  let now = startAt;
  const repo = new MemoryRepo(() => now);
  const app = createApp({
    repo, storage, verifyUser: async (token) => [user, secondUser].includes(token) ? token : null, chat: minimaxChat({}),
  });
  async function request(method: string, url: string, body?: unknown, token = user, attempt?: number) {
    return app.request(url, {
      method,
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(attempt ? { "X-Job-Attempt": String(attempt) } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  async function business(token = user, id?: string): Promise<Business> {
    const response = await request("POST", api.createBusiness.path, { business: { id, name: "Fuoco Lento", slug: "fuoco-lento" } }, token);
    expect(response.status).toBe(201);
    return BusinessBundle.parse(await response.json()).business;
  }
  async function code(businessId: string) {
    const response = await request("POST", api.linkStart.path, { businessId });
    return LinkStartResponse.parse(await response.json()).code;
  }
  async function link(businessId: string) {
    const response = await request("POST", api.linkComplete.path, { code: await code(businessId), deviceName: "Local" }, "");
    expect(response.status).toBe(200);
    return LinkCompleteResponse.parse(await response.json());
  }
  return { repo, app, request, business, code, link, jump: (ms: number) => { now += ms; } };
}

test("asset and job keyset cursors stay inside the authorized business", async () => {
  const { repo, app, request, business } = harness();
  const firstBusiness = await business(user);
  const secondBusiness = await business(secondUser);
  const stamp = new Date(startAt).toISOString();
  const assets: MediaAsset[] = [];
  const jobs: Job[] = [];
  for (const [businessId, count] of [[firstBusiness.id, 3], [secondBusiness.id, 1]] as const) {
    for (let index = 0; index < count; index++) {
      const asset = MediaAsset.parse({
        id: newId("asset"), businessId, sha256: String(index + 1).repeat(64), kind: "video", fileName: `clip-${index}.mov`,
        sizeBytes: 1200, probe: {}, importedAt: stamp,
      });
      const job = Job.parse({ id: newId("job"), businessId, type: "proxy", status: "queued", createdAt: stamp,
        updatedAt: stamp, input: { assetId: asset.id }, idempotencyKey: `${businessId}-${index}`, maxAttempts: 2 });
      assets.push(asset);
      jobs.push(job);
      await repo.run(async (tx) => {
        await tx.put("asset", asset.id, businessId, asset, null);
        await tx.put("job", job.id, businessId, job, null);
      });
    }
  }

  for (const [path, expectedIds] of [[`/v1/businesses/${firstBusiness.id}/assets`, assets.filter((a) => a.businessId === firstBusiness.id).map((a) => a.id)],
    ["/v1/jobs?businessId=" + firstBusiness.id, jobs.filter((j) => j.businessId === firstBusiness.id).map((j) => j.id)]] as const) {
    const join = path.includes("?") ? "&" : "?";
    const complete = await request("GET", path);
    const completeRows = await complete.json() as Array<{ id: string }>;
    expect(complete.headers.get("X-Next-Cursor")).toBeNull();
    expect(new Set(completeRows.map((row) => row.id))).toEqual(new Set(expectedIds));
    const first = await app.request(`${path}${join}limit=1`, {
      headers: { Authorization: "Bearer " + user, Origin: "http://localhost:3000" },
    });
    expect(first.headers.get("Access-Control-Expose-Headers")).toContain("X-Next-Cursor");
    expect(first.status).toBe(200);
    const firstRows = await first.json() as Array<{ id: string }>;
    expect(firstRows).toHaveLength(1);
    const cursor = first.headers.get("X-Next-Cursor");
    expect(cursor).toBeTruthy();
    const second = await request("GET", `${path}${join}limit=2&cursor=${encodeURIComponent(cursor!)}`);
    const secondRows = await second.json() as Array<{ id: string; businessId?: string }>;
    const ids = [...firstRows, ...secondRows].map((row) => row.id);
    expect(new Set(ids)).toEqual(new Set(expectedIds));
    expect(secondRows.every((row) => row.businessId === undefined || row.businessId === firstBusiness.id)).toBe(true);

    const foreign = assets.find((asset) => asset.businessId === secondBusiness.id)!;
    const crafted = Buffer.from(JSON.stringify({ stamp, id: foreign.id }), "utf8").toString("base64url");
    const isolated = await request("GET", `${path}${join}limit=500&cursor=${encodeURIComponent(crafted)}`);
    const isolatedRows = await isolated.json() as Array<{ id: string; businessId?: string }>;
    expect(isolatedRows.every((row) => !expectedIds.includes(row.id) || row.businessId === undefined || row.businessId === firstBusiness.id)).toBe(true);
    expect(isolatedRows.some((row) => row.id === foreign.id)).toBe(false);
  }
});

test("intake fences path jobs to one device and atomically publishes metadata and the batch", async () => {
  const { request, business, link } = harness();
  const { id } = await business();
  const device = await link(id);
  const other = await link(id);
  const base = "/v1/businesses/" + id + "/intake";
  const body = { deviceId: device.deviceId, path: "C:\\Users\\Test\\Videos", requestId: randomUUID(), recursive: true };
  expect((await request("POST", base + "/preview", { ...body, path: "C:relative" })).status).toBe(400);
  expect((await request("POST", base + "/preview", body, secondUser)).status).toBe(404);
  expect((await request("POST", base + "/preview", { ...body, deviceId: newId("device") })).status).toBe(404);
  expect((await request("POST", api.createJob.path, { businessId: id, type: "import_path", input: body, idempotencyKey: "bypass" })).status).toBe(400);
  const handle = JobHandle.parse(await (await request("POST", base + "/preview", body)).json());
  expect(await (await request("POST", base + "/preview", body)).json()).toEqual(handle);
  const confirm = { previewJobId: handle.jobId, confirmed: true, contactSheets: false, proxies: false };
  expect((await request("POST", base + "/import", confirm)).status).toBe(409);
  async function claim(token: string) {
    return api.workerClaim.res.parse(await (await request("POST", api.workerClaim.path,
      { types: ["import_path"] }, token)).json()).job;
  }
  const finish = (job: Job, result: unknown, token = device.deviceToken) =>
    request("POST", "/v1/jobs/" + job.id + "/complete", { result }, token, job.attempts);
  expect(await claim(other.deviceToken)).toBeNull();
  const preview = (await claim(device.deviceToken))!;
  expect(preview).toMatchObject({ id: handle.jobId, input: { phase: "preview" } });
  const manifest = "3".repeat(64);
  const sample = { manifest, files: [{ name: "clip.mov", sizeBytes: 100, durationSec: 1 }] };
  expect((await finish(preview, sample, other.deviceToken)).status).toBe(409);
  expect((await finish(preview, sample)).status).toBe(200);
  const queued = JobHandle.parse(await (await request("POST", base + "/import", confirm)).json());
  expect(await (await request("POST", base + "/import", confirm)).json()).toEqual(queued);
  expect(await claim(other.deviceToken)).toBeNull();
  const job = (await claim(device.deviceToken))!;
  expect(job).toMatchObject({ id: queued.jobId, input: { phase: "import", manifest, deviceId: device.deviceId } });
  const asset = MediaAsset.parse({
    id: newId("asset"), businessId: id, sha256: "6".repeat(64), kind: "video", fileName: "clip.mov",
    sizeBytes: 100, probe: { durationSec: 1 }, originalPath: "C:\\private\\clip.mov", importedAt: new Date(startAt).toISOString(),
  });
  const batch = { label: "Videos", assets: [asset], skipped: 0, warnings: 0 };
  expect((await finish(job, { ...batch, assets: [{ ...asset, businessId: newId("business") }] })).status).toBe(400);
  const result = await finish(job, batch);
  expect(result.status).toBe(200);
  expect(Job.parse(await result.json())).toMatchObject({ result: { label: "Videos", assetIds: [asset.id] } });
  expect((await finish(job, batch)).status).toBe(200);
  const assets = api.listAssets.res.parse(await (await request("GET", "/v1/businesses/" + id + "/assets")).json());
  expect(assets).toHaveLength(1);
  expect(assets[0]).toMatchObject({ id: asset.id, location: "local", sourceDeviceId: device.deviceId });
  expect(assets[0]).not.toHaveProperty("originalPath");

  const campaign = Campaign.parse({
    id: newId("campaign"), businessId: id, title: "Lote", objective: "Presentar el negocio",
    createdAt: asset.importedAt, updatedAt: asset.importedAt,
  });
  expect((await request("POST", api.syncPush.path, { businessId: id, changes: [
    { entity: "campaign", id: campaign.id, data: campaign, expectedVersion: null },
  ] })).status).toBe(200);
  const piece = { requestId: randomUUID(), title: "Apertura", objective: "Preparar un reel", platform: "instagram", campaignId: campaign.id, assetIds: [asset.id] };
  const created = await request("POST", base + "/pieces", piece);
  expect(created.status).toBe(202);
  const receipt = api.createPiece.res.parse(await created.json());
  expect(receipt.content).toMatchObject({ sourceAssetIds: [asset.id], status: "rendering", title: piece.title });
  expect(await (await request("POST", base + "/pieces", piece)).json()).toEqual(receipt);
  const previewQueue = async (token: string) => api.workerClaim.res.parse(await (await request("POST", api.workerClaim.path,
    { types: ["render_preview"] }, token)).json()).job;
  expect(await previewQueue(other.deviceToken)).toBeNull();
  expect(await previewQueue(device.deviceToken)).toMatchObject({ id: receipt.job.jobId, input: { deviceId: device.deviceId } });
});

test("queues Website Studio builds and signs only the archive from the completed attempt", async () => {
  const expiresAt = new Date(startAt + 120_000).toISOString();
  const uploaded = new Map<string, number>();
  let signatures = 0;
  const storage = new ObjectStorage({
    presignPut: async () => ({ url: "https://storage.example/upload", expiresAt }),
    presignGet: async () => { signatures++; return { url: "https://storage.example/site.zip", expiresAt }; },
    head: async (key) => uploaded.has(key) ? { sizeBytes: uploaded.get(key)! } : null,
    delete: async (key) => { uploaded.delete(key); },
  });
  const { app, request, link, jump } = harness(storage);
  const created = await request("POST", api.createBusiness.path, {
    business: { slug: "studio", name: "Studio", website: { locale: "it" } },
    preferences: { website: { themeVariant: "bold", menu: [{ name: "Pizza", price: "12 €" }] } },
  });
  const { business, preferences } = BusinessBundle.parse(await created.json());
  expect(preferences.website?.menu[0]?.featured).toBe(false);
  const { id } = business;
  const base = "/v1/businesses/" + id;
  const path = base + "/website/build";
  expect(await (await request("GET", path)).json()).toBeNull();
  expect((await request("POST", path, { siteUrl: "file:///tmp/site" })).status).toBe(400);
  expect((await request("POST", path, {}, secondUser)).status).toBe(404);
  const post = () => app.request(path, {
    method: "POST",
    headers: { Authorization: "Bearer " + user, "Idempotency-Key": "request-1", "Content-Type": "application/json" },
    body: JSON.stringify({ locale: "es" }),
  });
  const first = await post();
  expect(first.status).toBe(202);
  const handle = JobHandle.parse(await first.json());
  expect(await (await post()).json()).toEqual(handle);
  expect(await (await request("GET", path)).json()).toMatchObject({ ...handle, progress: 0 });
  expect((await request("GET", path, undefined, secondUser)).status).toBe(404);

  const { deviceToken } = await link(id);
  const claim = async () => api.workerClaim.res.parse(await (await request("POST", api.workerClaim.path,
    { types: ["build_website"] }, deviceToken)).json()).job!;
  const job = await claim();
  expect(job).toMatchObject({
    id: handle.jobId, compute: "local", type: "build_website",
    input: { settings: { themeVariant: "bold", locale: "es", menu: [{ name: "Pizza", price: "12 €" }] } },
  });
  const upload = base + "/uploads?kind=website&id=" + job.id;
  const body = { fileName: "website-1.zip", sizeBytes: 120, mime: "application/zip" };
  expect((await request("POST", upload, body)).status).toBe(403);
  expect((await request("POST", upload, body, deviceToken, 2)).status).toBe(409);
  expect((await request("POST", upload, { ...body, mime: "text/html" }, deviceToken, 1)).status).toBe(400);
  const ticket = api.requestUpload.res.parse(await (await request("POST", upload, body, deviceToken, 1)).json());
  expect(ticket.objectKey).toBe(id + "/website/" + job.id + "/website-1.zip");
  const result = {
    projectDir: "website/build", distDir: "website/build/dist", pages: ["/"], sizeBytes: 300,
    warnings: [], builtAt: new Date(startAt).toISOString(), zipSizeBytes: 120, zipLocation: "remote",
  };
  const finish = (jobId: string, value: unknown) =>
    request("POST", "/v1/jobs/" + jobId + "/complete", { result: value }, deviceToken, 1);
  expect((await finish(job.id, result)).status).toBe(400);
  uploaded.set(ticket.objectKey, body.sizeBytes);
  expect((await finish(job.id, result)).status).toBe(200);
  expect((await finish(job.id, result)).status).toBe(200);
  expect((await finish(job.id, { ...result, pages: ["/different"] })).status).toBe(409);
  expect(await (await request("GET", path)).json()).toMatchObject({
    jobId: job.id, status: "completed", result,
  });
  expect(signatures).toBe(0);
  const zipPath = (jobId: string) => base + "/website/builds/" + jobId + "/zip-url";
  expect((await request("GET", zipPath(job.id), undefined, secondUser)).status).toBe(404);
  expect(await (await request("GET", zipPath(job.id))).json()).toMatchObject({ location: "remote", url: "https://storage.example/site.zip" });
  expect(signatures).toBe(1);

  jump(1000);
  expect((await request("POST", path)).status).toBe(202);
  const second = await claim();
  expect((await finish(second.id, { ...result, zipSizeBytes: MAX_UPLOAD_BYTES + 1, zipLocation: "local" })).status).toBe(200);
  expect(await (await request("GET", path)).json()).toMatchObject({
    jobId: second.id, status: "completed",
  });
  expect(await (await request("GET", zipPath(second.id))).json()).toEqual({ location: "local" });
});

test("serves device linking through the Node adapter", async () => {
  const { app, business } = harness();
  const row = await business();
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test listener");
    const base = "http://127.0.0.1:" + address.port;
    const ticket = await fetch(base + api.linkStart.path, {
      method: "POST", headers: { Authorization: "Bearer " + user, "Content-Type": "application/json" },
      body: JSON.stringify({ businessId: row.id }),
    });
    const { code } = LinkStartResponse.parse(await ticket.json());
    const response = await fetch(base + api.linkComplete.path, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, deviceName: "Node" }),
    });
    expect(response.status).toBe(200);
    const { deviceToken } = LinkCompleteResponse.parse(await response.json());
    const businesses = await fetch(base + api.listBusinesses.path, { headers: { Authorization: "Bearer " + deviceToken } });
    expect(api.listBusinesses.res.parse(await businesses.json())).toEqual([row]);
  } finally {
    await new Promise<void>((done, fail) => server.close((error) => error ? fail(error) : done()));
  }
});

test("validates request bodies and parameters, applies CORS and rejects anonymous requests", async () => {
  const { app, request, business } = harness();
  for (const { method, path } of Object.values(api)) {
    expect(app.routes.some((entry) => entry.method === method && entry.path === path)).toBe(true);
  }
  expect(await (await request("GET", api.health.path, undefined, "")).json()).toEqual({ ok: true });
  const denied = await request("GET", api.listBusinesses.path, undefined, "");
  expect(denied.status).toBe(401);
  expect(ApiError.parse(await denied.json()).error.code).toBe("unauthorized");

  for (const [url, body] of [
    [api.createBusiness.path, { business: { name: "", slug: "!" } }],
    [api.workerClaim.path, { types: ["invalid"], leaseSeconds: 2 }],
    [api.syncPush.path, { businessId: "invalid", changes: [] }],
    [api.linkComplete.path, { code: "short", deviceName: "Local" }],
  ] as const) {
    const response = await request("POST", url, body);
    expect(response.status).toBe(400);
    expect(ApiError.parse(await response.json()).error.code).toBe("validation_error");
  }
  const bad = await app.request(api.createBusiness.path, {
    method: "POST", headers: { Authorization: "Bearer " + user, "Content-Type": "application/json" }, body: "{",
  });
  expect(bad.status).toBe(400);
  const preflight = await app.request(api.syncPush.path, {
    method: "OPTIONS", headers: { Origin: "http://localhost:3000", "Access-Control-Request-Method": "POST" },
  });
  expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:3000");
  const existing = newId("business");
  expect((await business(user, existing)).id).toBe(existing);
  const chat = await request("POST", api.chat.path, { businessId: existing, messages: [] });
  expect(chat.status).toBe(503);
  expect(ApiError.parse(await chat.json()).error.code).toBe("minimax_unavailable");
});

test("enforces versions and tenant boundaries across HTTP and sync", async () => {
  const { request, business, link } = harness();
  const a = await business();
  const b = await business(secondUser);
  const url = "/v1/businesses/" + a.id;
  const [first, second] = await Promise.all([
    request("PATCH", url, { expectedVersion: a.version, name: "A" }),
    request("PATCH", url, { expectedVersion: a.version, name: "B" }),
  ]);
  expect([first.status, second.status].sort()).toEqual([200, 409]);
  const stale = first.status === 409 ? first : second;
  expect(ApiError.parse(await stale.json()).error).toMatchObject({ code: "version_conflict", details: { current: { version: 2 } } });
  const device = await link(a.id);
  expect((await request("GET", "/v1/businesses/" + b.id, undefined, device.deviceToken)).status).toBe(404);

  const pull = await request("GET", api.syncPull.path + "?businessId=" + a.id, undefined, device.deviceToken);
  const initial = api.syncPull.res.parse(await pull.json());
  expect(initial.changes.map(({ entity }) => entity)).toEqual(["business", "brand", "preferences", "calendar"]);
  const push = await request("POST", api.syncPush.path, {
    businessId: a.id, changes: [
      { entity: "business", id: a.id, expectedVersion: 1, data: a },
      { entity: "calendar", id: a.id, expectedVersion: 1, data: { businessId: a.id, entries: [] } },
    ],
  }, device.deviceToken);
  expect(SyncPushResponse.parse(await push.json())).toMatchObject({
    applied: [{ entity: "calendar", version: 2 }],
    conflicts: [{ entity: "business", current: { version: 2 } }],
  });
  const delta = await request("GET", api.syncPull.path + "?businessId=" + a.id + "&since=" + encodeURIComponent(initial.cursor), undefined, device.deviceToken);
  expect(api.syncPull.res.parse(await delta.json()).changes.map(({ entity }) => entity)).toEqual(["calendar"]);
});

test("redeems one business-scoped code once and rejects expired codes", async () => {
  const { request, business, code, jump } = harness();
  const { id } = await business();
  const once = await code(id);
  const runs = await Promise.all([
    request("POST", api.linkComplete.path, { code: once, deviceName: "Mac" }, ""),
    request("POST", api.linkComplete.path, { code: once, deviceName: "PC" }, ""),
  ]);
  expect(runs.map((response) => response.status).sort()).toEqual([200, 400]);
  const success = runs.find((response) => response.ok)!;
  expect(success.headers.get("Cache-Control")).toBe("no-store");
  const token = LinkCompleteResponse.parse(await success.json());
  expect(token.businessIds).toEqual([id]);
  expect(token.deviceToken).toMatch(/^mos_device_[A-Za-z0-9_-]{43}$/);
  expect((await request("POST", api.linkStart.path, { businessId: id }, token.deviceToken)).status).toBe(403);
  const expired = await code(id);
  jump(601_000);
  const failure = await request("POST", api.linkComplete.path, { code: expired, deviceName: "PC" }, "");
  expect(ApiError.parse(await failure.json()).error.code).toBe("invalid_link_code");
});

test("updates partial brand metadata and rules, and revokes devices within the organization", async () => {
  const { request, business, link } = harness();
  const first = await business();
  const other = await business(secondUser);
  const base = "/v1/businesses/" + first.id;
  const brand = await request("PATCH", base + "/brand", { colors: ["#AA0000"], expectedVersion: 1 });
  expect(Brand.parse(await brand.json()).version).toBe(2);
  const tone = await request("PATCH", base + "/brand", { tone: "Cercano", expectedVersion: 2 });
  expect(Brand.parse(await tone.json())).toMatchObject({ version: 3, colors: ["#AA0000"], tone: "Cercano" });
  expect((await request("PATCH", base + "/brand", { tone: "Otra voz", expectedVersion: 2 })).status).toBe(409);
  const rule = api.addRule.res.parse(await (await request("POST", base + "/rules", { text: "Sonido ambiente" })).json());
  const removed = await request("PATCH", base + "/rules/" + rule.id, { active: false });
  expect(api.setRuleActive.res.parse(await removed.json()).active).toBe(false);

  const linked = await link(first.id);
  const list = await request("GET", base + "/devices");
  expect(api.listDevices.res.parse(await list.json())).toMatchObject([{ id: linked.deviceId, businessIds: [first.id] }]);
  expect((await request("GET", "/v1/businesses/" + other.id + "/devices")).status).toBe(404);
  const revoke = "/v1/devices/" + linked.deviceId + "/revoke";
  expect((await request("POST", revoke, undefined, secondUser)).status).toBe(404);
  const revoked = await request("POST", revoke);
  expect(Device.parse(await revoked.json()).revokedAt).toBeDefined();
  expect((await request("GET", base, undefined, linked.deviceToken)).status).toBe(401);
});

test("claims once, renews custom leases, fences stale attempts and limits retries", async () => {
  const { request, business, link, jump, repo } = harness();
  const { id } = await business();
  const device = await link(id);
  const token = device.deviceToken;
  const assetId = newId("asset");
  await repo.run((tx) => tx.put("asset", assetId, id, MediaAsset.parse({
    id: assetId, businessId: id, fileName: "clip.mov", sizeBytes: 120, sha256: "a".repeat(64), probe: {}, kind: "video",
    importedAt: new Date(startAt).toISOString(),
  }), null));
  const body = { businessId: id, type: "proxy", input: { assetId }, idempotencyKey: "test-key", compute: "local" };
  expect((await request("POST", api.createJob.path, { ...body, type: "report" })).status).toBe(422);
  const unavailable = await request("POST", api.createJob.path, { ...body, compute: "modal" });
  expect(unavailable.status).toBe(409);
  expect(await unavailable.json()).toMatchObject({ error: { code: "modal_unavailable" } });
  const handles = await Promise.all([request("POST", api.createJob.path, body), request("POST", api.createJob.path, body)]);
  const [first, second] = await Promise.all(handles.map(async (response) => JobHandle.parse(await response.json())));
  expect(first).toEqual(second);
  const claim = () => request("POST", api.workerClaim.path, { types: ["proxy"], leaseSeconds: 30 }, token);
  const result = await Promise.all([claim(), claim()]);
  const claims = await Promise.all(result.map(async (response) => api.workerClaim.res.parse(await response.json()).job));
  expect(claims.filter(Boolean)).toHaveLength(1);
  const job = claims.find((item) => item !== null)!;
  expect(job).toMatchObject({ attempts: 1, status: "processing", claimedBy: device.deviceId });
  const jobUrl = "/v1/jobs/" + job.id;

  jump(20_000);
  const heartbeat = Job.parse(await (await request("POST", jobUrl + "/progress", { progress: 0.5 }, token, 1)).json());
  expect(Date.parse(heartbeat.leaseUntil!) - Date.parse(heartbeat.updatedAt)).toBe(30_000);
  jump(15_000);
  expect(api.workerClaim.res.parse(await (await claim()).json()).job).toBeNull();
  jump(16_000);
  expect(api.workerClaim.res.parse(await (await claim()).json()).job?.attempts).toBe(2);
  const stale = await request("POST", jobUrl + "/complete", {}, token, 1);
  expect(stale.status).toBe(409);
  expect(ApiError.parse(await stale.json()).error.code).toBe("lease_lost");

  const error = { code: "temporary", message: "Fallo transitorio", retryable: true };
  const failed = await request("POST", jobUrl + "/fail", { error }, token, 2);
  expect(Job.parse(await failed.json()).status).toBe("failed");
  expect(api.workerClaim.res.parse(await (await claim()).json()).job?.attempts).toBe(3);
  jump(31_000);
  expect(api.workerClaim.res.parse(await (await claim()).json()).job).toBeNull();
  const renewed = Job.parse(await (await request("GET", jobUrl)).json());
  expect(renewed).toMatchObject({ status: "failed", attempts: 3, error: { code: "lease_expired", retryable: false } });
  const notifications = z.array(Notification).parse(await (await request("GET", api.listNotifications.path)).json());
  expect(notifications).toHaveLength(2);
  const note = await request("PATCH", "/v1/notifications/" + notifications[0]!.id + "/read");
  expect(Notification.parse(await note.json()).read).toBe(true);
});

test("publishes render metadata for the preview and for the HQ file of the version in use", async () => {
  const ts = new Date(startAt).toISOString();
  const objects = new Map<string, Uint8Array>();
  const signed = (key: string) => ({ url: "https://storage.example/" + encodeURIComponent(key), expiresAt: ts });
  const storage = new ObjectStorage({
    presignPut: async (key) => signed(key), presignGet: async (key) => signed(key),
    head: async (key) => objects.has(key) ? { sizeBytes: objects.get(key)!.length } : null,
    delete: async (key) => { objects.delete(key); },
  }, async (url) => new Response(new Uint8Array(objects.get(decodeURIComponent(new URL(String(url)).pathname.slice(1)))!)));
  const { request, business, link, repo } = harness(storage);
  const b = await business();
  const { deviceToken } = await link(b.id);
  const campaignId = newId("campaign");
  const contentId = newId("content");
  const revisionId = newId("revision");
  const editPlan = EditPlan.parse({ title: "Lancio", clips: [{ assetId: newId("asset"), start: 0, end: 1 }] });
  await repo.run(async (tx) => {
    await tx.put("campaign", campaignId, b.id, Campaign.parse({ id: campaignId, businessId: b.id, title: "Lancio", objective: "Reels", createdAt: ts, updatedAt: ts }), null);
    await tx.put("content", contentId, b.id, ContentItem.parse({
      id: contentId, campaignId, businessId: b.id, kind: "reel", title: "Margherita", status: "ready", currentRevisionId: revisionId,
      createdAt: ts, updatedAt: ts,
    }), null);
    await tx.put("revision", revisionId, b.id, Revision.parse({ id: revisionId, contentId, number: 1, createdAt: ts, editPlan }), null);
  });
  const contentUrl = "/v1/contents/" + contentId;
  const use = () => request("POST", contentUrl + "/use", { revisionId });
  expect((await request("POST", "/v1/revisions/" + revisionId + "/render-final", {})).status).toBe(404);
  expect((await request("POST", contentUrl + "/approve", { revisionId })).status).toBe(404);
  const withoutPreview = await use();
  expect(withoutPreview.status).toBe(409);
  expect(await withoutPreview.json()).toMatchObject({ error: { code: "preview_required" } });
  async function complete(kind: "preview" | "final") {
    const type = kind === "preview" ? "render_preview" : "render_final";
    const claim = await request("POST", api.workerClaim.path, { types: [type] }, deviceToken);
    const job = api.workerClaim.res.parse(await claim.json()).job!;
    let deliverable = Deliverable.parse({
      id: newId("deliverable"), revisionId, kind, path: kind + ".mp4", width: 720, height: 1280,
      sizeBytes: 120, sha256: "a".repeat(64), createdAt: ts, qa: { passed: true, checks: [], at: ts },
    });
    if (kind === "preview") {
      for (const qa of [
        undefined,
        { passed: false, checks: [], at: ts },
        { passed: true, checks: [], fileSha256: "b".repeat(64), at: ts },
        { passed: true, checks: [{ name: "video", passed: false, severity: "blocker" as const }], at: ts },
      ]) {
        await repo.run(async (tx) => {
          const row = (await tx.get("revision", revisionId))!;
          await tx.put("revision", revisionId, b.id, { ...row.data, preview: { ...deliverable, qa } }, row.version);
        });
        // The version's own preview is still rendering: it cannot be chosen yet.
        const response = await use();
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({ error: { code: "content_rendering" } });
      }
      const upload = "/v1/businesses/" + b.id + "/uploads?kind=deliverable&id=" + deliverable.id + "&jobId=" + job.id;
      const ticket = api.requestUpload.res.parse(await (await request("POST", upload,
        { fileName: "preview.mp4", sizeBytes: deliverable.sizeBytes, mime: "video/mp4" }, deviceToken, job.attempts)).json());
      expect(ticket.objectKey).toContain(job.id + "-1-preview.mp4");
      const bytes = new Uint8Array(deliverable.sizeBytes).fill(7);
      deliverable = { ...deliverable, objectKey: ticket.objectKey, location: "synced", sha256: createHash("sha256").update(bytes).digest("hex") };
      objects.set(ticket.objectKey, new Uint8Array(bytes.length));
      expect((await request("POST", "/v1/jobs/" + job.id + "/complete", { result: { deliverable } }, deviceToken, job.attempts)).status).toBe(400);
      objects.set(ticket.objectKey, bytes);
    }
    const finish = () => request("POST", "/v1/jobs/" + job.id + "/complete", { result: { deliverable } }, deviceToken, job.attempts);
    const response = await finish();
    expect(response.status).toBe(200);
    const saved = Job.parse(await response.json());
    expect(saved.status).toBe("completed");
    expect(await (await finish()).json()).toEqual(saved);
    const file = await request("GET", "/v1/deliverables/" + deliverable.id + "/url");
    expect(await file.json()).toMatchObject({ location: kind === "preview" ? "remote" : "local" });
    return job.id;
  }
  const submitted = await request("POST", api.createJob.path, {
    businessId: b.id, type: "render_preview", input: { revisionId }, idempotencyKey: "preview",
  });
  expect(submitted.status).toBe(202);
  await complete("preview");
  const chosen = api.useRevision.res.parse(await (await use()).json());
  expect(chosen.content).toMatchObject({ status: "ready", pendingUseRevisionId: revisionId });
  const firstFinal = chosen.job!;
  const runner = api.workerClaim.res.parse(await (await request("POST", api.workerClaim.path,
    { types: ["render_final"] }, deviceToken)).json()).job!;
  expect(runner.id).toBe(firstFinal.jobId);
  const terminal = await request("POST", "/v1/jobs/" + runner.id + "/fail",
    { error: { code: "renderer_failed", message: "Fallo de render", retryable: false } }, deviceToken, runner.attempts);
  expect(terminal.status).toBe(200);
  const failed = Job.parse(await terminal.json());
  expect(failed.status).toBe("failed");
  const retries = await Promise.all([use(), use()]);
  const [retry, duplicate] = await Promise.all(retries.map(async (response) => api.useRevision.res.parse(await response.json()).job));
  expect(retry).toEqual(duplicate);
  expect(retry!.jobId).not.toBe(runner.id);
  expect(retry!.status).toBe("queued");
  expect(await (await request("GET", "/v1/jobs/" + runner.id)).json()).toEqual(failed);
  expect((await request("POST", "/v1/jobs/" + runner.id + "/complete", {}, deviceToken, runner.attempts)).status).toBe(409);
  expect(await complete("final")).toBe(retry!.jobId);
  const inUse = api.useRevision.res.parse(await (await use()).json());
  expect(inUse.job).toBeUndefined();
  expect(inUse.content).toMatchObject({ inUseRevisionId: revisionId });
  const finals = await repo.run((tx) => tx.list("deliverable", [b.id]));
  expect(finals.filter(({ data }) => data.kind === "final")).toHaveLength(1);
  const view = api.getContent.res.parse(await (await request("GET", contentUrl)).json());
  expect(view.content).toMatchObject({ status: "ready", inUseRevisionId: revisionId });
  expect(view.content.pendingUseRevisionId).toBeUndefined();
  expect(view.revisions[0]?.final?.path).toBe("final.mp4");
  expect(await (await request("GET", "/v1/revisions/" + revisionId + "/image-url?file=storyboard-10")).json()).toEqual({ location: "local" });
  expect((await request("GET", "/v1/revisions/" + revisionId + "/image-url?file=storyboard-11")).status).toBe(400);

  const nextId = newId("revision");
  await repo.run(async (tx) => {
    await tx.put("revision", nextId, b.id, Revision.parse({ id: nextId, contentId, number: 2, createdAt: ts }), null);
    const item = (await tx.get("content", contentId))!;
    await tx.put("content", contentId, b.id, { ...item.data, status: "ready", currentRevisionId: nextId }, item.version);
  });
  const feedback = { revisionId: nextId, feedback: "Mantener el sonido de la cocina." };
  const corrected = await request("POST", contentUrl + "/feedback", feedback);
  const rule = api.sendFeedback.res.parse(await corrected.json()).rule;
  expect(rule?.source).toMatchObject({ kind: "correction", revisionId: nextId });
  const repeated = await request("POST", contentUrl + "/feedback", feedback);
  expect(api.sendFeedback.res.parse(await repeated.json()).rule).toEqual(rule);
  const profile = BusinessBundle.parse(await (await request("GET", "/v1/businesses/" + b.id)).json());
  expect(profile.preferences.rules).toEqual([rule]);
});

test("registers a probed upload only after PUT and grants its original to the active scoped attempt", async () => {
  const bytes = Buffer.alloc(16044);
  bytes.write("RIFF", 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24); bytes.writeUInt32LE(16000, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36); bytes.writeUInt32LE(bytes.length - 44, 40);
  const expiresAt = new Date(startAt + 60_000).toISOString();
  const objects = new Map<string, Buffer>();
  const address = (key: string) => "https://storage.example/" + encodeURIComponent(key);
  const storage = new ObjectStorage({
    presignPut: async (key) => ({ url: address(key), expiresAt }),
    presignGet: async (key) => ({ url: address(key), expiresAt }),
    head: async (key) => objects.has(key) ? { sizeBytes: objects.get(key)!.length } : null,
    delete: async (key) => { objects.delete(key); },
  }, async (url) => new Response(new Uint8Array(objects.get(decodeURIComponent(new URL(String(url)).pathname.slice(1)))!)));
  const { request, business, link, jump } = harness(storage);
  const { id } = await business();
  const other = await business(secondUser);
  const base = "/v1/businesses/" + id;
  const issue = async (sizeBytes: number) => api.requestUpload.res.parse(await (await request("POST", base + "/uploads",
    { fileName: "recording.wav", mime: "audio/wav", sizeBytes })).json());
  const ticket = await issue(bytes.length);
  const complete = (objectKey = ticket.objectKey, token = user) => request("POST", base + "/uploads/complete", { objectKey }, token);
  expect((await complete()).status).toBe(409);
  expect((await complete(ticket.objectKey, secondUser)).status).toBe(404);
  expect((await complete(ticket.objectKey.replace(id, other.id))).status).toBe(404);
  expect(await (await request("GET", base + "/assets")).json()).toEqual([]);
  objects.set(ticket.objectKey, Buffer.alloc(bytes.length - 1));
  expect(await (await complete()).json()).toMatchObject({ error: { code: "upload_size_mismatch" } });
  objects.set(ticket.objectKey, Buffer.alloc(bytes.length));
  expect(await (await complete()).json()).toMatchObject({ error: { code: "invalid_media" } });
  objects.set(ticket.objectKey, bytes);
  const response = await complete();
  expect(response.status).toBe(200);
  const asset = MediaAsset.parse(await response.json());
  expect(asset).toMatchObject({
    kind: "audio", location: "remote-only", sha256: createHash("sha256").update(bytes).digest("hex"), probe: { durationSec: 1, hasAudio: true },
  });
  expect(await (await complete()).json()).toEqual(asset);
  expect(await (await request("GET", base + "/assets")).json()).toEqual([asset]);
  const query = "/v1/sync/pull?businessId=" + id;
  expect(api.syncPull.res.parse(await (await request("GET", query)).json()).changes.find(({ entity }) => entity === "asset"))
    .toMatchObject({ id: asset.id, data: asset });
  const expired = await issue(bytes.length);
  const first = await link(id);
  const next = await link(id);
  const input = { businessId: id, type: "transcribe", input: { assetId: asset.id }, idempotencyKey: "transcript" };
  const handle = JobHandle.parse(await (await request("POST", api.createJob.path, input)).json());
  const claim = (token: string) => request("POST", api.workerClaim.path, { types: ["transcribe"] }, token);
  expect(api.workerClaim.res.parse(await (await claim(first.deviceToken)).json()).job?.id).toBe(handle.jobId);
  const source = "/v1/jobs/" + handle.jobId + "/assets/" + asset.id + "/source";
  expect((await request("GET", source, undefined, next.deviceToken, 1)).status).toBe(409);
  expect(await (await request("GET", source, undefined, first.deviceToken, 1)).json()).toMatchObject({ asset, source: { location: "remote" } });
  expect((await request("POST", "/v1/devices/" + first.deviceId + "/revoke")).status).toBe(200);
  expect((await request("GET", source, undefined, first.deviceToken, 1)).status).toBe(401);
  expect(api.workerClaim.res.parse(await (await claim(next.deviceToken)).json()).job?.attempts).toBe(2);
  expect((await request("GET", source, undefined, next.deviceToken, 1)).status).toBe(409);
  expect((await request("GET", source, undefined, next.deviceToken, 2)).status).toBe(200);
  jump(61_000);
  expect((await complete(expired.objectKey)).status).toBe(410);
}, 30_000);

test("creates a campaign scoped to its business and rejects foreign businesses and invalid bodies", async () => {
  const { request, business } = harness();
  const { id } = await business();
  const path = "/v1/businesses/" + id + "/campaigns";
  expect(api.listCampaigns.res.parse(await (await request("GET", path)).json())).toEqual([]);

  const created = await request("POST", path, { title: "  Verano  ", objective: "Abrir la terraza" });
  expect(created.status).toBe(201);
  const campaign = api.createCampaign.res.parse(await created.json());
  expect(campaign).toMatchObject({ businessId: id, title: "Verano", objective: "Abrir la terraza", status: "planning", contentIds: [], sourceAssetIds: [], version: 1 });
  expect(api.listCampaigns.res.parse(await (await request("GET", path)).json())).toEqual([campaign]);
  expect((await request("GET", "/v1/campaigns/" + campaign.id)).status).toBe(200);

  expect((await request("POST", path, { title: "Ajena", objective: "x" }, secondUser)).status).toBe(404);
  expect((await request("GET", path, undefined, secondUser)).status).toBe(404);
  for (const body of [{}, { title: "  ", objective: "x" }, { title: "a", objective: "" }, { title: "a".repeat(121), objective: "x" },
    { title: "a", objective: "x", businessId: newId("business") }]) {
    expect((await request("POST", path, body)).status).toBe(400);
  }
  expect((await request("POST", path, { title: "a", objective: "x" }, "")).status).toBe(401);
  expect(api.listCampaigns.res.parse(await (await request("GET", path)).json())).toEqual([campaign]);
});
