import { describe, expect, it } from "vitest";
import { EditPlan, newId, BusinessId, canTransition, Preferences, PanelSnapshot } from "../src/index.ts";

describe("ids", () => {
  it("creates valid prefixed ids", () => {
    const id = newId("business");
    expect(BusinessId.parse(id)).toBe(id);
    expect(id).toMatch(/^biz_/);
  });
});

describe("EditPlan", () => {
  it("accepts the plan from the master plan doc", () => {
    const a = newId("asset");
    const plan = EditPlan.parse({ title: "Preparacion artesanal", format: "9:16", clips: [{ assetId: a, start: 2, end: 8 }], colorProfile: "warm-natural" });
    expect(plan.clips[0]!.crop).toBe("center");
  });
  it("rejects end <= start", () => {
    expect(() => EditPlan.parse({ title: "x", clips: [{ assetId: newId("asset"), start: 5, end: 5 }] })).toThrow();
  });
});

describe("jobs", () => {
  it("enforces transitions", () => {
    expect(canTransition("queued", "processing")).toBe(true);
    expect(canTransition("completed", "queued")).toBe(false);
  });
});

describe("defaults", () => {
  it("preferences default to karaoke subtitles at the bottom", () => {
    const p = Preferences.parse({ businessId: newId("business") });
    expect(p.editing.subtitles.position).toBe("bottom");
  });
  it("panel snapshot parses", () => {
    PanelSnapshot.parse({ business: { id: "biz_x", name: "Fuoco Lento", isExample: true }, inventory: { videos: 1, photos: 0, analyzed: 0, totalMinutes: 1 }, contents: [], jobs: [], rules: [], calendar: [], updatedAt: new Date().toISOString() });
  });
});
