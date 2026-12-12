import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { API_ROUTES, BusinessBundle, Job, newId } from "@mos/schemas";
import { objectKey, ObjectStorage } from "@mos/storage";
import { createApp } from "../src/app.ts";
import { MemoryRepo } from "../src/memory-repo.ts";

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

async function fixture() {
  const objects = new Map<string, Uint8Array>();
  const ticket = (method: string, key: string) => ({
    url: "https://storage.example/" + method + "/" + encodeURIComponent(key),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  const storage = new ObjectStorage({
    presignPut: async (key) => ticket("put", key),
    presignGet: async (key) => ticket("get", key),
    head: async (key) => objects.has(key) ? { sizeBytes: objects.get(key)!.length } : null,
    delete: async (key) => { objects.delete(key); },
  }, async (url) => new Response(objects.get(decodeURIComponent(String(url).split("/get/")[1] ?? "")) as Uint8Array<ArrayBuffer>));
  const repo = new MemoryRepo();
  const app = createApp({ repo, storage, verifyUser: async (token) => ["owner", "outsider"].includes(token) ? token : null });
  const request = (method: string, url: string, body?: unknown, token = "owner", attempts?: number) => app.request(url, {
    method,
    headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}),
      ...(attempts ? { "X-Job-Attempt": String(attempts) } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const created = await request("POST", "/v1/businesses", { business: { slug: "style-fixture", name: "Prueba de estilo" } });
  const { business } = BusinessBundle.parse(await created.json());
  const businessPath = "/v1/businesses/" + business.id;
  const start = await request("POST", "/v1/link/start", { businessId: business.id });
  const { code } = API_ROUTES.linkStart.res.parse(await start.json());
  const linked = await request("POST", "/v1/link/complete", { code, deviceName: "Trabajador" });
  const device = API_ROUTES.linkComplete.res.parse(await linked.json());
  return { repo, storage, objects, business, device, businessPath, request, app };
}

test("reference upload validates format, isolation, limit, hash and idempotent confirmation", async () => {
  const { businessPath, request, objects, device } = await fixture();
  const path = businessPath + "/style-references";
  const bytes = Buffer.from("00000018667479706d70343200000000", "hex");
  const upload = { fileName: "ref.mp4", mime: "video/mp4", sizeBytes: bytes.length, userBrief: "Imita el ritmo." };
  expect((await request("POST", path + "/upload", { ...upload, sizeBytes: 51 * 1024 ** 2 })).status).toBe(413);
  expect((await request("POST", path + "/upload", { ...upload, mime: "video/webm" })).status).toBe(415);
  expect((await request("POST", path + "/upload", { ...upload, fileName: "../ref.mp4" })).status).toBe(400);
  const ticketResponse = await request("POST", path + "/upload", upload);
  expect(ticketResponse.status).toBe(201);
  const ticket = API_ROUTES.requestStyleReferenceUpload.res.parse(await ticketResponse.json());
  const body = { uploadId: ticket.uploadId, sha256: digest(bytes) };
  expect((await request("POST", path + "/complete", body, "outsider")).status).toBe(404);
  expect((await request("POST", path + "/complete", body)).status).toBe(409);
  expect(await (await request("GET", path)).json()).toEqual([]);
  objects.set(ticket.objectKey, Buffer.alloc(bytes.length));
  expect((await request("POST", path + "/complete", { ...body, sha256: digest(Buffer.alloc(bytes.length)) })).status).toBe(422);
  objects.set(ticket.objectKey, bytes);
  expect((await request("POST", path + "/complete", { ...body, sha256: "f".repeat(64) })).status).toBe(422);
  const done = await request("POST", path + "/complete", body);
  expect(done.status).toBe(202);
  const { job, reference } = API_ROUTES.completeStyleReferenceUpload.res.parse(await done.json());
  const again = API_ROUTES.completeStyleReferenceUpload.res.parse(await (await request("POST", path + "/complete", body)).json());
  expect(again.job).toEqual(job);
  expect((await request("GET", path + "/" + reference.id, undefined, "outsider")).status).toBe(404);

  const claim = await request("POST", "/v1/worker/claim", { types: ["analyze_reference"] }, device.deviceToken);
  const running = Job.parse((await claim.json()).job);
  const source = "/v1/jobs/" + job.jobId + "/reference/source";
  expect((await request("GET", source, undefined, device.deviceToken, running.attempts + 1)).status).toBe(409);
  expect((await request("GET", source, undefined, device.deviceToken, running.attempts)).status).toBe(200);
  const deleted = await request("DELETE", path + "/" + reference.id);
  expect(deleted.status).toBe(200);
  expect(objects.has(ticket.objectKey)).toBe(false);
  expect((await request("GET", source, undefined, device.deviceToken, running.attempts)).status).toBe(409);
  const cleanup = API_ROUTES.deleteStyleReference.res.parse(await deleted.json());
  expect(cleanup.job?.status).toBe("queued");
});

test("queues public references, accepts isolated worker results and saves versioned styles", async () => {
  const { businessPath, request, device, business, repo } = await fixture();
  const path = businessPath + "/style-references";
  for (const url of ["https://localhost/a.mp4", "https://youtube.com.evil.example/watch?v=abcdefghijk", "https://name:pass@youtube.com/watch?v=abcdefghijk", "https://www.youtube.com/playlist?list=x"]) {
    expect((await request("POST", path, { url, userBrief: "Gancho" })).status).toBe(400);
  }
  const created = await request("POST", path, { url: "https://www.youtube.com/watch?v=abcdefghijk&list=ignore", userBrief: "Gancho" });
  expect(created.status).toBe(202);
  const { reference } = API_ROUTES.createStyleReferenceLink.res.parse(await created.json());
  const synced = API_ROUTES.syncPull.res.parse(await (await request("GET", "/v1/sync/pull?businessId=" + business.id)).json());
  expect(synced.changes.some((change) => change.entity === "job")).toBe(false);
  expect(reference.source).toEqual({ kind: "link", url: "https://www.youtube.com/watch?v=abcdefghijk", platform: "youtube" });
  const claim = await request("POST", "/v1/worker/claim", { types: ["analyze_reference"] }, device.deviceToken);
  const running = Job.parse((await claim.json()).job);
  const prefix = "references/" + reference.id + "/" + "f".repeat(64) + "/";
  const complete = "/v1/jobs/" + running.id + "/complete";
  const result = { metrics: { schemaVersion: 1, shots: [{ startSec: 0, endSec: 2, durationSec: 2, transition: "unknown" }] },
    keyframes: [{ path: prefix + "frame-001.jpg", atSec: 1, shotIndex: 0, reason: "shot" }], contactSheetPath: prefix + "contact.jpg" };
  expect((await request("POST", complete, { result: { ...result, contactSheetPath: "../contact.jpg" } }, device.deviceToken, running.attempts)).status).toBe(400);
  expect((await request("POST", complete, { result }, device.deviceToken, running.attempts)).status).toBe(200);
  const ref = path + "/" + reference.id;
  const readyForVisual = API_ROUTES.getStyleReference.res.parse(await (await request("GET", ref)).json());
  expect(readyForVisual.status).toBe("awaiting_visual");
  const visual = { framing: "Primer plano", cameraMovement: "Estático", subtitleStyle: { style: "none" },
    structure: { hook: "Abrir en acción", development: "Mostrar el proceso", closing: "Mostrar el resultado" },
    colorGrade: "Cálido", music: "Sin música", summary: "Planos cortos y color cálido" };
  expect((await request("POST", ref + "/visual", { visual, expectedVersion: 1 })).status).toBe(409);
  const readyResponse = await request("POST", ref + "/visual", { visual, expectedVersion: readyForVisual.version });
  const ready = API_ROUTES.recordStyleAnalysis.res.parse(await readyResponse.json());
  expect(ready.status).toBe("ready");
  const updated = await request("PATCH", ref, { expectedVersion: ready.version, profile: { ...ready.profile, name: "Prueba" } });
  expect(updated.status).toBe(200);
  const base = businessPath + "/styles";
  const style = API_ROUTES.saveBusinessStyle.res.parse(await (await request("POST", base, { name: "Cocina", referenceId: ready.id })).json());
  expect(style.referenceIds).toEqual([ready.id]);
  expect((await request("GET", base + "/" + style.id, undefined, "outsider")).status).toBe(404);
  expect((await request("PATCH", base + "/" + style.id, { expectedVersion: 2, name: "Nuevo" })).status).toBe(409);
  expect((await request("PATCH", base + "/" + style.id, { expectedVersion: 1, name: "Nuevo" })).status).toBe(200);
  const contentId = newId("content");
  await repo.run(async (tx) => {
    const now = await tx.now();
    await tx.put("content", contentId, business.id, {
      id: contentId, businessId: business.id, campaignId: newId("campaign"), kind: "reel", title: "Pieza",
      copy: { caption: "", hashtags: [] }, platforms: [], status: "draft", createdAt: now, updatedAt: now, version: 1,
    }, null);
  });
  const attachment = businessPath + "/contents/" + contentId + "/style";
  expect((await request("POST", attachment, { styleId: style.id, styleReferenceId: ready.id })).status).toBe(400);
  expect((await request("POST", attachment, { styleId: style.id })).status).toBe(200);
  const content = await request("GET", "/v1/contents/" + contentId);
  expect(API_ROUTES.getContent.res.parse(await content.json()).style?.profile?.name).toBe("Nuevo");
  expect((await request("DELETE", ref)).status).toBe(200);
  const reusable = API_ROUTES.getBusinessStyle.res.parse(await (await request("GET", base + "/" + style.id)).json());
  expect(reusable.referenceIds).toEqual([]);
  expect((await request("DELETE", base + "/" + style.id)).status).toBe(200);
  expect(API_ROUTES.getContent.res.parse(await (await request("GET", "/v1/contents/" + contentId)).json()).content.styleId).toBeUndefined();
});

test("reference media route enforces auth and business scope and returns signed URLs with local fallbacks", async () => {
  const { app, business, businessPath, request, objects, device } = await fixture();
  const path = businessPath + "/style-references";
  const bytes = Buffer.from("00000018667479706d70343200000000", "hex");

  // 1. Upload reference video + complete
  const upload = { fileName: "ref.mp4", mime: "video/mp4", sizeBytes: bytes.length, userBrief: "Ritmo rápido." };
  const ticket = API_ROUTES.requestStyleReferenceUpload.res.parse(await (await request("POST", path + "/upload", upload)).json());
  objects.set(ticket.objectKey, bytes);
  const { reference } = API_ROUTES.completeStyleReferenceUpload.res.parse(
    await (await request("POST", path + "/complete", { uploadId: ticket.uploadId, sha256: digest(bytes) })).json(),
  );

  // Worker completes analysis with 2 keyframes + contact sheet
  const claim = await request("POST", "/v1/worker/claim", { types: ["analyze_reference"] }, device.deviceToken);
  const running = Job.parse((await claim.json()).job);
  const prefix = "references/" + reference.id + "/" + "a".repeat(64) + "/";
  const result = {
    metrics: { schemaVersion: 1, shots: [{ startSec: 0, endSec: 2, durationSec: 2, transition: "cut" }] },
    keyframes: [
      { path: prefix + "frame-001.jpg", atSec: 0.5, shotIndex: 0, reason: "hook" },
      { path: prefix + "frame-002.jpg", atSec: 1.5, shotIndex: 0, reason: "shot" },
    ],
    contactSheetPath: prefix + "contact.jpg",
  };
  expect((await request("POST", "/v1/jobs/" + running.id + "/complete", { result }, device.deviceToken, running.attempts)).status).toBe(200);

  // Stage frame-001.jpg and contact.jpg in remote storage; leave frame-002.jpg local-only
  objects.set(objectKey(business.id, "style-reference", reference.id, "frame-001.jpg"), Buffer.from([0xff, 0xd8, 0xff]));
  objects.set(objectKey(business.id, "style-reference", reference.id, "contact.jpg"), Buffer.from([0xff, 0xd8, 0xff]));

  const mediaPath = path + "/" + reference.id + "/media";

  // Auth required (no token -> 401)
  expect((await app.request(mediaPath)).status).toBe(401);

  // Outsider forbidden/unscoped (-> 404)
  expect((await request("GET", mediaPath, undefined, "outsider")).status).toBe(404);

  // Another business owned by the same user cannot read this reference
  const otherCreated = await request("POST", "/v1/businesses", { business: { slug: "other-style-biz", name: "Otro negocio" } });
  const { business: otherBusiness } = BusinessBundle.parse(await otherCreated.json());
  expect((await request("GET", "/v1/businesses/" + otherBusiness.id + "/style-references/" + reference.id + "/media")).status).toBe(404);

  // Authorized owner receives short-lived signed URLs for uploaded video, contact sheet and uploaded keyframe,
  // plus honest local fallback for the un-uploaded keyframe.
  const mediaRes = await request("GET", mediaPath);
  expect(mediaRes.status).toBe(200);
  expect(mediaRes.headers.get("cache-control")).toBe("no-store");
  const media = API_ROUTES.styleReferenceMedia.res.parse(await mediaRes.json());
  expect(media.video.location).toBe("remote");
  if (media.video.location === "remote") {
    expect(media.video.url).toContain(encodeURIComponent(ticket.objectKey));
    expect(Date.parse(media.video.expiresAt)).toBeGreaterThan(Date.now());
  }
  expect(media.contactSheet?.location).toBe("remote");
  expect(media.keyframes).toHaveLength(2);
  expect(media.keyframes[0]?.path).toBe(prefix + "frame-001.jpg");
  expect(media.keyframes[0]?.media.location).toBe("remote");
  expect(media.keyframes[1]?.path).toBe(prefix + "frame-002.jpg");
  expect(media.keyframes[1]?.media).toEqual({ location: "local" });

  // Link reference with nothing uploaded returns honest local fallback
  const linkCreated = API_ROUTES.createStyleReferenceLink.res.parse(
    await (await request("POST", path, { url: "https://www.youtube.com/watch?v=abcdefghijk", userBrief: "Solo enlace." })).json(),
  );
  const linkMediaRes = await request("GET", path + "/" + linkCreated.reference.id + "/media");
  expect(linkMediaRes.status).toBe(200);
  const linkMedia = API_ROUTES.styleReferenceMedia.res.parse(await linkMediaRes.json());
  expect(linkMedia).toEqual({ video: { location: "local" }, keyframes: [] });
});
