import { API_ROUTES, BusinessBundle, Deliverable, EditPlan, Job, MediaAsset, Revision, newId } from "@mos/schemas";
import { expect, test, vi } from "vitest";
import { createApp, type AppOptions } from "../src/app.ts";
import { minimaxChat } from "../src/chat.ts";
import { MemoryRepo } from "../src/memory-repo.ts";
import type { RevisionPlanner } from "../src/revise.ts";

async function fixture(planner?: RevisionPlanner, chat?: AppOptions["chat"]) {
  const repo = new MemoryRepo();
  const app = createApp({ repo, revisionPlanner: planner, chat, verifyUser: async (token) => token });
  const request = (path: string, body?: unknown, token = "owner") => app.request(path, {
    method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const { business } = BusinessBundle.parse(await (await request("/v1/businesses", { business: { slug: "audit", name: "Audit" } })).json());
  const businessId = business.id;
  const campaignId = newId("campaign"), contentId = newId("content"), revisionId = newId("revision"), assetId = newId("asset");
  const now = new Date().toISOString();
  const plan = EditPlan.parse({ title: "Forno", clips: [{ assetId, start: 0, end: 9 }] });
  await repo.run(async (tx) => {
    await tx.put("campaign", campaignId, businessId, {
      id: campaignId, businessId, title: "Campaign", objective: "Reels", status: "producing", contentIds: [contentId],
      sourceAssetIds: [assetId], createdAt: now, updatedAt: now, version: 1,
    }, null);
    await tx.put("content", contentId, businessId, {
      id: contentId, businessId, campaignId, kind: "reel", title: "Forno", currentRevisionId: revisionId, platforms: [],
      status: "ready", createdAt: now, updatedAt: now, copy: { caption: "", hashtags: [] }, version: 1,
    }, null);
    await tx.put("asset", assetId, businessId, MediaAsset.parse({
      id: assetId, businessId, fileName: "forno.mov", sha256: "a".repeat(64), kind: "video",
      importedAt: now, sizeBytes: 120, probe: { durationSec: 10 },
    }), null);
    await tx.put("revision", revisionId, businessId, Revision.parse({ id: revisionId, contentId, number: 1, editPlan: plan, createdAt: now }), null);
  });
  const path = `/v1/contents/${contentId}`;
  return { request, path, plan, repo, revisionId, businessId, contentId };
}

test("turns feedback into an immutable next revision with one preview job", async () => {
  const planner = vi.fn<RevisionPlanner>(async ({ plan, rules }) => ({
    ...plan, rulesApplied: rules.map(({ id }) => id), clips: plan.clips.map((clip) => ({ ...clip, start: 2 })),
  }));
  const { request, path, revisionId, plan } = await fixture(planner);
  const input = { revisionId, feedback: "Recorta los dos primeros segundos.", learnRule: true };
  const feedback = API_ROUTES.sendFeedback.res.parse(await (await request(`${path}/feedback`, input)).json());
  expect(feedback.rule?.source.kind).toBe("correction");

  const response = await request(`${path}/revise`, { revisionId });
  expect(response.status).toBe(202);
  const result = API_ROUTES.reviseContent.res.parse(await response.json());
  expect(result.revision).toMatchObject({ number: 2, editPlan: { clips: [{ start: 2 }], rulesApplied: [feedback.rule?.id] } });
  expect(result.job.status).toBe("queued");
  expect(await (await request(`${path}/revise`, { revisionId })).json()).toEqual(result);
  expect(planner).toHaveBeenCalledTimes(1);
  const view = API_ROUTES.getContent.res.parse(await (await request(path)).json());
  expect(view.content).toMatchObject({ status: "rendering", currentRevisionId: result.revision.id });
  expect(view.revisions[1]).toMatchObject({ id: revisionId, editPlan: plan, feedback: input.feedback });
});

test("keeps saved feedback when planning is unavailable or invalid and accepts a valid manual edit", async () => {
  const { request, path, plan, revisionId } = await fixture();
  const feedback = "Recorta el inicio.";
  await request(`${path}/feedback`, { revisionId, feedback, learnRule: false });
  expect((await request(`${path}/revise`, { revisionId })).status).toBe(503);
  expect((await request(`${path}/revise`, { revisionId, editPlan: plan })).status).toBe(400);
  const outsideCampaign = { ...plan, clips: [{ ...plan.clips[0], assetId: newId("asset") }] };
  expect((await request(`${path}/revise`, { revisionId, editPlan: outsideCampaign })).status).toBe(400);
  const pending = API_ROUTES.getContent.res.parse(await (await request(path)).json());
  expect(pending.content).toMatchObject({ status: "ready", currentRevisionId: revisionId });
  expect(pending.revisions[0]?.feedback).toBe(feedback);

  const manual = { revisionId, editPlan: { ...plan, clips: plan.clips.map((clip) => ({ ...clip, start: 1 })) } };
  expect((await request(`${path}/revise`, manual, "other-user")).status).toBe(404);
  expect((await request(`${path}/revise`, manual)).status).toBe(202);
});


test.each(["new", "replace"] as const)("pins the content style in the %s preview plan", async (mode) => {
  const { request, path, plan, repo, revisionId, businessId, contentId } = await fixture();
  const profile = {
    name: "Ritmo de cocina",
    cutRhythm: { targetShotSec: [0.8, 1.1] },
    hook: { seconds: 1, technique: "Abrir en acción" },
    color: { preset: "warm-natural", grade: { brightness: 0.03 } },
    subtitles: { style: "none", position: "top" },
  };
  const pathBusiness = "/v1/businesses/" + businessId;
  const style = API_ROUTES.saveBusinessStyle.res.parse(await (await request(pathBusiness + "/styles", { name: profile.name, profile })).json());
  const attached = await request(pathBusiness + "/contents/" + contentId + "/style", { styleId: style.id });
  expect(attached.status).toBe(200);

  const input = { revisionId, mode, editPlan: { ...plan, clips: [{ ...plan.clips[0], start: 2 }] } };
  const response = await request(path + "/revise", input);
  expect(response.status).toBe(202);
  const { revision, job } = API_ROUTES.reviseContent.res.parse(await response.json());
  const queued = Job.parse(await (await request("/v1/jobs/" + job!.jobId)).json());
  const pinned = { style: { styleId: style.id, profile }, styleGrade: profile.color.grade, colorProfile: "warm-natural",
    subtitles: { enabled: false, position: "top" } };
  expect(queued.input).toMatchObject({ mode, plan: pinned });
  expect(revision.editPlan).toMatchObject(mode === "new" ? pinned : plan);
  if (mode === "replace") expect(revision.id).toBe(revisionId);
  else expect(revision.id).not.toBe(revisionId);
  expect((await repo.run((tx) => tx.get("revision", revisionId)))?.data.editPlan).toEqual(plan);
  expect(API_ROUTES.reviseContent.res.parse(await (await request(path + "/revise", input)).json()).job).toEqual(job);
});

test("opens the version in chat without choosing it on behalf of the person", async () => {
  const { request, path, repo, businessId, contentId, revisionId } = await fixture(undefined, minimaxChat({ apiKey: "fixture" }));
  const now = new Date().toISOString();
  await repo.run(async (tx) => {
    const row = (await tx.get("revision", revisionId))!;
    const preview = Deliverable.parse({ id: newId("deliverable"), revisionId, kind: "preview", path: "preview.mp4", width: 720, height: 1280,
      sizeBytes: 120, sha256: "b".repeat(64), createdAt: now, qa: { passed: true, checks: [], at: now } });
    await tx.put("revision", row.id, businessId, { ...row.data, preview }, row.version);
  });
  let step = 0;
  vi.stubGlobal("fetch", async () => {
    const choices = ++step === 1 ? [
      { delta: { tool_calls: [{ index: 0, id: "approval", type: "function", function: { name: "use_revision", arguments: JSON.stringify({ contentId, revisionId }) } }] } },
      { delta: {}, finish_reason: "tool_calls" },
    ] : [{ delta: { content: "Elige la versión desde su ficha." }, finish_reason: "stop" }];
    const events = choices.map((choice) => `data: ${JSON.stringify({ id: "fixture", choices: [{ index: 0, ...choice }] })}\n\n`);
    return new Response(events.join("") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
  });
  try {
    const chat = await request("/v1/chat", { businessId, messages: [
      { role: "user", id: "use-message", parts: [{ type: "text", text: "Quiero usar esta versión." }] },
    ] });
    expect(await chat.text()).toContain("awaiting_confirmation");
    const latest = API_ROUTES.getContent.res.parse(await (await request(path)).json());
    expect(latest.content.status).toBe("ready");
    expect(latest.content.inUseRevisionId).toBeUndefined();
    expect(latest.content.pendingUseRevisionId).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
