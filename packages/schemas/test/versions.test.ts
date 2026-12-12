import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  API_ROUTES, Campaign, ContentItem, Job, JobStatus, PanelDecision, ReviseContentBody, Revision, canTransition,
  chooseVersion, feedbackBlocker, newId, newVersionBlocker, reworkBlocker, settleFinalRender, settledContentStatus,
  versionUseBlocker, verifiedRender, withFeedback, calendarEntryBlocker, pendingUseState, renderTargetBlocker,
  MAX_VERSION_UPLOAD_BYTES, checkUploadedVideo, keptAsUploaded, needsRemux, planBase, uploadNotices, uploadSizeBlocker,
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
    expect(reworkBlocker(content({ ...item, inUseRevisionId: first }), { id: second, origin: "generated" })).toBeUndefined();
    expect(reworkBlocker(content(item), { id: first, origin: "generated" })?.code).toBe("stale_revision");
    expect(reworkBlocker(content({ ...item, inUseRevisionId: second }), { id: second, origin: "generated" })?.code).toBe("version_in_use");
    expect(reworkBlocker(content({ ...item, pendingUseRevisionId: second }), { id: second, origin: "generated" })?.code).toBe("version_in_use");
    expect(reworkBlocker(content({ ...item, status: "rendering" }), { id: second, origin: "generated" })?.code).toBe("content_rendering");
  });

  it("accepts feedback on the current version unless it renders", () => {
    expect(feedbackBlocker(content({ currentRevisionId: first, inUseRevisionId: first }), first)).toBeUndefined();
    expect(feedbackBlocker(content({ currentRevisionId: second }), first)?.code).toBe("stale_revision");
    expect(feedbackBlocker(content({ currentRevisionId: first, status: "rendering" }), first)?.code).toBe("content_rendering");
  });

  it("uses any verified version while another renders, but not the one being rendered", () => {
    const item = content({ currentRevisionId: second, status: "rendering" });
    expect(versionUseBlocker(item, revision(first, { preview: true }))).toBeUndefined();
    expect(versionUseBlocker(item, revision(second, { preview: true }))?.code).toBe("content_rendering");
    expect(versionUseBlocker(item, revision(first, { preview: false }))?.code).toBe("preview_required");
    expect(versionUseBlocker(item, revision(first))?.code).toBe("preview_required");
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

describe("a video uploaded as a version", () => {
  const facts = { container: "mov,mp4,m4a,3gp,3g2,mj2", width: 1080, height: 1920, durationSec: 15, fps: 30, videoCodec: "h264", audioCodec: "aac", hasAudio: true, hdr: null };

  it("is accepted as is when it is a vertical H.264 SDR MP4 of at least 720×1280", () => {
    expect(checkUploadedVideo(facts)).toEqual({ blockers: [], warnings: [], convert: false });
    expect(checkUploadedVideo({ ...facts, width: 720, height: 1280, fps: 29.97 })).toEqual({ blockers: [], warnings: [], convert: false });
    expect(checkUploadedVideo({ ...facts, width: 1080, height: 1916 }).blockers).toEqual([]);
    expect(checkUploadedVideo({ ...facts, width: 2160, height: 3840 }).warnings).toEqual([]);
  });

  it("is refused when it is horizontal, has no video, cannot be read or is too small", () => {
    const codes = (input: Parameters<typeof checkUploadedVideo>[0]) => checkUploadedVideo(input).blockers.map(({ code }) => code);
    expect(codes({ ...facts, width: 1920, height: 1080 })).toEqual(["not_vertical", "too_small"]);
    expect(codes({ ...facts, width: 1080, height: 1350 })).toEqual(["not_vertical"]);
    expect(codes({ ...facts, videoCodec: undefined })).toEqual(["no_video"]);
    expect(codes(undefined)).toEqual(["damaged"]);
    expect(codes({ ...facts, width: 540, height: 960 })).toEqual(["too_small"]);
    expect(uploadSizeBlocker(MAX_VERSION_UPLOAD_BYTES)).toBeUndefined();
    expect(uploadSizeBlocker(MAX_VERSION_UPLOAD_BYTES + 1)?.message).toBe("El vídeo supera 500 MB.");
  });

  it("warns about missing audio, duration, fps and an odd large size, and converts HEVC, HDR and other formats", () => {
    const check = checkUploadedVideo({ ...facts, hasAudio: false, audioCodec: undefined, durationSec: 95, fps: 15, width: 1440, height: 2560 });
    expect(check.warnings.map(({ code }) => code)).toEqual(["no_audio", "unusual_duration", "unusual_fps", "unusual_size"]);
    expect(checkUploadedVideo({ ...facts, durationSec: 2.5 }).warnings.map(({ code }) => code)).toEqual(["unusual_duration"]);
    expect(checkUploadedVideo({ ...facts, audioCodec: "mp3" }).warnings.map(({ code }) => code)).toEqual(["audio_converted"]);
    expect(checkUploadedVideo({ ...facts, videoCodec: "hevc", audioCodec: "pcm_s16le" }).warnings.map(({ code }) => code)).toEqual(["audio_converted"]);
    expect(checkUploadedVideo({ ...facts, videoCodec: "hevc" }).convert).toBe(true);
    expect(checkUploadedVideo({ ...facts, hdr: "hlg" }).convert).toBe(true);
    expect(checkUploadedVideo({ ...facts, container: "matroska,webm" }).convert).toBe(true);
    expect(uploadNotices({ converted: true, warnings: [] })).toEqual([{ code: "converted", message: "Convertido a H.264 para que se vea bien en redes" }]);
  });

  it("repackages a QuickTime file, non-AAC audio or extra tracks as MP4 without converting the picture", () => {
    const mp4 = { brand: "isom", streams: 2 };
    expect(needsRemux(facts, mp4)).toBe(false);
    expect(needsRemux(facts, { brand: "qt  ", streams: 2 })).toBe(true);
    expect(needsRemux(facts, { brand: undefined, streams: 2 })).toBe(true);
    expect(needsRemux({ ...facts, audioCodec: "pcm_s16le" }, mp4)).toBe(true);
    expect(needsRemux(facts, { brand: "mp42", streams: 3 })).toBe(true);
    expect(needsRemux({ ...facts, hasAudio: false, audioCodec: undefined }, { brand: "mp42", streams: 1 })).toBe(false);
    expect(needsRemux({ ...facts, hasAudio: false, audioCodec: undefined }, { brand: "mp42", streams: 2 })).toBe(true);
    // The family alone does not tell MP4 from QuickTime: the picture is not converted for it.
    expect(checkUploadedVideo(facts).convert).toBe(false);
    expect(uploadNotices({ converted: false, remuxed: true, warnings: [] })).toEqual([
      { code: "remuxed", message: "Reempaquetado en MP4 sin recodificar la imagen para que las redes lo acepten" },
    ]);
    expect(keptAsUploaded({ converted: false, remuxed: true })).toBe(false);
    expect(keptAsUploaded({ converted: false })).toBe(true);
  });

  it("reads older versions as generated", () => {
    expect(revision(first).origin).toBe("generated");
  });

  it("cannot be reworked, and another version starts from the latest generated one", () => {
    const uploaded = { ...revision(second), number: 3, origin: "upload" as const };
    const generated = [{ ...revision(first), number: 1 }, { ...revision(newId("revision")), number: 2 }];
    const item = content({ status: "ready", currentRevisionId: second });
    expect(reworkBlocker(item, uploaded)?.code).toBe("uploaded_version");
    expect(newVersionBlocker(item)).toBeUndefined();
    expect(planBase([...generated, uploaded], second)).toEqual({ base: generated[1] });
    expect(planBase(generated, generated[0]!.id)).toEqual({ base: generated[0] });
    expect(planBase([uploaded], second).blocker?.code).toBe("no_generated_version");
    expect(planBase([], undefined)).toEqual({});
  });
});
