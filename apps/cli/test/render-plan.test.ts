import { ContentItem, EditPlan, Job, RenderJobInput, Revision, newId } from "@mos/schemas";
import { expect, test } from "vitest";
import { renderPlan } from "../src/worker-context.ts";

const now = new Date().toISOString();
const businessId = newId("business");
const contentId = newId("content");
const assetId = newId("asset");
const plan = (start: number) => EditPlan.parse({ title: "Forno", clips: [{ assetId, start, end: 9 }] });
const preview = { id: newId("deliverable"), kind: "preview", width: 720, height: 1280, sizeBytes: 120, sha256: "a".repeat(64), createdAt: now };

function version(number: number) {
  const id = newId("revision");
  return Revision.parse({ id, contentId, number, editPlan: plan(number), preview: { ...preview, revisionId: id }, createdAt: now });
}

function setup(type: "render_preview" | "render_final", input: Record<string, unknown>, content: Record<string, unknown>) {
  const job = Job.parse({
    id: newId("job"), businessId, type, status: "processing", attempts: 1, input, idempotencyKey: "k", createdAt: now, updatedAt: now,
  });
  const item = ContentItem.parse({
    id: contentId, businessId, campaignId: newId("campaign"), kind: "reel", title: "Margherita", createdAt: now, updatedAt: now, ...content,
  });
  return { job, input: RenderJobInput.parse(job.input), content: item };
}

test("renders a preview only for the current version that is neither in use nor pending", () => {
  const [v1, v2] = [version(1), version(2)];
  const current = setup("render_preview", { contentId, revisionId: v2.id }, { currentRevisionId: v2.id, inUseRevisionId: v1.id });
  expect(renderPlan(current.job, current.input, current.content, v2)).toEqual(v2.editPlan);
  for (const content of [{ currentRevisionId: v1.id }, { currentRevisionId: v2.id, inUseRevisionId: v2.id },
    { currentRevisionId: v2.id, pendingUseRevisionId: v2.id }]) {
    const stale = setup("render_preview", { contentId, revisionId: v2.id }, content);
    expect(() => renderPlan(stale.job, stale.input, stale.content, v2)).toThrow(expect.objectContaining({ code: "stale_revision" }));
  }
});

test("renders the plan a rework carries, and only over the preview it was asked from", () => {
  const v1 = version(1);
  const rework = { contentId, revisionId: v1.id, mode: "replace", plan: plan(4), replacesPreviewId: v1.preview!.id };
  const fresh = setup("render_preview", rework, { currentRevisionId: v1.id });
  expect(renderPlan(fresh.job, fresh.input, fresh.content, v1)).toEqual(plan(4));
  const changed = setup("render_preview", { ...rework, replacesPreviewId: newId("deliverable") }, { currentRevisionId: v1.id });
  expect(() => renderPlan(changed.job, changed.input, changed.content, v1)).toThrow(expect.objectContaining({ code: "stale_revision" }));
});

test("renders the HQ file of any version of the content, not only the current one", () => {
  const [v1, v2] = [version(1), version(2)];
  const hq = setup("render_final", { contentId, revisionId: v1.id }, { currentRevisionId: v2.id, pendingUseRevisionId: v1.id });
  expect(renderPlan(hq.job, hq.input, hq.content, v1)).toEqual(v1.editPlan);
  expect(() => renderPlan(hq.job, hq.input, hq.content, undefined)).toThrow(expect.objectContaining({ code: "stale_revision" }));
});
