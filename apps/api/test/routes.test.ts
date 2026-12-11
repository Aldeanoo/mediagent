import { once } from "node:events";
import { serve } from "@hono/node-server";
import {
  API_ROUTES, ApiError, Brand, BusinessBundle, Campaign, ContentItem, Deliverable, Device, Job, JobHandle, LinkCompleteResponse,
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

test("queues Website Studio builds and signs only the archive from the completed attempt", async () => {
  const expiresAt = new Date(startAt + 120_000).toISOString();
  const uploaded = new Map<string, number>();
  const storage = new ObjectStorage({
    presignPut: async () => ({ url: "https://storage.example/upload", expiresAt }),
    presignGet: async () => ({ url: "https://storage.example/site.zip", expiresAt }),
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
  expect(await (await request("GET", path)).json()).toMatchObject({
    jobId: job.id, status: "completed", result, zip: { location: "remote", url: "https://storage.example/site.zip" },
  });

  jump(1000);
  expect((await request("POST", path)).status).toBe(202);
  const second = await claim();
  expect((await finish(second.id, { ...result, zipSizeBytes: MAX_UPLOAD_BYTES + 1, zipLocation: "local" })).status).toBe(200);
  expect(await (await request("GET", path)).json()).toMatchObject({
    jobId: second.id, status: "completed", zip: { location: "local" },
  });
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
  const { request, business, link, jump } = harness();
  const { id } = await business();
  const device = await link(id);
  const token = device.deviceToken;
  const body = { businessId: id, type: "proxy", input: {}, idempotencyKey: "test-key", compute: "local" };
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

test("moves real render metadata through review, learned rule, approval and final readiness", async () => {
  const { request, business, link, repo } = harness();
  const b = await business();
  const { deviceToken } = await link(b.id);
  const campaignId = newId("campaign");
  const contentId = newId("content");
  const revisionId = newId("revision");
  const ts = new Date(startAt).toISOString();
  await repo.run(async (tx) => {
    await tx.put("campaign", campaignId, b.id, Campaign.parse({ id: campaignId, businessId: b.id, title: "Lancio", objective: "Reels", createdAt: ts, updatedAt: ts }), null);
    await tx.put("content", contentId, b.id, ContentItem.parse({
      id: contentId, campaignId, businessId: b.id, kind: "reel", title: "Margherita", status: "rendering", currentRevisionId: revisionId,
      createdAt: ts, updatedAt: ts,
    }), null);
    await tx.put("revision", revisionId, b.id, Revision.parse({ id: revisionId, contentId, number: 1, createdAt: ts }), null);
  });
  const contentUrl = "/v1/contents/" + contentId;
  const renderUrl = "/v1/revisions/" + revisionId + "/render-final";
  expect((await request("POST", renderUrl, {})).status).toBe(409);
  async function complete(kind: "preview" | "final") {
    const type = kind === "preview" ? "render_preview" : "render_final";
    const claim = await request("POST", api.workerClaim.path, { types: [type] }, deviceToken);
    const job = api.workerClaim.res.parse(await claim.json()).job!;
    const deliverable = Deliverable.parse({
      id: newId("deliverable"), revisionId, kind, path: kind + ".mp4", width: 720, height: 1280,
      sizeBytes: 120, sha256: "a".repeat(64), createdAt: ts, qa: { passed: true, checks: [], at: ts },
    });
    const finish = await request("POST", "/v1/jobs/" + job.id + "/complete", { result: { deliverable } }, deviceToken, job.attempts);
    expect(finish.status).toBe(200);
    expect(Job.parse(await finish.json()).status).toBe(kind === "preview" ? "review" : "completed");
    const file = await request("GET", "/v1/deliverables/" + deliverable.id + "/url");
    expect(await file.json()).toEqual({ location: "local" });
  }
  const submitted = await request("POST", api.createJob.path, {
    businessId: b.id, type: "render_preview", input: { revisionId }, idempotencyKey: "preview",
  });
  expect(submitted.status).toBe(202);
  await complete("preview");
  const approved = await request("POST", contentUrl + "/approve", { revisionId });
  expect(ContentItem.parse(await approved.json()).status).toBe("approved");
  expect((await request("POST", renderUrl, {})).status).toBe(202);
  await complete("final");
  const view = api.getContent.res.parse(await (await request("GET", contentUrl)).json());
  expect(view.content.status).toBe("final_ready");
  expect(view.revisions[0]?.final?.path).toBe("final.mp4");
  expect(await (await request("GET", "/v1/revisions/" + revisionId + "/image-url?file=storyboard-10")).json()).toEqual({ location: "local" });
  expect((await request("GET", "/v1/revisions/" + revisionId + "/image-url?file=storyboard-11")).status).toBe(400);

  const nextId = newId("revision");
  await repo.run(async (tx) => {
    await tx.put("revision", nextId, b.id, Revision.parse({ id: nextId, contentId, number: 2, createdAt: ts }), null);
    const item = (await tx.get("content", contentId))!;
    await tx.put("content", contentId, b.id, { ...item.data, status: "in_review", currentRevisionId: nextId }, item.version);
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
