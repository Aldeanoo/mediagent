import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiClientError } from "../lib/api-error.ts";
import { DEMO_IDS } from "../lib/mock-data.ts";
import { mockStore, resetMockState } from "../lib/mock-store.ts";

const contentId = DEMO_IDS.contentOvenReel;
const feedback = (revisionId: string, text = "Empieza con la pizza entrando al horno") =>
  mockStore.sendFeedback(contentId, { revisionId, feedback: text, learnRule: false });

function conflictCode(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ApiClientError);
    expect((error as ApiClientError).status).toBe(409);
    return (error as ApiClientError).code;
  }
  throw new Error("expected a conflict");
}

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
});
