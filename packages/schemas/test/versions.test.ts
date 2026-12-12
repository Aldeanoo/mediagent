import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  API_ROUTES, Campaign, ContentItem, Job, JobStatus, PanelDecision, ReviseContentBody, Revision, canTransition,
  chooseVersion, feedbackBlocker, newId, newVersionBlocker, reworkBlocker, settleFinalRender, settledContentStatus,
  useBlocker, verifiedRender, withFeedback, calendarEntryBlocker, pendingUseState, renderTargetBlocker,
} from "../src/index.ts";

const NOW = "2026-12-01T10:00:00.000Z";
const sha = "a".repeat(64);
const [first, second] = [newId("revision"), newId("revision")];

const stored = (fields: Record<string, unknown> = {}) => ({
  id: newId("content"), businessId: newId("business"), campaignId: newId("campaign"), kind: "reel", title: "Reel",
  createdAt: NOW, updatedAt: NOW, ...fields,
});
const content = (fields: Record<string, unknown> = {}) => ContentItem.parse(stored(fields));

function revision(id: string, renders: { preview?: boolean; final?: boolean } = {}) {
  const render = (kind: "preview" | "final", passed: boolean) => ({
    id: newId("deliverable"), revisionId: id, kind, path: `${kind}.mp4`, width: 720, height: 1280, sizeBytes: 10, sha256: sha,
    qa: { passed, checks: [], fileSha256: sha, at: NOW }, createdAt: NOW,
  });
  return Revision.parse({
    id, contentId: newId("content"), number: 1, createdAt: NOW,
    ...(renders.preview !== undefined && { preview: render("preview", renders.preview) }),
    ...(renders.final !== undefined && { final: render("final", renders.final) }),
  });
}

describe("records stored before versions in use", () => {
  it.each([
    ["draft", "draft"], ["rejected", "draft"], ["rendering", "rendering"], ["in_review", "ready"], ["changes_requested", "ready"],
    ["approved", "ready"], ["final_ready", "ready"], ["scheduled", "ready"], ["published", "ready"],
  ])("reads content status %s as %s", (legacy, current) => {
    expect(content({ status: legacy }).status).toBe(current);
  });

  it("turns the approved revision into the version in use, also inside other schemas", () => {
    const legacy = stored({ status: "approved", approvedRevisionId: first });
    const item = ContentItem.parse(legacy);
    expect(item.inUseRevisionId).toBe(first);
    expect(item).not.toHaveProperty("approvedRevisionId");
    expect(ContentItem.parse(item)).toEqual(item);
    const detail = API_ROUTES.getCampaign.res.shape.contents.parse([legacy]);
    expect(detail[0]).toMatchObject({ status: "ready", inUseRevisionId: first });
    expect(content({ approvedRevisionId: first, inUseRevisionId: second }).inUseRevisionId).toBe(second);
  });

  it("does not put a rejected piece back in use", () => {
    expect(content({ status: "rejected", approvedRevisionId: first }).inUseRevisionId).toBeUndefined();
  });

  it("keeps the field schemas available and still rejects unknown values", () => {
    expect(z.object({ status: ContentItem.shape.status }).parse({ status: "in_review" })).toEqual({ status: "ready" });
    expect(() => content({ status: "unknown" })).toThrow();
    expect(() => content({ approvedRevisionId: "nope" })).toThrow();
  });

  it("reads finished reviews of jobs and campaigns in their current states", () => {
    const job = { id: newId("job"), businessId: newId("business"), type: "render_preview", idempotencyKey: "k", input: {}, createdAt: NOW, updatedAt: NOW };
    expect(Job.parse({ ...job, status: "review" }).status).toBe("completed");
    expect(Job.parse({ ...job, status: "approved" }).status).toBe("completed");
    expect(() => Job.parse(job)).toThrow();
    expect(canTransition("processing", JobStatus.parse("review"))).toBe(true);
    const campaign = { id: newId("campaign"), businessId: newId("business"), title: "Lote", objective: "Reels", createdAt: NOW, updatedAt: NOW };
    expect(Campaign.parse({ ...campaign, status: "in_review" }).status).toBe("producing");
  });

  it("defaults the new fields of revisions, corrections and panel decisions", () => {
    expect(revision(first).previousFeedback).toEqual([]);
    expect(ReviseContentBody.parse({ revisionId: first }).mode).toBe("new");
    expect(() => PanelDecision.parse({ contentId: "c", revision: 1, decision: "approve", at: NOW })).toThrow();
    expect(PanelDecision.parse({ contentId: "c", revision: 1, decision: "use_revision", at: NOW }).mode).toBeUndefined();
  });
});

describe("version rules", () => {
  it("allows another version with one in use or pending, and never during a render", () => {
    expect(newVersionBlocker(content({ status: "ready", inUseRevisionId: first, pendingUseRevisionId: second }))).toBeUndefined();
    expect(newVersionBlocker(content({ status: "rendering" }))?.code).toBe("content_rendering");
  });

  it("reworks only the current version, and not while it is in use or pending", () => {
    const item = { status: "ready", currentRevisionId: second };
    expect(reworkBlocker(content({ ...item, inUseRevisionId: first }), second)).toBeUndefined();
    expect(reworkBlocker(content(item), first)?.code).toBe("stale_revision");
    expect(reworkBlocker(content({ ...item, inUseRevisionId: second }), second)?.code).toBe("version_in_use");
    expect(reworkBlocker(content({ ...item, pendingUseRevisionId: second }), second)?.code).toBe("version_in_use");
    expect(reworkBlocker(content({ ...item, status: "rendering" }), second)?.code).toBe("content_rendering");
  });

  it("accepts feedback on the current version unless it renders", () => {
    expect(feedbackBlocker(content({ currentRevisionId: first, inUseRevisionId: first }), first)).toBeUndefined();
    expect(feedbackBlocker(content({ currentRevisionId: second }), first)?.code).toBe("stale_revision");
    expect(feedbackBlocker(content({ currentRevisionId: first, status: "rendering" }), first)?.code).toBe("content_rendering");
  });

  it("uses any verified version while another renders, but not the one being rendered", () => {
    const item = content({ currentRevisionId: second, status: "rendering" });
    expect(useBlocker(item, revision(first, { preview: true }))).toBeUndefined();
    expect(useBlocker(item, revision(second, { preview: true }))?.code).toBe("content_rendering");
    expect(useBlocker(item, revision(first, { preview: false }))?.code).toBe("preview_required");
    expect(useBlocker(item, revision(first))?.code).toBe("preview_required");
  });

  it("trusts a render only when its QA passed for the same bytes", () => {
    const good = revision(first, { preview: true, final: false });
    expect(verifiedRender(good, "preview")).toBe(good.preview);
    expect(verifiedRender(good, "final")).toBeUndefined();
    expect(verifiedRender({ ...good, preview: { ...good.preview!, sha256: "b".repeat(64) } }, "preview")).toBeUndefined();
    expect(settledContentStatus(good)).toBe("ready");
    expect(settledContentStatus(revision(first, { preview: false }))).toBe("draft");
    expect(settledContentStatus(undefined)).toBe("draft");
  });

  it("keeps the version in use until the HQ render of the last choice is ready", () => {
    const waiting = chooseVersion(content({ inUseRevisionId: first }), second, false);
    expect(waiting).toMatchObject({ inUseRevisionId: first, pendingUseRevisionId: second });
    expect(settleFinalRender(waiting, first)).toBe(waiting);
    const done = settleFinalRender(waiting, second);
    expect(done.inUseRevisionId).toBe(second);
    expect(done.pendingUseRevisionId).toBeUndefined();
    expect(chooseVersion(waiting, first, true).pendingUseRevisionId).toBeUndefined();
  });

  it("keeps replaced feedback and ignores the same text twice", () => {
    const rule = newId("rule");
    const once = withFeedback(revision(first), "Más corto", rule);
    expect(withFeedback(once, "Más corto", rule)).toEqual(once);
    expect(withFeedback(once, "Más lento")).toMatchObject({ feedback: "Más lento", previousFeedback: ["Más corto"], learnedRuleIds: [rule] });
  });
});

describe("shared checks of the API, the local core and the demo", () => {
  it("lands a render only on the version as it was asked for", () => {
    const current = content({ status: "rendering", currentRevisionId: first });
    const rev = revision(first, { preview: true });
    expect(renderTargetBlocker("preview", {}, current, rev, true)).toBeUndefined();
    expect(renderTargetBlocker("preview", { mode: "replace", replacesPreviewId: "other" }, current, rev, true)?.code).toBe("stale_revision");
    expect(renderTargetBlocker("preview", {}, { ...current, pendingUseRevisionId: first }, rev, true)?.code).toBe("stale_revision");
    expect(renderTargetBlocker("final", {}, { ...current, currentRevisionId: second }, rev, true)).toBeUndefined();
    expect(renderTargetBlocker("final", {}, current, rev, false)?.code).toBe("stale_revision");
    expect(renderTargetBlocker("final", {}, current, revision(first, { final: true }), true)?.code).toBe("final_exists");
  });

  it("confirms a calendar date only for a content with a version in use", () => {
    expect(calendarEntryBlocker({ status: "confirmed" }, content({ pendingUseRevisionId: first }))).toMatch(/versión en uso de «Reel»/);
    expect(calendarEntryBlocker({ status: "confirmed" }, content({ inUseRevisionId: first }))).toBeUndefined();
    expect(calendarEntryBlocker({ status: "proposed" }, content())).toBeUndefined();
  });

  it("reads the HQ state of the pending version from its latest render", () => {
    const job = (status: string, createdAt: string, error?: object) => Job.parse({
      id: newId("job"), businessId: newId("business"), type: "render_final", status, idempotencyKey: createdAt,
      input: { revisionId: first }, createdAt, updatedAt: createdAt, attempts: 1, ...(error && { error }),
    });
    const pending = content({ pendingUseRevisionId: first });
    const stopped = job("failed", NOW, { code: "qa_failed", message: "QA", retryable: false });
    expect(pendingUseState(content(), [stopped])).toBeUndefined();
    // Without any HQ render of it nothing will finish: the person can start one.
    expect(pendingUseState(pending, [])).toBe("failed");
    expect(pendingUseState(pending, [Job.parse({ ...stopped, input: { revisionId: "rev_other" }, status: "queued", error: undefined })])).toBe("failed");
    expect(pendingUseState(pending, [stopped])).toBe("failed");
    expect(pendingUseState(pending, [job("failed", NOW, { code: "lease", message: "Reintento", retryable: true })])).toBe("preparing");
    expect(pendingUseState(pending, [stopped, job("queued", "2026-12-01T10:01:00.000Z")])).toBe("preparing");
  });
});
