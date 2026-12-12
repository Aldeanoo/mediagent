import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifiedRender } from "@mos/schemas";
import { ApiClientError } from "../lib/api-error.ts";
import { DEMO_IDS } from "../lib/mock-data.ts";
import { mockStore, resetMockState } from "../lib/mock-store.ts";

const contentId = DEMO_IDS.contentOvenReel;
const feedback = (revisionId: string, text = "Empieza con la pizza entrando al horno") =>
  mockStore.sendFeedback(contentId, { revisionId, feedback: text, learnRule: false });

function refusal(run: () => unknown): ApiClientError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ApiClientError);
    return error as ApiClientError;
  }
  throw new Error("expected a refusal");
}

function conflictCode(run: () => unknown): string | undefined {
  const error = refusal(run);
  expect(error.status).toBe(409);
  return error.code;
}

const upload = (fileName = "reel-final.mp4", sizeBytes = 48_000_000, mime = "video/mp4") =>
  mockStore.uploadVersion(contentId, { fileName, sizeBytes, mime });

const STORAGE_KEY = "mos_web_mock_state_v4";
/** Changes the stored demo state behind the store's back, as another tab or a late render would. */
function tamper(change: (state: ReturnType<typeof resetMockState>) => void) {
  const state = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
  change(state);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

/** Ends the simulated renders queued so far. */
function finishRenders() {
  vi.advanceTimersByTime(10_000);
  return mockStore.getContent(contentId);
}

describe("mock store versions (same rules as the API)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-11T10:00:00.000Z") });
    resetMockState();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("creates another version without touching the one in use, then uses it once its high quality is ready", () => {
    feedback(DEMO_IDS.revOven2);
    const { revision: v3, job } = mockStore.reviseContent(contentId, { revisionId: DEMO_IDS.revOven2 });
    expect(v3.number).toBe(3);
    expect(job.status).toBe("queued");
    let { content } = mockStore.getContent(contentId);
    expect(content).toMatchObject({ status: "rendering", currentRevisionId: v3.id, inUseRevisionId: DEMO_IDS.revOven2 });

    // While v3 renders: no other version, no rework, and v3 itself cannot be chosen. v1 can.
    expect(conflictCode(() => mockStore.reviseContent(contentId, { revisionId: v3.id }))).toBe("content_rendering");
    expect(conflictCode(() => mockStore.useRevision(contentId, v3.id))).toBe("content_rendering");
    expect(conflictCode(() => feedback(v3.id))).toBe("content_rendering");

    ({ content } = finishRenders());
    expect(content).toMatchObject({ status: "ready", inUseRevisionId: DEMO_IDS.revOven2 });

    const chosen = mockStore.useRevision(contentId, v3.id);
    expect(chosen.job?.status).toBe("queued");
    expect(chosen.content).toMatchObject({ inUseRevisionId: DEMO_IDS.revOven2, pendingUseRevisionId: v3.id });
    // Asking again returns the same HQ render.
    expect(mockStore.useRevision(contentId, v3.id).job?.jobId).toBe(chosen.job?.jobId);

    ({ content } = finishRenders());
    expect(content.inUseRevisionId).toBe(v3.id);
    expect(content.pendingUseRevisionId).toBeUndefined();
    expect(mockStore.getJob(chosen.job!.jobId).status).toBe("completed");
  });

  it("requires a version in use to confirm a calendar date, even while high quality is pending", () => {
    tamper((state) => {
      const piece = state.contents.find(({ id }) => id === contentId)!;
      delete piece.inUseRevisionId;
    });
    const calendar = mockStore.getCalendar(DEMO_IDS.business);
    const proposed = mockStore.saveCalendar({ ...calendar, entries: [{
      date: "2026-12-15T12:00:00+01:00", contentId, platform: "instagram", format: "reel", status: "proposed",
    }] });
    const confirmed = { ...proposed, entries: proposed.entries.map((entry) => ({ ...entry, status: "confirmed" as const })) };
    mockStore.useRevision(contentId, DEMO_IDS.revOven1);
    expect(refusal(() => mockStore.saveCalendar(confirmed))).toMatchObject({
      status: 400, code: "validation_error", message: expect.stringContaining("Elige una versión en uso"),
    });
    expect(mockStore.getCalendar(DEMO_IDS.business)).toEqual(proposed);
    finishRenders();
    expect(mockStore.saveCalendar(confirmed).entries[0]?.status).toBe("confirmed");
  });

  it("puts an older version with a verified high quality file in use at once and clears a pending choice", () => {
    feedback(DEMO_IDS.revOven2);
    const { revision: v3 } = mockStore.reviseContent(contentId, { revisionId: DEMO_IDS.revOven2 });
    finishRenders();
    mockStore.useRevision(contentId, v3.id);
    const back = mockStore.useRevision(contentId, DEMO_IDS.revOven2);
    expect(back.job).toBeUndefined();
    expect(back.content.inUseRevisionId).toBe(DEMO_IDS.revOven2);
    expect(back.content.pendingUseRevisionId).toBeUndefined();
  });

  it("refuses to rework a version in use or pending, and reworks a free current version in place", () => {
    feedback(DEMO_IDS.revOven2);
    expect(conflictCode(() => mockStore.reviseContent(contentId, { revisionId: DEMO_IDS.revOven2, mode: "replace" })))
      .toBe("version_in_use");

    const { revision: v3 } = mockStore.reviseContent(contentId, { revisionId: DEMO_IDS.revOven2 });
    finishRenders();
    const preview = mockStore.getContent(contentId).revisions.find((rev) => rev.id === v3.id)!.preview!;
    feedback(v3.id, "Sube el volumen de la voz");
    const rework = mockStore.reviseContent(contentId, { revisionId: v3.id, mode: "replace" });
    expect(rework.revision.id).toBe(v3.id);
    expect(mockStore.reviseContent(contentId, { revisionId: v3.id, mode: "replace" }).job.jobId).toBe(rework.job.jobId);
    // The old preview survives until the rework finishes.
    expect(mockStore.getContent(contentId).revisions.find((rev) => rev.id === v3.id)!.preview!.id).toBe(preview.id);
    const { content, revisions } = finishRenders();
    expect(content).toMatchObject({ status: "ready", currentRevisionId: v3.id });
    expect(revisions).toHaveLength(3);
    expect(revisions.find((rev) => rev.id === v3.id)!.preview!.id).not.toBe(preview.id);

    mockStore.useRevision(contentId, v3.id);
    expect(conflictCode(() => mockStore.reviseContent(contentId, { revisionId: v3.id, mode: "replace" }))).toBe("version_in_use");
  });

  it("lands a simulated render only on the version as it was asked for, like the API", () => {
    feedback(DEMO_IDS.revOven2);
    const { revision: v3 } = mockStore.reviseContent(contentId, { revisionId: DEMO_IDS.revOven2 });
    finishRenders();
    const stored = () => mockStore.getContent(contentId).revisions.find((rev) => rev.id === v3.id)!;

    // Another rework replaced the preview meanwhile: this one is stale and the content leaves rendering.
    feedback(v3.id, "Sube el volumen de la voz");
    const rework = mockStore.reviseContent(contentId, { revisionId: v3.id, mode: "replace" });
    const newer = { ...stored().preview!, id: "dlv_01JZZZZZZZZZZZZZZZZZZZZZZZ" };
    tamper((state) => { state.revisions = state.revisions.map((rev) => rev.id === v3.id ? { ...rev, preview: newer } : rev); });
    let { content } = finishRenders();
    expect(mockStore.getJob(rework.job.jobId)).toMatchObject({ status: "failed", error: { code: "stale_revision" } });
    expect(stored().preview!.id).toBe(newer.id);
    expect(content.status).toBe("ready");

    // A rework of a version that became pending is stale too.
    const pending = mockStore.reviseContent(contentId, { revisionId: v3.id, mode: "replace", editPlan: stored().editPlan });
    tamper((state) => { state.contents = state.contents.map((item) => item.id === contentId ? { ...item, pendingUseRevisionId: v3.id } : item); });
    ({ content } = finishRenders());
    expect(mockStore.getJob(pending.job.jobId)).toMatchObject({ status: "failed", error: { code: "stale_revision" } });
    expect(content.status).toBe("ready");
    tamper((state) => { state.contents = state.contents.map((item) => item.id === contentId ? { ...item, pendingUseRevisionId: undefined } : item); });

    // An HQ file that arrived meanwhile is never replaced.
    const chosen = mockStore.useRevision(contentId, v3.id);
    const v2Final = mockStore.getContent(contentId).revisions.find((rev) => rev.id === DEMO_IDS.revOven2)!.final!;
    const existing = { ...v2Final, id: "dlv_01JYYYYYYYYYYYYYYYYYYYYYYY", revisionId: v3.id };
    tamper((state) => { state.revisions = state.revisions.map((rev) => rev.id === v3.id ? { ...rev, final: existing } : rev); });
    finishRenders();
    expect(mockStore.getJob(chosen.job!.jobId)).toMatchObject({ status: "failed", error: { code: "final_exists" } });
    expect(stored().final!.id).toBe(existing.id);
  });

  it("keeps feedback on the current version only and remembers the text it replaces", () => {
    expect(conflictCode(() => feedback(DEMO_IDS.revOven1))).toBe("stale_revision");
    feedback(DEMO_IDS.revOven2, "Primero");
    feedback(DEMO_IDS.revOven2, "Segundo");
    feedback(DEMO_IDS.revOven2, "Segundo");
    const v2 = mockStore.getContent(contentId).revisions.find((rev) => rev.id === DEMO_IDS.revOven2)!;
    expect(v2.feedback).toBe("Segundo");
    expect(v2.previousFeedback).toEqual(["Primero"]);
    expect(mockStore.getContent(contentId).content.status).toBe("ready");
  });

  it("asks for changes before creating a version and rejects a version from the history", () => {
    expect(conflictCode(() => mockStore.reviseContent(contentId, { revisionId: DEMO_IDS.revOven2 }))).toBe("correction_missing");
    expect(conflictCode(() => mockStore.reviseContent(contentId, { revisionId: DEMO_IDS.revOven1 }))).toBe("stale_revision");
  });
  it("processes an uploaded video into the next version, which is used at once", () => {
    const { job, warnings } = upload();
    expect(job.status).toBe("queued");
    expect(warnings).toEqual([]);
    let { content, revisions } = mockStore.getContent(contentId);
    expect(content).toMatchObject({ status: "rendering", currentRevisionId: DEMO_IDS.revOven2, inUseRevisionId: DEMO_IDS.revOven2 });
    expect(revisions).toHaveLength(2);
    // While it is processed: no other upload and no other version.
    expect(conflictCode(() => upload())).toBe("content_rendering");
    expect(conflictCode(() => feedback(DEMO_IDS.revOven2))).toBe("content_rendering");
    expect(conflictCode(() => mockStore.reviseContent(contentId, { revisionId: DEMO_IDS.revOven2 }))).toBe("content_rendering");

    ({ content, revisions } = finishRenders());
    const v3 = revisions.at(-1)!;
    expect(v3.editPlan).toBeUndefined();
    expect(v3).toMatchObject({ number: 3, origin: "upload", upload: { fileName: "reel-final.mp4", sizeBytes: 48_000_000, converted: false, jobId: job.jobId } });
    expect(verifiedRender(v3, "final")).toMatchObject({ width: 1080, height: 1920 });
    // Only the checks that apply without an edit plan.
    expect(v3.final!.qa!.checks.map(({ name }) => name)).not.toContain("narration_pauses");
    expect(verifiedRender(v3, "preview")).toMatchObject({ width: 720, height: 1280 });
    expect(content).toMatchObject({ status: "ready", currentRevisionId: v3.id, inUseRevisionId: DEMO_IDS.revOven2 });
    expect(mockStore.getJob(job.jobId)).toMatchObject({ type: "import_version", status: "completed" });

    const used = mockStore.useRevision(contentId, v3.id);
    expect(used.job).toBeUndefined();
    expect(used.content).toMatchObject({ inUseRevisionId: v3.id, pendingUseRevisionId: undefined });
  });

  it.each([
    ["larger than 500 MB", () => upload("largo.mp4", 500 * 1024 ** 2 + 1), 422, "upload_rejected", "El vídeo supera 500 MB."],
    ["not MP4 or MOV", () => upload("reel.avi", 1000, "video/x-msvideo"), 415, "unsupported_media", "Sube un vídeo MP4 o MOV."],
    ["of another type than its name", () => upload("reel.mp4", 1000, "image/png"), 415, "unsupported_media", "El formato o tipo de material no está admitido."],
  ])("refuses a video %s like the API", (_case, run, status, code, message) => {
    expect(refusal(run)).toMatchObject({ status, code, message });
    expect(mockStore.getContent(contentId).content.status).toBe("ready");
  });

  it("refuses working on an uploaded version and creates the next version from the latest generated one", () => {
    upload();
    const { revisions } = finishRenders();
    const v3 = revisions.at(-1)!;
    feedback(v3.id, "Más corto");
    expect(conflictCode(() => mockStore.reviseContent(contentId, { revisionId: v3.id, mode: "replace" }))).toBe("uploaded_version");
    const { revision: v4 } = mockStore.reviseContent(contentId, { revisionId: v3.id });
    const v2 = revisions.find((rev) => rev.id === DEMO_IDS.revOven2)!;
    expect(v4).toMatchObject({ number: 4, origin: "generated", editPlan: v2.editPlan });
    const { content } = finishRenders();
    expect(content).toMatchObject({ status: "ready", currentRevisionId: v4.id });
  });

  it("refuses another generated version when the content only has uploaded videos, and an upload without its file", () => {
    tamper((state) => {
      state.revisions = state.revisions.map((rev) => rev.contentId === contentId ? { ...rev, origin: "upload", editPlan: undefined } : rev);
    });
    feedback(DEMO_IDS.revOven2);
    expect(conflictCode(() => mockStore.reviseContent(contentId, { revisionId: DEMO_IDS.revOven2 }))).toBe("no_generated_version");
    // v1 has a preview but no HQ file: as an upload it has nothing to render one from.
    expect(conflictCode(() => mockStore.useRevision(contentId, DEMO_IDS.revOven1))).toBe("upload_missing");
  });

  it("keeps no version when the processing of an upload no longer applies, and releases the content", () => {
    const { job } = upload();
    tamper((state) => { state.contents = state.contents.map((item) => item.id === contentId ? { ...item, status: "ready" } : item); });
    const { content, revisions } = finishRenders();
    expect(mockStore.getJob(job.jobId)).toMatchObject({ status: "failed", error: { code: "stale_revision" } });
    expect(revisions).toHaveLength(2);
    expect(content).toMatchObject({ status: "ready", currentRevisionId: DEMO_IDS.revOven2 });
  });
});

describe("mock store createCampaign", () => {
  beforeEach(() => resetMockState());

  it("persists a planning campaign for the business and lists it", () => {
    const campaign = mockStore.createCampaign(DEMO_IDS.business, { title: "Verano", objective: "Abrir la terraza" });
    expect(campaign).toMatchObject({ businessId: DEMO_IDS.business, title: "Verano", status: "planning", contentIds: [], sourceAssetIds: [], version: 1 });
    expect(mockStore.listCampaigns(DEMO_IDS.business).map(({ id }) => id)).toContain(campaign.id);
  });

  it("refuses an unknown business without writing", () => {
    const before = mockStore.listCampaigns(DEMO_IDS.business).length;
    expect(refusal(() => mockStore.createCampaign("business_unknown", { title: "Verano", objective: "x" })).status).toBe(404);
    expect(mockStore.listCampaigns(DEMO_IDS.business)).toHaveLength(before);
  });
});
