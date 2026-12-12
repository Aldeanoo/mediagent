import {
  API_ROUTES, ApiError, BusinessBundle, Campaign, ContentItem, Deliverable, EditPlan, Job, JobHandle, LinkCompleteResponse, LinkStartResponse,
  MediaAsset, Revision, newId,
} from "@mos/schemas";
import { expect, test } from "vitest";
import { createApp } from "../src/app.ts";
import { MemoryRepo } from "../src/memory-repo.ts";

const api = API_ROUTES;
const owner = "owner";
const stranger = "stranger";
const startAt = Date.parse("2026-07-14T11:00:00Z");
const ts = new Date(startAt).toISOString();

async function harness() {
  let now = startAt;
  const repo = new MemoryRepo(() => now);
  const app = createApp({ repo, verifyUser: async (token) => [owner, stranger].includes(token) ? token : null });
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

  async function business(token = owner, slug = "fuoco") {
    const created = await request("POST", api.createBusiness.path, { business: { name: "Fuoco", slug } }, token);
    return BusinessBundle.parse(await created.json()).business.id;
  }
  const businessId = await business();
  const { code } = LinkStartResponse.parse(await json(request("POST", api.linkStart.path, { businessId })));
  const { deviceToken } = LinkCompleteResponse.parse(await json(request("POST", api.linkComplete.path, { code, deviceName: "Local" }, "")));

  const assetId = newId("asset");
  const plan = (start: number) => EditPlan.parse({ title: "Forno", clips: [{ assetId, start, end: 9 }] });
  async function seedContent(id = businessId, extra: Record<string, unknown> = {}) {
    const campaignId = newId("campaign"), contentId = newId("content"), revisionId = newId("revision");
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
        id: contentId, businessId: id, campaignId, kind: "reel", title: "Margherita", status: "draft", currentRevisionId: revisionId,
        createdAt: ts, updatedAt: ts, ...extra,
      }), null);
      await tx.put("revision", revisionId, id, Revision.parse({ id: revisionId, contentId, number: 1, editPlan: plan(0), createdAt: ts }), null);
    });
    return { contentId, revisionId, path: "/v1/contents/" + contentId };
  }

  const view = async (contentId: string) => api.getContent.res.parse(await json(request("GET", "/v1/contents/" + contentId)));
  const revision = async (contentId: string, revisionId: string) => (await view(contentId)).revisions.find(({ id }) => id === revisionId)!;
  async function claim(type: "render_preview" | "render_final", leaseSeconds?: number) {
    const body = { types: [type], ...(leaseSeconds && { leaseSeconds }) };
    return api.workerClaim.res.parse(await json(request("POST", api.workerClaim.path, body, deviceToken))).job;
  }
  function deliverable(job: Job, passed = true): Deliverable {
    const kind = job.type === "render_preview" ? "preview" : "final";
    return Deliverable.parse({
      id: newId("deliverable"), revisionId: job.input.revisionId, kind, path: `jobs/${job.id}/${kind}.mp4`, width: 720, height: 1280,
      sizeBytes: 120, sha256: "c".repeat(64), createdAt: ts, qa: { passed, checks: [], at: ts },
    });
  }
  const complete = (job: Job, body: object = { result: { deliverable: deliverable(job) } }) =>
    request("POST", "/v1/jobs/" + job.id + "/complete", body, deviceToken, job.attempts);
  const fail = (job: Job, retryable = false) => request("POST", "/v1/jobs/" + job.id + "/fail",
    { error: { code: "renderer_failed", message: "Fallo de render", retryable } }, deviceToken, job.attempts);
  /** Claims the next job of that type and finishes it with a render that passed (or failed) QA. */
  async function render(type: "render_preview" | "render_final", passed = true) {
    const job = (await claim(type))!;
    const response = await complete(job, { result: { deliverable: deliverable(job, passed) } });
    expect(response.status).toBe(200);
    return Job.parse(await response.json());
  }
  async function previewReady(contentId: string, revisionId: string) {
    expect((await request("POST", api.createJob.path, { businessId, type: "render_preview", input: { revisionId }, idempotencyKey: "p" + revisionId })).status).toBe(202);
    expect((await view(contentId)).content.status).toBe("rendering");
    expect((await render("render_preview")).status).toBe("completed");
    expect((await view(contentId)).content.status).toBe("ready");
  }
  const use = (path: string, revisionId: string, token = owner) => request("POST", path + "/use", { revisionId }, token);
  const used = async (path: string, revisionId: string) => api.useRevision.res.parse(await json(use(path, revisionId)));
  const revise = (path: string, body: object) => request("POST", path + "/revise", body);
  const errorCode = async (response: Response) => ApiError.parse(await response.json()).error.code;
  return {
    repo, request, business, businessId, plan, seedContent, view, revision, claim, complete, fail, render, previewReady,
    use, used, revise, errorCode, deliverable, jump: (ms: number) => { now += ms; },
  };
}

test("creates another version and records feedback while a version is in use, and blocks both while rendering", async () => {
  const h = await harness();
  const { contentId, revisionId: v1, path } = await h.seedContent();
  await h.previewReady(contentId, v1);
  const chosen = await h.used(path, v1);
  expect(chosen.content).toMatchObject({ pendingUseRevisionId: v1 });
  expect(chosen.content.inUseRevisionId).toBeUndefined();
  await h.render("render_final");
  expect((await h.view(contentId)).content).toMatchObject({ inUseRevisionId: v1, status: "ready" });
  expect((await h.view(contentId)).content.pendingUseRevisionId).toBeUndefined();

  // Feedback on the version in use (it used to answer 409 not_in_review) never changes the content.
  const before = (await h.view(contentId)).content;
  expect((await h.request("POST", path + "/feedback", { revisionId: v1, feedback: "Más corto.", learnRule: false })).status).toBe(200);
  expect((await h.request("POST", path + "/feedback", { revisionId: v1, feedback: "Más corto.", learnRule: false })).status).toBe(200);
  expect((await h.request("POST", path + "/feedback", { revisionId: v1, feedback: "Sin música.", learnRule: false })).status).toBe(200);
  expect(await h.revision(contentId, v1)).toMatchObject({ feedback: "Sin música.", previousFeedback: ["Más corto."] });
  expect((await h.view(contentId)).content).toEqual(before);

  const created = await h.revise(path, { revisionId: v1, editPlan: h.plan(2) });
  expect(created.status).toBe(202);
  const { revision: v2 } = api.reviseContent.res.parse(await created.json());
  expect((await h.view(contentId)).content).toMatchObject({ currentRevisionId: v2.id, inUseRevisionId: v1, status: "rendering" });

  for (const blocked of [
    h.request("POST", path + "/feedback", { revisionId: v2.id, feedback: "Otro cambio." }),
    h.revise(path, { revisionId: v2.id, editPlan: h.plan(3) }),
    h.revise(path, { revisionId: v2.id, editPlan: h.plan(3), mode: "replace" }),
    h.use(path, v2.id),
  ]) {
    const response = await blocked;
    expect(response.status).toBe(409);
    expect(await h.errorCode(response)).toBe("content_rendering");
  }
  // Another version can be chosen while the current one renders.
  expect((await h.used(path, v1)).job).toBeUndefined();
  await h.render("render_preview");
  expect((await h.view(contentId)).content).toMatchObject({ status: "ready", inUseRevisionId: v1, currentRevisionId: v2.id });
});

test("reworks the current version only when its render succeeds and passes QA", async () => {
  const h = await harness();
  const { contentId, revisionId, path } = await h.seedContent();
  await h.previewReady(contentId, revisionId);
  const original = await h.revision(contentId, revisionId);
  const final = Deliverable.parse({ ...original.preview!, id: newId("deliverable"), kind: "final", path: "old-final.mp4" });
  await h.repo.run(async (tx) => {
    const row = (await tx.get("revision", revisionId))!;
    await tx.put("revision", revisionId, row.businessId, { ...row.data, final }, row.version);
  });

  const submit = () => h.revise(path, { revisionId, editPlan: h.plan(2), mode: "replace" });
  const first = api.reviseContent.res.parse(await (await submit()).json());
  expect(first.revision).toMatchObject({ id: revisionId, number: 1 });
  // A double submit gets the running job back.
  expect(api.reviseContent.res.parse(await (await submit()).json()).job).toEqual(first.job);
  expect((await h.view(contentId)).content.status).toBe("rendering");
  expect(await h.revision(contentId, revisionId)).toMatchObject({ editPlan: original.editPlan, preview: { id: original.preview!.id } });

  const job = await h.render("render_preview");
  expect(job.id).toBe(first.job.jobId);
  const reworked = await h.revision(contentId, revisionId);
  expect(reworked.editPlan).toEqual(h.plan(2));
  expect(reworked.preview?.id).not.toBe(original.preview!.id);
  expect(reworked.final).toBeUndefined();
  expect((await h.view(contentId)).content).toMatchObject({ status: "ready", currentRevisionId: revisionId });

  // A later rework is a new job. A failed render keeps the version as it was.
  const failing = api.reviseContent.res.parse(await (await h.revise(path, { revisionId, editPlan: h.plan(3), mode: "replace" })).json());
  expect(failing.job.jobId).not.toBe(first.job.jobId);
  expect((await h.fail((await h.claim("render_preview"))!)).status).toBe(200);
  expect(await h.revision(contentId, revisionId)).toEqual(reworked);
  expect((await h.view(contentId)).content.status).toBe("ready");

  // A render that fails QA fails its job and changes nothing either.
  await h.revise(path, { revisionId, editPlan: h.plan(4), mode: "replace" });
  const rejected = await h.render("render_preview", false);
  expect(rejected).toMatchObject({ status: "failed", error: { code: "qa_failed", retryable: false } });
  expect(await h.revision(contentId, revisionId)).toEqual(reworked);
  expect((await h.view(contentId)).content.status).toBe("ready");
});

test("does not rework a version in use or waiting for its HQ file", async () => {
  const h = await harness();
  const pending = await h.seedContent();
  await h.previewReady(pending.contentId, pending.revisionId);
  await h.used(pending.path, pending.revisionId);
  const inUse = await h.seedContent(h.businessId, { inUseRevisionId: undefined });
  await h.previewReady(inUse.contentId, inUse.revisionId);
  await h.repo.run(async (tx) => {
    const row = (await tx.get("content", inUse.contentId))!;
    await tx.put("content", row.id, row.businessId, { ...row.data, inUseRevisionId: inUse.revisionId }, row.version);
  });
  for (const { path, revisionId, contentId } of [pending, inUse]) {
    const response = await h.revise(path, { revisionId, editPlan: h.plan(2), mode: "replace" });
    expect(response.status).toBe(409);
    expect(await h.errorCode(response)).toBe("version_in_use");
    expect((await h.view(contentId)).content.status).toBe("ready");
    // Creating another version is still allowed.
    expect((await h.revise(path, { revisionId, editPlan: h.plan(2) })).status).toBe(202);
  }
});

test("uses any version with a verified preview and follows the latest choice while HQ renders", async () => {
  const h = await harness();
  const { contentId, revisionId: v1, path } = await h.seedContent();
  await h.previewReady(contentId, v1);
  const { revision: v2 } = api.reviseContent.res.parse(await (await h.revise(path, { revisionId: v1, editPlan: h.plan(2) })).json());
  await h.render("render_preview");

  const withoutPreview = await h.seedContent();
  const refused = await h.use(withoutPreview.path, withoutPreview.revisionId);
  expect(refused.status).toBe(409);
  expect(await h.errorCode(refused)).toBe("preview_required");

  // v1 is not the current version. Choosing it twice waits on the same HQ job.
  const first = await h.used(path, v1);
  expect(await h.used(path, v1)).toEqual(first);
  expect(first.content).toMatchObject({ pendingUseRevisionId: v1, currentRevisionId: v2.id });
  // The person changes their mind while v1 renders: v1's file is stored, v2 stays pending.
  const second = await h.used(path, v2.id);
  expect(second.content.pendingUseRevisionId).toBe(v2.id);
  const firstJob = (await h.claim("render_final"))!;
  expect(firstJob.id).toBe(first.job!.jobId);
  expect((await h.complete(firstJob)).status).toBe(200);
  let state = await h.view(contentId);
  expect(state.content).toMatchObject({ pendingUseRevisionId: v2.id });
  expect(state.content.inUseRevisionId).toBeUndefined();
  expect(state.revisions.find(({ id }) => id === v1)?.final).toBeDefined();

  // v2's HQ render fails for good: nothing is in use, v2 stays pending so the person can retry.
  const secondJob = (await h.claim("render_final"))!;
  expect(secondJob.id).toBe(second.job!.jobId);
  await h.fail(secondJob);
  state = await h.view(contentId);
  expect(state.content.pendingUseRevisionId).toBe(v2.id);
  expect(state.content.inUseRevisionId).toBeUndefined();
  const retry = await h.used(path, v2.id);
  expect(retry.job?.jobId).not.toBe(secondJob.id);
  expect(await h.used(path, v2.id)).toEqual(retry);
  await h.render("render_final");
  expect((await h.view(contentId)).content).toMatchObject({ inUseRevisionId: v2.id, status: "ready" });

  // Going back to v1, whose HQ file exists, is immediate and clears nothing else.
  const back = await h.used(path, v1);
  expect(back.job).toBeUndefined();
  expect(back.content.inUseRevisionId).toBe(v1);
  expect(back.content.pendingUseRevisionId).toBeUndefined();
});

test("puts a version in use when its HQ render lands even if another version became current", async () => {
  const h = await harness();
  const { contentId, revisionId: v1, path } = await h.seedContent();
  await h.previewReady(contentId, v1);
  await h.used(path, v1);
  const { revision: v2 } = api.reviseContent.res.parse(await (await h.revise(path, { revisionId: v1, editPlan: h.plan(2) })).json());
  await h.render("render_final");
  expect((await h.view(contentId)).content).toMatchObject({ inUseRevisionId: v1, currentRevisionId: v2.id, status: "rendering" });
  expect((await h.view(contentId)).content.pendingUseRevisionId).toBeUndefined();
});

test("releases rendering when a preview job ends without a preview, and a retry renders again", async () => {
  const h = await harness();
  const { contentId, revisionId } = await h.seedContent();
  const queue = () => h.request("POST", api.createJob.path, { businessId: h.businessId, type: "render_preview", input: { revisionId }, idempotencyKey: "x" });
  const handle = JobHandle.parse(await (await queue()).json());
  // A retryable failure waits for the automatic retry: the content keeps rendering.
  await h.fail((await h.claim("render_preview"))!, true);
  expect((await h.view(contentId)).content.status).toBe("rendering");
  // A final failure releases it.
  await h.fail((await h.claim("render_preview"))!);
  expect((await h.view(contentId)).content.status).toBe("draft");
  // A retry queues the same job again.
  expect(JobHandle.parse(await (await queue()).json())).toEqual({ jobId: handle.jobId, status: "queued" });
  expect((await h.view(contentId)).content.status).toBe("rendering");

  // The last lease expires: the queue fails the job when it is claimed next, and that releases the content.
  for (let attempt = 0; attempt < 3; attempt++) {
    expect(await h.claim("render_preview", 30)).not.toBeNull();
    h.jump(31_000);
  }
  expect(await h.claim("render_preview", 30)).toBeNull();
  expect(Job.parse(await (await h.request("GET", "/v1/jobs/" + handle.jobId)).json()).error?.code).toBe("lease_expired");
  expect((await h.view(contentId)).content.status).toBe("draft");
});

test("reads rows stored before versions in use and accepts workers that still report review", async () => {
  const h = await harness();
  const { contentId, revisionId, path } = await h.seedContent();
  await h.previewReady(contentId, revisionId);
  const legacyRevision = newId("revision");
  await h.repo.run(async (tx) => {
    const row = (await tx.get("content", contentId))!;
    const { inUseRevisionId: _, ...data } = row.data;
    // Raw rows, as an older API wrote them.
    await tx.put("revision", legacyRevision, row.businessId, {
      id: legacyRevision, contentId, number: 1, createdAt: ts, storyboardPaths: [], learnedRuleIds: [],
      preview: { ...(await tx.get("revision", revisionId))!.data.preview!, revisionId: legacyRevision },
    } as never, null);
    await tx.put("content", contentId, row.businessId, { ...data, status: "final_ready", approvedRevisionId: legacyRevision } as never, row.version);
  });
  const legacy = await h.view(contentId);
  expect(legacy.content).toMatchObject({ status: "ready", inUseRevisionId: legacyRevision });
  expect(legacy.revisions.find(({ id }) => id === legacyRevision)?.previousFeedback).toEqual([]);
  // Without a plan and without an HQ file it cannot be rendered in high quality.
  const refused = await h.use(path, legacyRevision);
  expect(refused.status).toBe(409);
  expect(await h.errorCode(refused)).toBe("render_inputs_missing");

  const { revision: next } = api.reviseContent.res.parse(await (await h.revise(path, { revisionId, editPlan: h.plan(2) })).json());
  expect(next.number).toBe(2);
  const job = (await h.claim("render_preview"))!;
  const body = { status: "review", result: { deliverable: h.deliverable(job) } };
  const saved = Job.parse(await (await h.complete(job, body)).json());
  expect(saved.status).toBe("completed");
  expect(Job.parse(await (await h.complete(job, body)).json())).toEqual(saved);
  expect((await h.view(contentId)).content).toMatchObject({ status: "ready", inUseRevisionId: legacyRevision });
});

test("keeps the use route inside the business of the caller", async () => {
  const h = await harness();
  const { contentId, revisionId, path } = await h.seedContent();
  await h.previewReady(contentId, revisionId);
  expect((await h.use(path, revisionId, stranger)).status).toBe(404);
  const otherBusiness = await h.business(stranger, "other");
  const foreign = await h.seedContent(otherBusiness);
  // A version of another content, or of another business, is not found.
  expect((await h.use(path, foreign.revisionId)).status).toBe(404);
  expect((await h.use(foreign.path, revisionId, stranger)).status).toBe(404);
  expect((await h.view(contentId)).content.pendingUseRevisionId).toBeUndefined();
});

test("accepts a re-sent revision whose only change is the empty feedback history", async () => {
  const h = await harness();
  const { contentId, revisionId } = await h.seedContent();
  const stored = await h.repo.run(async (tx) => {
    const row = (await tx.get("revision", revisionId))!;
    const { previousFeedback: _, ...legacy } = row.data;
    return tx.put("revision", revisionId, row.businessId, legacy as never, row.version);
  });
  const data = { ...(await h.revision(contentId, revisionId)), previousFeedback: [] };
  const push = (expectedVersion: number) => h.request("POST", api.syncPush.path, {
    businessId: h.businessId, changes: [{ entity: "revision", id: revisionId, expectedVersion, data }],
  });
  const applied = api.syncPush.res.parse(await (await push(stored!.version)).json());
  expect(applied).toEqual({ applied: [{ entity: "revision", id: revisionId, version: stored!.version + 1 }], conflicts: [] });
  // A client that lost the response sends it again with its old base.
  const again = api.syncPush.res.parse(await (await push(stored!.version)).json());
  expect(again).toEqual({ applied: [{ entity: "revision", id: revisionId, version: stored!.version + 1 }], conflicts: [] });
});

test("sync refuses alone a content pointing at a foreign or unchecked version and a confirmed date without a version in use", async () => {
  const h = await harness();
  const ready = await h.seedContent();
  await h.previewReady(ready.contentId, ready.revisionId);
  const draft = await h.seedContent();
  const row = (contentId: string) => h.repo.run(async (tx) => (await tx.get("content", contentId))!);
  const push = async (changes: object[]) => {
    const response = await h.request("POST", api.syncPush.path, { businessId: h.businessId, changes });
    expect(response.status).toBe(200);
    return api.syncPush.res.parse(await response.json());
  };
  const contentChange = async (contentId: string, patch: Partial<ContentItem>) => {
    const { data, version } = await row(contentId);
    return { entity: "content", id: contentId, expectedVersion: version, data: { ...data, ...patch } };
  };
  const refusal = (entity: string, id: string, code: string) => [expect.objectContaining({ entity, id, reason: expect.objectContaining({ code }) })];

  // The version of another content, and a version without a checked file, cannot be in use or pending.
  // Each is refused with its reason, and the other changes of the push are applied.
  const titled = await contentChange(ready.contentId, { title: "Margherita al forno" });
  const foreign = await push([await contentChange(draft.contentId, { inUseRevisionId: ready.revisionId }), titled]);
  expect(foreign.conflicts).toEqual(refusal("content", draft.contentId, "validation_error"));
  expect(foreign.applied).toMatchObject([{ entity: "content", id: ready.contentId }]);
  expect((await row(ready.contentId)).data.title).toBe("Margherita al forno");
  expect((await push([await contentChange(draft.contentId, { pendingUseRevisionId: draft.revisionId })])).conflicts)
    .toEqual(refusal("content", draft.contentId, "preview_required"));
  expect((await row(draft.contentId)).data.inUseRevisionId).toBeUndefined();
  expect((await row(draft.contentId)).data.pendingUseRevisionId).toBeUndefined();

  const calendar = (contentId: string) => push([{
    entity: "calendar", id: h.businessId, expectedVersion: 1,
    data: { businessId: h.businessId, entries: [{ date: "2026-12-10T12:00:00+01:00", contentId, platform: "instagram", format: "9:16", status: "confirmed" }] },
  }]);
  const early = await calendar(ready.contentId);
  expect(early.conflicts).toEqual(refusal("calendar", h.businessId, "validation_error"));
  expect(early.conflicts[0]!.reason!.message).toMatch(/versión en uso/);
  expect((await h.repo.run((tx) => tx.get("calendar", h.businessId)))?.version).toBe(1);

  // Its own version with a checked preview can wait for its HQ file, and once in use its date can be confirmed.
  const applied = await push([await contentChange(ready.contentId, { inUseRevisionId: ready.revisionId })]);
  expect(applied.conflicts).toEqual([]);
  expect((await calendar(ready.contentId)).applied).toMatchObject([{ entity: "calendar", version: 2 }]);
});

test("sync reports the conflict of a version and refuses alone the content and the date that depend on it", async () => {
  const h = await harness();
  const { contentId, revisionId } = await h.seedContent();
  const other = await h.seedContent();
  const row = <E extends "content" | "revision">(entity: E, id: string) => h.repo.run(async (tx) => (await tx.get(entity, id))!);
  const local = await row("revision", revisionId);
  // Someone else changed the version on the server since this device read it.
  await h.repo.run(async (tx) => tx.put("revision", revisionId, h.businessId, { ...local.data, feedback: "Otro dispositivo" }, local.version));
  const preview = Deliverable.parse({
    id: newId("deliverable"), revisionId, kind: "preview", path: "renders/preview.mp4", width: 720, height: 1280,
    sizeBytes: 120, sha256: "c".repeat(64), createdAt: ts, qa: { passed: true, checks: [], at: ts },
  });
  const content = await row("content", contentId);
  const titled = await row("content", other.contentId);
  const response = await h.request("POST", api.syncPush.path, { businessId: h.businessId, changes: [
    // The device rendered and chose its version, and confirmed its date, all on the stale base of that version.
    { entity: "revision", id: revisionId, expectedVersion: local.version, data: { ...local.data, preview } },
    { entity: "content", id: contentId, expectedVersion: content.version, data: { ...content.data, status: "ready", inUseRevisionId: revisionId } },
    { entity: "content", id: other.contentId, expectedVersion: titled.version, data: { ...titled.data, title: "Diavola" } },
    { entity: "calendar", id: h.businessId, expectedVersion: 1, data: { businessId: h.businessId, entries: [
      { date: "2026-12-10T12:00:00+01:00", contentId, platform: "instagram", format: "9:16", status: "confirmed" },
    ] } },
  ] });
  expect(response.status).toBe(200);
  const result = api.syncPush.res.parse(await response.json());
  expect(result.applied).toMatchObject([{ entity: "content", id: other.contentId }]);
  expect(result.conflicts).toEqual(expect.arrayContaining([
    expect.objectContaining({ entity: "revision", id: revisionId, current: expect.objectContaining({ feedback: "Otro dispositivo" }) }),
    expect.objectContaining({ entity: "content", id: contentId, reason: expect.objectContaining({ code: "preview_required" }) }),
    expect.objectContaining({ entity: "calendar", id: h.businessId, reason: expect.objectContaining({ code: "validation_error" }) }),
  ]));
  expect(result.conflicts).toHaveLength(3);
  expect(result.conflicts.find(({ entity }) => entity === "revision")!.reason).toBeUndefined();
  // No invalid pointer and no date without a version in use were stored.
  expect((await row("content", contentId)).data.inUseRevisionId).toBeUndefined();
  expect((await h.repo.run((tx) => tx.get("calendar", h.businessId)))?.data.entries).toEqual([]);
  expect((await row("content", other.contentId)).data.title).toBe("Diavola");
});

test("sync judges a reworked version by the content the server had before the push", async () => {
  const h = await harness();
  const row = <E extends "content" | "revision">(entity: E, id: string) => h.repo.run(async (tx) => (await tx.get(entity, id))!);
  const push = async (changes: object[]) => {
    const response = await h.request("POST", api.syncPush.path, { businessId: h.businessId, changes });
    expect(response.status).toBe(200);
    return api.syncPush.res.parse(await response.json());
  };
  const change = async <E extends "content" | "revision">(entity: E, id: string, patch: object) => {
    const { data, version } = await row(entity, id);
    return { entity, id, expectedVersion: version, data: { ...data, ...patch } };
  };
  // The device reworked the version (new plan, new checked preview, no HQ file) and chose it afterwards.
  const rework = async (revisionId: string) => {
    const { preview } = (await row("revision", revisionId)).data;
    return change("revision", revisionId, { editPlan: h.plan(2), preview: { ...preview!, id: newId("deliverable") } });
  };
  const setInUse = (contentId: string, revisionId: string) => h.repo.run(async (tx) => {
    const content = (await tx.get("content", contentId))!;
    await tx.put("content", contentId, h.businessId, { ...content.data, inUseRevisionId: revisionId }, content.version);
  });

  // Rework X, then use X: X was not chosen on the server, so the whole push applies.
  const fresh = await h.seedContent();
  await h.previewReady(fresh.contentId, fresh.revisionId);
  const reworkedThenUsed = await push([
    await change("content", fresh.contentId, { pendingUseRevisionId: fresh.revisionId }),
    await rework(fresh.revisionId),
  ]);
  expect(reworkedThenUsed.conflicts).toEqual([]);
  expect(reworkedThenUsed.applied).toHaveLength(2);
  expect((await row("revision", fresh.revisionId)).data.editPlan).toEqual(h.plan(2));
  expect((await row("content", fresh.contentId)).data.pendingUseRevisionId).toBe(fresh.revisionId);

  // Use another version, then rework X: X is no longer chosen after the push, so it applies too.
  const switched = await h.seedContent();
  await h.previewReady(switched.contentId, switched.revisionId);
  await setInUse(switched.contentId, switched.revisionId);
  const otherId = newId("revision");
  const { preview } = (await row("revision", switched.revisionId)).data;
  await h.repo.run(async (tx) => tx.put("revision", otherId, h.businessId, Revision.parse({
    id: otherId, contentId: switched.contentId, number: 2, editPlan: h.plan(5), createdAt: ts,
    preview: { ...preview!, id: newId("deliverable"), revisionId: otherId },
  }), null));
  const usedOtherThenReworked = await push([
    await change("content", switched.contentId, { inUseRevisionId: otherId }),
    await rework(switched.revisionId),
  ]);
  expect(usedOtherThenReworked.conflicts).toEqual([]);
  expect((await row("revision", switched.revisionId)).data.editPlan).toEqual(h.plan(2));

  // Rework a version the server already has in use: that change alone is refused, the rest syncs.
  const inUse = await h.seedContent();
  await h.previewReady(inUse.contentId, inUse.revisionId);
  await setInUse(inUse.contentId, inUse.revisionId);
  const kept = await row("revision", inUse.revisionId);
  const refused = await push([
    await rework(inUse.revisionId),
    await change("content", inUse.contentId, { title: "Margherita al forno" }),
  ]);
  expect(refused.conflicts).toEqual([expect.objectContaining({
    entity: "revision", id: inUse.revisionId, current: expect.objectContaining({ version: kept.version }),
    reason: expect.objectContaining({ code: "version_in_use" }),
  })]);
  expect(refused.applied).toMatchObject([{ entity: "content", id: inUse.contentId }]);
  expect((await row("revision", inUse.revisionId)).data).toEqual(kept.data);
  expect((await row("content", inUse.contentId)).data.title).toBe("Margherita al forno");
});
