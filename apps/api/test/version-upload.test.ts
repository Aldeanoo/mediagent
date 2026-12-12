import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  API_ROUTES, ApiError, BusinessBundle, Campaign, ContentItem, EditPlan, ImportVersionJobResult, Job, LinkCompleteResponse, LinkStartResponse,
  MAX_UPLOAD_BYTES, MAX_VERSION_UPLOAD_BYTES, MediaAsset, Revision, UPLOAD_BLOCKERS, newId,
} from "@mos/schemas";
import { ObjectStorage } from "@mos/storage";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { MemoryRepo } from "../src/memory-repo.ts";
import { discardEndedUpload } from "../src/version-upload.ts";

const api = API_ROUTES;
const owner = "owner";
const stranger = "stranger";
const startAt = Date.parse("2026-07-14T11:00:00Z");
const ts = new Date(startAt).toISOString();
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

let dir: string;
const clips: Record<"valid" | "horizontal" | "small" | "silentAudio" | "damaged", Buffer> = {} as never;

async function encode(name: string, args: string[]) {
  const path = join(dir, name);
  await promisify(execFile)(process.env.MOS_FFMPEG ?? "ffmpeg", ["-hide_banner", "-v", "error", "-y", ...args, path], { windowsHide: true });
  return readFile(path);
}
const picture = (size: string) => ["-f", "lavfi", "-i", `testsrc2=size=${size}:rate=30:duration=4`,
  "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=4",
  "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "-movflags", "+faststart"];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "mos-version-upload-"));
  clips.valid = await encode("valid.mp4", picture("720x1280"));
  clips.horizontal = await encode("horizontal.mp4", picture("2280x1280"));
  clips.small = await encode("small.mp4", picture("360x640"));
  clips.silentAudio = await encode("audio.mp4", ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2", "-c:a", "aac"]);
  clips.damaged = Buffer.from("this is not a video, only bytes named like one");
}, 60_000);

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

async function harness(maxObjectMB = "") {
  let now = startAt;
  const repo = new MemoryRepo(() => now);
  const objects = new Map<string, Buffer>();
  let reads = 0;
  let deletesFail = false;
  const address = (key: string) => "https://storage.example/" + encodeURIComponent(key);
  const keyOf = (url: string) => decodeURIComponent(new URL(url).pathname.slice(1));
  const storage = new ObjectStorage({
    presignPut: async (key) => ({ url: address(key), expiresAt: new Date(startAt + 7_200_000).toISOString() }),
    presignGet: async (key) => ({ url: address(key), expiresAt: new Date(startAt + 120_000).toISOString() }),
    head: async (key) => objects.has(key) ? { sizeBytes: objects.get(key)!.length } : null,
    delete: async (key) => {
      if (deletesFail) throw new Error("storage down");
      objects.delete(key);
    },
  }, async (url) => {
    reads++;
    return new Response(new Uint8Array(objects.get(keyOf(String(url)))!));
  }, maxObjectMB);
  const app = createApp({ repo, storage, verifyUser: async (token) => [owner, stranger].includes(token) ? token : null });
  const request = (method: string, url: string, body?: unknown, token = owner, attempt?: number) => app.request(url, {
    method,
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(attempt ? { "X-Job-Attempt": String(attempt) } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = async (response: Response | Promise<Response>) => (await response).json();
  const errorOf = async (response: Response) => ApiError.parse(await response.json()).error;

  async function business(token = owner, slug = "fuoco") {
    const created = await request("POST", api.createBusiness.path, { business: { name: "Fuoco", slug } }, token);
    return BusinessBundle.parse(await created.json()).business.id;
  }
  const businessId = await business();
  const { code } = LinkStartResponse.parse(await json(request("POST", api.linkStart.path, { businessId })));
  const { deviceToken } = LinkCompleteResponse.parse(await json(request("POST", api.linkComplete.path, { code, deviceName: "Local" }, "")));

  const assetId = newId("asset");
  const plan = (start: number) => EditPlan.parse({ title: "Forno", clips: [{ assetId, start, end: 9 }] });
  /** A content with a generated v1 (`generated: false` leaves it without any version). */
  async function seedContent(options: { id?: string; generated?: boolean } = {}) {
    const id = options.id ?? businessId;
    const campaignId = newId("campaign"), contentId = newId("content"), revisionId = newId("revision");
    const generated = options.generated ?? true;
    await repo.run(async (tx) => {
      await tx.put("campaign", campaignId, id, Campaign.parse({
        id: campaignId, businessId: id, title: "Lancio", objective: "Reels", sourceAssetIds: [assetId], createdAt: ts, updatedAt: ts,
      }), null);
      if (!await tx.get("asset", assetId)) {
        await tx.put("asset", assetId, id, MediaAsset.parse({
          id: assetId, businessId: id, fileName: "forno.mov", sha256: "a".repeat(64), kind: "video", importedAt: ts, sizeBytes: 120, probe: { durationSec: 10 },
        }), null);
      }
      await tx.put("content", contentId, id, ContentItem.parse({
        id: contentId, businessId: id, campaignId, kind: "reel", title: "Margherita", status: "draft",
        currentRevisionId: generated ? revisionId : undefined, createdAt: ts, updatedAt: ts,
      }), null);
      if (generated) await tx.put("revision", revisionId, id, Revision.parse({ id: revisionId, contentId, number: 1, editPlan: plan(0), createdAt: ts }), null);
    });
    return { contentId, revisionId, path: "/v1/contents/" + contentId };
  }

  const view = async (contentId: string) => api.getContent.res.parse(await json(request("GET", "/v1/contents/" + contentId)));
  const ticket = (path: string, body: { fileName: string; sizeBytes: number; mime: string }, token = owner) =>
    request("POST", path + "/version-upload", body, token);
  /** PUTs the bytes with a fresh ticket and confirms them. */
  async function upload(path: string, bytes: Buffer, fileName = "reel.mp4") {
    const response = await ticket(path, { fileName, sizeBytes: bytes.length, mime: "video/mp4" });
    expect(response.status).toBe(200);
    const { objectKey } = api.requestVersionUpload.res.parse(await response.json());
    objects.set(objectKey, bytes);
    return { objectKey, response: await request("POST", path + "/version-upload/complete", { objectKey }) };
  }
  async function claim(leaseSeconds?: number) {
    const body = { types: ["import_version"], ...(leaseSeconds && { leaseSeconds }) };
    return api.workerClaim.res.parse(await json(request("POST", api.workerClaim.path, body, deviceToken))).job;
  }
  /** What a worker does after checking the video: uploads its preview and poster, and the converted file if any. */
  async function finish(job: Job, options: { converted?: boolean; remuxed?: boolean; qaPassed?: boolean } = {}) {
    const source = await json(request("GET", "/v1/jobs/" + job.id + "/version-source", undefined, deviceToken, job.attempts));
    const original = objects.get(keyOf(api.workerVersionSource.res.parse(source).source.location === "remote" ? source.source.url : ""))!;
    const put = async (deliverableId: string, fileName: string, bytes: Buffer, mime: string) => {
      const response = await request("POST", "/v1/businesses/" + job.businessId + "/uploads?kind=deliverable&id=" + deliverableId + "&jobId=" + job.id,
        { fileName, sizeBytes: bytes.length, mime }, deviceToken, job.attempts);
      expect(response.status).toBe(200);
      const { objectKey } = api.requestUpload.res.parse(await response.json());
      objects.set(objectKey, bytes);
      return objectKey;
    };
    const file = (kind: "preview" | "final", id: string, bytes: Buffer, objectKey: string, passed = true) => ({
      id, kind, objectKey, location: "synced" as const, path: `jobs/${job.id}/${job.attempts}/${kind}.mp4`, mime: "video/mp4",
      width: kind === "preview" ? 720 : 720, height: 1280, sizeBytes: bytes.length, sha256: sha(bytes), createdAt: ts,
      qa: { passed, checks: [], at: ts, fileSha256: sha(bytes) },
    });
    const previewId = newId("deliverable");
    const previewBytes = Buffer.from("preview of " + job.id);
    await put(previewId, "poster.jpg", Buffer.from("poster"), "image/jpeg");
    const preview = file("preview", previewId, previewBytes, await put(previewId, "preview.mp4", previewBytes, "video/mp4"), options.qaPassed ?? true);
    const input = job.input as { source: { objectKey: string }; sha256: string };
    let final;
    if (options.converted || options.remuxed) {
      const finalId = newId("deliverable");
      const converted = Buffer.from("converted " + job.id);
      final = file("final", finalId, converted, await put(finalId, "final.mp4", converted, "video/mp4"));
    } else {
      expect(sha(original)).toBe(input.sha256);
      final = file("final", input.source.objectKey.split("/")[2]!, original, input.source.objectKey);
    }
    const result = ImportVersionJobResult.parse({
      converted: Boolean(options.converted), remuxed: Boolean(options.remuxed), sourceCodec: options.converted ? "hevc" : "h264", warnings: [], final, preview,
      posterPath: `jobs/${job.id}/${job.attempts}/poster.jpg`, storyboardPaths: [`jobs/${job.id}/${job.attempts}/storyboard/01.jpg`],
    });
    return request("POST", "/v1/jobs/" + job.id + "/complete", { result }, deviceToken, job.attempts);
  }
  const fail = (job: Job, code = "upload_rejected", retryable = false) => request("POST", "/v1/jobs/" + job.id + "/fail",
    { error: { code, message: UPLOAD_BLOCKERS.damaged.message, retryable } }, deviceToken, job.attempts);
  return {
    repo, objects, request, business, businessId, deviceToken, plan, seedContent, view, ticket, upload, claim, finish, fail, errorOf,
    jump: (ms: number) => { now += ms; },
    /** objects read from storage so far */
    reads: () => reads,
    failDeletes: () => { deletesFail = true; },
  };
}

describe("a finished video uploaded from the browser as a version", () => {
  test.each([["", 50], ["8", 8]])("rejects above the configured storage cap (%s) before signing another ticket", async (config, limit) => {
    const h = await harness(config);
    const { path, contentId } = await h.seedContent();
    const body = { fileName: "reel.mp4", sizeBytes: limit * 1_000_000, mime: "video/mp4" };
    expect((await h.ticket(path, body)).status).toBe(200);
    const refused = await h.ticket(path, { ...body, sizeBytes: body.sizeBytes + 1 });
    expect(refused.status).toBe(422);
    expect(await h.errorOf(refused)).toMatchObject({
      code: "upload_rejected", message: expect.stringContaining(limit + " MB"),
      details: { blockers: [{ code: "storage_size_limit" }] },
    });
    expect(await h.repo.run((tx) => tx.list("version_upload", [h.businessId]))).toHaveLength(1);
    expect(await h.claim()).toBeNull();
    expect((await h.view(contentId)).revisions).toHaveLength(1);
  });

  test("passes the cap to the worker and rejects oversized derivatives before signing", async () => {
    const h = await harness("8");
    const { path } = await h.seedContent();
    const { response } = await h.upload(path, clips.valid);
    expect(response.status).toBe(202);
    const job = (await h.claim())!;
    expect(job.input.maxFinalBytes).toBe(8_000_000);
    const url = "/v1/businesses/" + h.businessId + "/uploads?kind=deliverable&id=" + newId("deliverable") + "&jobId=" + job.id;
    for (const fileName of ["final.mp4", "preview.mp4"]) {
      const rejected = await h.request("POST", url, { fileName, sizeBytes: 8_000_001, mime: "video/mp4" }, h.deviceToken, job.attempts);
      expect(rejected.status).toBe(400);
      expect((await h.errorOf(rejected)).message).toContain("8 MB");
    }
  });

  test("gives a 500 MiB ticket to version uploads with a large enough bucket", async () => {
    const h = await harness("524.288");
    const { path, contentId } = await h.seedContent();
    const accepted = await h.ticket(path, { fileName: "reel.mp4", sizeBytes: MAX_VERSION_UPLOAD_BYTES, mime: "video/mp4" });
    expect(accepted.status).toBe(200);
    expect(api.requestVersionUpload.res.parse(await accepted.json()).objectKey).toMatch(new RegExp("^" + h.businessId + "/deliverable/dlv_[0-9A-Z]{26}/reel\\.mp4$"));

    const tooLarge = await h.ticket(path, { fileName: "reel.mp4", sizeBytes: 501 * 1024 ** 2, mime: "video/mp4" });
    expect(tooLarge.status).toBe(422);
    expect(await h.errorOf(tooLarge)).toMatchObject({
      code: "upload_rejected", message: "El vídeo supera 500 MB.", details: { blockers: [UPLOAD_BLOCKERS.too_large] },
    });
    // Every other upload keeps its 50 MB limit.
    const asset = await h.request("POST", "/v1/businesses/" + h.businessId + "/uploads",
      { fileName: "clip.mp4", sizeBytes: MAX_UPLOAD_BYTES + 1, mime: "video/mp4" });
    expect(asset.status).toBe(400);
    const render = await h.request("POST", "/v1/businesses/" + h.businessId + "/uploads?kind=deliverable&id=" + newId("deliverable"),
      { fileName: "final.mp4", sizeBytes: MAX_UPLOAD_BYTES + 1, mime: "video/mp4" });
    expect(render.status).toBe(400);
    expect((await h.ticket(path, { fileName: "song.wav", sizeBytes: 100, mime: "audio/wav" })).status).toBe(415);
    expect((await h.ticket(path, { fileName: "reel.mp4", sizeBytes: 100, mime: "video/mp4" }, h.deviceToken)).status).toBe(403);
    expect((await h.view(contentId)).revisions).toHaveLength(1);
  });

  test("refuses each blocker of the probe before any version or job exists", async () => {
    const h = await harness();
    const { path, contentId } = await h.seedContent();
    const before = (await h.view(contentId)).content;
    for (const [bytes, blocker] of [
      [clips.horizontal, UPLOAD_BLOCKERS.not_vertical],
      [clips.small, UPLOAD_BLOCKERS.too_small],
      [clips.silentAudio, UPLOAD_BLOCKERS.no_video],
      [clips.damaged, UPLOAD_BLOCKERS.damaged],
    ] as const) {
      const { response, objectKey } = await h.upload(path, bytes);
      expect(response.status).toBe(422);
      // A refused video is deleted at once.
      expect(h.objects.has(objectKey)).toBe(false);
      expect(await h.errorOf(response)).toMatchObject({ code: "upload_rejected", message: blocker.message, details: { blockers: [blocker] } });
    }
    // A ticket whose PUT never arrived.
    const unsent = await h.ticket(path, { fileName: "reel.mp4", sizeBytes: clips.valid.length, mime: "video/mp4" });
    const missing = await h.request("POST", path + "/version-upload/complete", {
      objectKey: api.requestVersionUpload.res.parse(await unsent.json()).objectKey,
    });
    expect(missing.status).toBe(409);
    expect((await h.errorOf(missing)).code).toBe("upload_incomplete");
    expect((await h.view(contentId))).toMatchObject({ content: before, revisions: [{ number: 1 }] });
    expect((await h.view(contentId)).revisions).toHaveLength(1);
    expect(await h.claim()).toBeNull();
  }, 30_000);

  test("processes an upload on a worker, publishes it as n+1 and uses it at once, never reworked", async () => {
    const h = await harness();
    const { path, contentId, revisionId: v1 } = await h.seedContent();
    const { objectKey, response } = await h.upload(path, clips.valid);
    expect(response.status).toBe(202);
    const accepted = api.completeVersionUpload.res.parse(await response.json());
    expect(accepted.warnings).toEqual([]);
    expect((await h.view(contentId)).content.status).toBe("rendering");
    // Asking again returns the same job.
    const again = await h.request("POST", path + "/version-upload/complete", { objectKey });
    expect(api.completeVersionUpload.res.parse(await again.json()).job.jobId).toBe(accepted.job.jobId);
    // While it processes nothing else creates a version.
    const busy = await h.ticket(path, { fileName: "other.mp4", sizeBytes: 100, mime: "video/mp4" });
    expect(busy.status).toBe(409);
    expect((await h.errorOf(busy)).code).toBe("content_rendering");
    const generateWhileUploading = await h.request("POST", api.createJob.path, {
      businessId: h.businessId, type: "render_preview", input: { revisionId: v1 }, idempotencyKey: "p" + v1,
    });
    expect(generateWhileUploading.status).toBe(409);
    expect((await h.errorOf(generateWhileUploading)).code).toBe("content_rendering");

    const job = (await h.claim())!;
    expect(job).toMatchObject({ id: accepted.job.jobId, type: "import_version", input: { source: { location: "remote", objectKey } } });
    expect(JSON.stringify(job.input)).not.toMatch(/[A-Za-z]:\\\\|\/tmp\//);
    const completed = await h.finish(job);
    expect(completed.status).toBe(200);
    expect(Job.parse(await completed.json())).toMatchObject({ status: "completed", result: { number: 2, converted: false } });

    const { content, revisions } = await h.view(contentId);
    const v2 = revisions.find(({ number }) => number === 2)!;
    expect(content).toMatchObject({ status: "ready", currentRevisionId: v2.id });
    expect(v2).toMatchObject({
      origin: "upload", upload: { fileName: "reel.mp4", sizeBytes: clips.valid.length, sha256: sha(clips.valid), converted: false, jobId: job.id },
      final: { objectKey, sha256: sha(clips.valid), revisionId: v2.id }, preview: { kind: "preview", revisionId: v2.id },
    });
    expect(v2.editPlan).toBeUndefined();
    expect(await (await h.request("GET", "/v1/deliverables/" + v2.final!.id + "/url")).json()).toMatchObject({ location: "remote" });
    // Published as uploaded: its object is the final file and stays.
    expect(h.objects.has(objectKey)).toBe(true);

    // An uploaded version cannot be reworked.
    const rework = await h.request("POST", path + "/revise", { revisionId: v2.id, editPlan: h.plan(3), mode: "replace" });
    expect(rework.status).toBe(409);
    expect(await h.errorOf(rework)).toMatchObject({
      code: "uploaded_version", message: "Esta versión es un vídeo subido y no se puede editar. Crea otra versión o sube otro vídeo.",
    });
    const preview = await h.request("POST", api.createJob.path, {
      businessId: h.businessId, type: "render_preview", input: { revisionId: v2.id }, idempotencyKey: "p" + v2.id,
    });
    expect((await h.errorOf(preview)).code).toBe("uploaded_version");

    // Used at once: its file exists, no HQ render is queued.
    const used = api.useRevision.res.parse(await (await h.request("POST", path + "/use", { revisionId: v2.id })).json());
    expect(used.job).toBeUndefined();
    expect(used.content).toMatchObject({ inUseRevisionId: v2.id });
    expect(used.content.pendingUseRevisionId).toBeUndefined();
    const jobs = Job.array().parse(await (await h.request("GET", "/v1/jobs?businessId=" + h.businessId)).json());
    expect(jobs.filter(({ type }) => type === "render_final")).toEqual([]);

    // Another version from the upload starts from the latest generated plan (v1): the same cut is no change.
    const repeated = await h.request("POST", path + "/revise", { revisionId: v2.id, editPlan: h.plan(0) });
    expect(await h.errorOf(repeated)).toMatchObject({ code: "validation_error", message: expect.stringContaining("repite el montaje") });
    const next = await h.request("POST", path + "/revise", { revisionId: v2.id, editPlan: h.plan(2) });
    expect(next.status).toBe(202);
    const { revision: v3, job: render } = api.reviseContent.res.parse(await next.json());
    expect(v3).toMatchObject({ number: 3, origin: "generated", editPlan: h.plan(2) });
    // The job records the version whose plan it started from (v1), not the uploaded one it was asked from.
    const renderJob = Job.parse(await (await h.request("GET", "/v1/jobs/" + render!.jobId)).json());
    expect(renderJob.input).toMatchObject({ revisionId: v3.id, basedOnRevisionId: v1, mode: "new" });
    expect((await h.view(contentId)).revisions.find(({ id }) => id === v1)?.editPlan).toEqual(h.plan(0));
  }, 30_000);

  test("attaches a nonblocking style QA notice to a planless upload", async () => {
    const h = await harness();
    const { path, contentId } = await h.seedContent();
    const profile = {
      name: "Cocina", cutRhythm: { targetShotSec: [0.8, 1.1] },
      hook: { seconds: 1, technique: "Abrir en acción" },
      color: { preset: "natural" }, subtitles: { style: "none", position: "top" },
    };
    const businessPath = "/v1/businesses/" + h.businessId;
    const style = api.saveBusinessStyle.res.parse(await (await h.request("POST", businessPath + "/styles", { name: profile.name, profile })).json());
    expect((await h.request("POST", businessPath + "/contents/" + contentId + "/style", { styleId: style.id })).status).toBe(200);
    expect((await h.upload(path, clips.valid)).response.status).toBe(202);
    expect((await h.finish((await h.claim())!)).status).toBe(200);

    const { revisions } = await h.view(contentId);
    const uploaded = revisions.find(({ origin }) => origin === "upload")!;
    expect(uploaded.editPlan).toBeUndefined();
    for (const deliverable of [uploaded.preview, uploaded.final]) {
      expect(deliverable?.qa).toMatchObject({ passed: true });
      expect(deliverable?.qa?.checks).toContainEqual(expect.objectContaining({
        name: "style_upload_unchecked", passed: false, severity: "warning",
      }));
    }
    const used = api.useRevision.res.parse(await (await h.request("POST", path + "/use", { revisionId: uploaded.id })).json());
    expect(used.content.inUseRevisionId).toBe(uploaded.id);
  }, 30_000);

  test("a confirmation repeated while the first one reads the object shares that read", async () => {
    const h = await harness();
    const { path } = await h.seedContent();
    const response = await h.ticket(path, { fileName: "reel.mp4", sizeBytes: clips.valid.length, mime: "video/mp4" });
    const { objectKey } = api.requestVersionUpload.res.parse(await response.json());
    h.objects.set(objectKey, clips.valid);
    const [first, second] = await Promise.all([1, 2].map(() => h.request("POST", path + "/version-upload/complete", { objectKey })));
    expect([first!.status, second!.status]).toEqual([202, 202]);
    const [a, b] = await Promise.all([first!, second!].map(async (item) => api.completeVersionUpload.res.parse(await item.json())));
    expect(a!.job.jobId).toBe(b!.job.jobId);
    expect(h.reads()).toBe(1);
  }, 30_000);

  test("a version upload converted on the worker publishes the new file", async () => {
    const h = await harness();
    const { path, contentId } = await h.seedContent();
    const { objectKey, response } = await h.upload(path, clips.valid);
    expect(response.status).toBe(202);
    const job = (await h.claim())!;
    expect((await h.finish(job, { converted: true })).status).toBe(200);
    // The original upload is no longer published: only the converted file stays.
    expect(h.objects.has(objectKey)).toBe(false);
    const v2 = (await h.view(contentId)).revisions.find(({ number }) => number === 2)!;
    expect(v2.upload).toMatchObject({ converted: true, sourceCodec: "hevc", sha256: sha(clips.valid) });
    expect(v2.final?.objectKey).toBe(h.businessId + "/deliverable/" + v2.final!.id + "/" + job.id + "-1-final.mp4");
  }, 30_000);

  test("a version upload repackaged on the worker publishes the new file and says so", async () => {
    const h = await harness();
    const { path, contentId } = await h.seedContent();
    expect((await h.upload(path, clips.valid)).response.status).toBe(202);
    const job = (await h.claim())!;
    expect(Job.parse(await (await h.finish(job, { remuxed: true })).json())).toMatchObject({ status: "completed", result: { remuxed: true } });
    const v2 = (await h.view(contentId)).revisions.find(({ number }) => number === 2)!;
    expect(v2.upload).toMatchObject({ converted: false, remuxed: true, sha256: sha(clips.valid) });
    expect(v2.final?.objectKey).toBe(h.businessId + "/deliverable/" + v2.final!.id + "/" + job.id + "-1-final.mp4");
  }, 30_000);

  test("a failed decode or QA releases the content without leaving a usable version", async () => {
    const h = await harness();
    const { path, contentId, revisionId: v1 } = await h.seedContent();
    const first = await h.upload(path, clips.valid);
    expect(first.response.status).toBe(202);
    const decode = (await h.claim())!;
    expect((await h.fail(decode)).status).toBe(200);
    expect(h.objects.has(first.objectKey)).toBe(false);
    expect((await h.view(contentId))).toMatchObject({ content: { status: "draft", currentRevisionId: v1 }, revisions: [{ id: v1 }] });

    // A retryable failure keeps the content until the queue gives up.
    const second = await h.upload(path, clips.valid);
    expect(second.response.status).toBe(202);
    const flaky = (await h.claim())!;
    expect((await h.fail(flaky, "handler_failed", true)).status).toBe(200);
    expect((await h.view(contentId)).content.status).toBe("rendering");
    // It will run again: its video stays until then.
    expect(h.objects.has(second.objectKey)).toBe(true);
    const retried = (await h.claim())!;
    expect(retried.id).toBe(flaky.id);
    const qa = await h.finish(retried, { qaPassed: false });
    expect(Job.parse(await qa.json())).toMatchObject({ status: "failed", error: { code: "qa_failed" } });
    expect(h.objects.has(second.objectKey)).toBe(false);
    expect((await h.view(contentId))).toMatchObject({ content: { status: "draft", currentRevisionId: v1 } });
    expect((await h.view(contentId)).revisions).toHaveLength(1);
  }, 30_000);

  test("an upload whose worker vanished releases the content when the queue gives up", async () => {
    const h = await harness();
    const { path, contentId } = await h.seedContent();
    const { objectKey, response } = await h.upload(path, clips.valid);
    expect(response.status).toBe(202);
    for (let attempt = 1; attempt <= 3; attempt++) {
      expect((await h.claim(30))?.attempts).toBe(attempt);
      expect((await h.view(contentId)).content.status).toBe("rendering");
      h.jump(31_000);
    }
    expect(await h.claim(30)).toBeNull();
    expect((await h.view(contentId))).toMatchObject({ content: { status: "draft" } });
    expect(h.objects.has(objectKey)).toBe(false);
    expect((await h.view(contentId)).revisions).toHaveLength(1);
  }, 30_000);

  test("another version from a content that only has uploads is refused", async () => {
    const h = await harness();
    const { path, contentId } = await h.seedContent({ generated: false });
    expect((await h.upload(path, clips.valid)).response.status).toBe(202);
    expect((await h.finish((await h.claim())!)).status).toBe(200);
    const v1 = (await h.view(contentId)).revisions[0]!;
    expect(v1).toMatchObject({ number: 1, origin: "upload" });
    const refused = await h.request("POST", path + "/revise", { revisionId: v1.id, editPlan: h.plan(2) });
    expect(refused.status).toBe(409);
    expect((await h.errorOf(refused)).code).toBe("no_generated_version");
  }, 30_000);

  test("a storage that cannot delete a refused video is logged and the refusal still answers", async () => {
    const h = await harness();
    const { path } = await h.seedContent();
    h.failDeletes();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const { objectKey, response } = await h.upload(path, clips.horizontal);
      expect(response.status).toBe(422);
      expect((await h.errorOf(response)).code).toBe("upload_rejected");
      expect(h.objects.has(objectKey)).toBe(true);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(objectKey), "Error");
    } finally {
      warn.mockRestore();
    }
  }, 30_000);

  test("a ticket is good only for its own content, its own file and until it expires", async () => {
    const h = await harness();
    const first = await h.seedContent();
    const second = await h.seedContent();
    const response = await h.ticket(first.path, { fileName: "reel.mp4", sizeBytes: clips.valid.length, mime: "video/mp4" });
    const { objectKey } = api.requestVersionUpload.res.parse(await response.json());
    h.objects.set(objectKey, clips.valid);
    const complete = (path: string, key: string) => h.request("POST", path + "/version-upload/complete", { objectKey: key });
    // Another content of the same business cannot take it.
    expect((await complete(second.path, objectKey)).status).toBe(404);
    // A deliverable key with an object behind it but never issued as a ticket is not an upload.
    const forged = h.businessId + "/deliverable/" + newId("deliverable") + "/reel.mp4";
    h.objects.set(forged, clips.valid);
    expect((await complete(first.path, forged)).status).toBe(404);
    // Same id, another file name.
    const renamed = objectKey.replace(/reel\.mp4$/, "other.mp4");
    h.objects.set(renamed, clips.valid);
    expect((await complete(first.path, renamed)).status).toBe(404);
    expect((await h.view(second.contentId)).content.status).toBe("draft");
    expect(await h.claim()).toBeNull();

    // The expiry bounds the PUT: past it only a whole object is confirmed, and anything else is refused and deleted.
    const reserve = async (path: string) => api.requestVersionUpload.res.parse(await (await h.ticket(path, {
      fileName: "reel.mp4", sizeBytes: clips.valid.length, mime: "video/mp4",
    })).json()).objectKey;
    const third = await h.seedContent();
    const unsent = await reserve(second.path);
    const partial = await reserve(third.path);
    h.objects.set(partial, clips.valid.subarray(0, 100));
    h.jump(7_200_001);
    for (const [path, key] of [[second.path, unsent], [third.path, partial]] as const) {
      const expired = await complete(path, key);
      expect(expired.status, key).toBe(410);
      expect(await h.errorOf(expired)).toMatchObject({
        code: "upload_expired", message: "La reserva de subida caducó antes de terminar. Vuelve a subir el vídeo.",
      });
      expect(h.objects.has(key)).toBe(false);
    }
    const finished = await complete(first.path, objectKey);
    expect(finished.status).toBe(202);
    expect((await h.view(first.contentId)).content.status).toBe("rendering");
    expect(h.objects.has(objectKey)).toBe(true);
  }, 30_000);

  test("a probe that runs out of time keeps the upload for another try instead of calling it damaged", async () => {
    const h = await harness();
    const { path, contentId } = await h.seedContent();
    vi.stubEnv("MOS_PROBE_TIMEOUT_MS", "1");
    let objectKey: string;
    try {
      const sent = await h.upload(path, clips.valid);
      objectKey = sent.objectKey;
      expect(sent.response.status).toBe(503);
      expect(await h.errorOf(sent.response)).toMatchObject({
        code: "probe_timeout", message: "No se pudo analizar el vídeo a tiempo. Inténtalo de nuevo.",
      });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(h.objects.has(objectKey)).toBe(true);
    expect((await h.view(contentId)).content.status).toBe("draft");
    const again = await h.request("POST", path + "/version-upload/complete", { objectKey });
    expect(again.status).toBe(202);
  }, 30_000);

  test("cleaning up after an ended import never fails the answer that ended it", async () => {
    const businessId = newId("business");
    const key = businessId + "/deliverable/" + newId("deliverable") + "/reel.mp4";
    const job = Job.parse({
      id: newId("job"), businessId, type: "import_version", status: "failed", attempts: 1, idempotencyKey: "import", createdAt: ts, updatedAt: ts,
      input: { contentId: newId("content"), source: { location: "remote", objectKey: key }, fileName: "reel.mp4", sizeBytes: 10, sha256: "a".repeat(64) },
      error: { code: "upload_rejected", message: UPLOAD_BLOCKERS.damaged.message, retryable: false },
    });
    const remove = vi.fn(async () => undefined);
    const storage = { remove } as unknown as Parameters<typeof discardEndedUpload>[0];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await expect(discardEndedUpload(storage, job, async () => { throw new Error("database down"); })).resolves.toBeUndefined();
      expect(remove).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(key), "Error");
    } finally {
      warn.mockRestore();
    }
    await discardEndedUpload(storage, job, async () => false);
    expect(remove).toHaveBeenCalledOnce();
  });

  test("another business sees neither the content nor the upload", async () => {
    const h = await harness();
    const { path } = await h.seedContent();
    await h.business(stranger, "altro");
    expect((await h.ticket(path, { fileName: "reel.mp4", sizeBytes: 100, mime: "video/mp4" }, stranger)).status).toBe(404);
    const response = await h.ticket(path, { fileName: "reel.mp4", sizeBytes: clips.valid.length, mime: "video/mp4" });
    const { objectKey } = api.requestVersionUpload.res.parse(await response.json());
    h.objects.set(objectKey, clips.valid);
    expect((await h.request("POST", path + "/version-upload/complete", { objectKey }, stranger)).status).toBe(404);
    // A key of another business is not an upload of this content.
    const other = await h.business(owner, "altro-owner");
    const foreign = await h.seedContent({ id: other });
    expect((await h.request("POST", foreign.path + "/version-upload/complete", { objectKey })).status).toBe(404);
    expect((await h.request("POST", path + "/version-upload/complete", { objectKey: objectKey.replace(h.businessId, other) })).status).toBe(404);
  }, 30_000);

  test("sync accepts an uploaded version made on a device and keeps it immutable", async () => {
    const h = await harness();
    const { contentId } = await h.seedContent();
    const id = newId("revision");
    const file = (kind: "preview" | "final", bytes: string) => ({
      id: newId("deliverable"), revisionId: id, kind, path: `campaigns/x/contents/${contentId}/revisions/2/${kind}.mp4`, width: 720, height: 1280,
      sizeBytes: bytes.length, sha256: sha(Buffer.from(bytes)), createdAt: ts, qa: { passed: true, checks: [], at: ts, fileSha256: sha(Buffer.from(bytes)) },
    });
    const uploaded = Revision.parse({
      id, contentId, number: 2, createdAt: ts, origin: "upload",
      upload: { fileName: "reel.mp4", sizeBytes: 60 * 1024 ** 2, sha256: "e".repeat(64), converted: false, warnings: [] },
      final: file("final", "final"), preview: file("preview", "preview"),
    });
    const push = async (data: object, expectedVersion: number | null) => h.request("POST", api.syncPush.path, {
      businessId: h.businessId, changes: [{ entity: "revision", id, expectedVersion, data }],
    });
    const applied = api.syncPush.res.parse(await (await push(uploaded, null)).json());
    expect(applied).toMatchObject({ applied: [{ entity: "revision", id }], conflicts: [] });
    expect((await h.view(contentId)).revisions.find((item) => item.id === id)).toMatchObject({ origin: "upload", upload: { converted: false } });
    const version = applied.applied[0]!.version;
    expect((await push({ ...uploaded, editPlan: h.plan(1) }, version)).status).toBe(400);
    expect((await push({ ...uploaded, upload: undefined }, version)).status).toBe(400);
    const changed = await push({ ...uploaded, upload: { ...uploaded.upload, converted: true } }, version);
    expect((await h.errorOf(changed)).code).toBe("immutable_revision");
  });
});
