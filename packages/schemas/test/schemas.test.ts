import { describe, expect, it } from "vitest";
import {
  Business,
  EditPlan,
  SocialLinks,
  UmamiWebsiteConfig,
  newId,
  BusinessId,
  canTransition,
  formatSocialLinkDisplay,
  normalizeSocialLink,
  Preferences,
  PanelSnapshot,
} from "../src/index.ts";

describe("ids", () => {
  it("creates valid prefixed ids", () => {
    const id = newId("business");
    expect(BusinessId.parse(id)).toBe(id);
    expect(id).toMatch(/^biz_/);
  });
});

describe("SocialLinks", () => {
  it("normalizes @handles and URLs across all supported networks", () => {
    const parsed = SocialLinks.parse({
      instagram: "@fuocolento.napoli",
      tiktok: "fuocolento",
      youtube: "@FuocoLentoCucina",
      facebook: "https://www.facebook.com/fuocolento/",
      x: "@fuoco_lento",
      linkedin: "fuoco-lento",
      googleBusiness: "maps.app.goo.gl/abc123",
      website: "fuocolento.example/",
    });
    expect(parsed).toEqual({
      instagram: "https://instagram.com/fuocolento.napoli",
      tiktok: "https://tiktok.com/@fuocolento",
      youtube: "https://youtube.com/@FuocoLentoCucina",
      facebook: "https://www.facebook.com/fuocolento",
      x: "https://x.com/fuoco_lento",
      linkedin: "https://linkedin.com/company/fuoco-lento",
      googleBusiness: "https://maps.app.goo.gl/abc123",
      website: "https://fuocolento.example",
    });
    expect(formatSocialLinkDisplay("instagram", parsed.instagram)).toBe("@fuocolento.napoli");
    expect(formatSocialLinkDisplay("tiktok", parsed.tiktok)).toBe("@fuocolento");
    expect(formatSocialLinkDisplay("youtube", parsed.youtube)).toBe("@FuocoLentoCucina");
    expect(formatSocialLinkDisplay("website", parsed.website)).toBe("fuocolento.example");
  });

  it("drops blank fields and rejects unsafe schemes or malformed links", () => {
    expect(SocialLinks.parse({ instagram: "  ", website: "" })).toEqual({});
    expect(normalizeSocialLink("instagram", "javascript:alert(1)")).toBeNull();
    expect(normalizeSocialLink("website", "not a url")).toBeNull();
    expect(() => SocialLinks.parse({ website: "javascript:alert(1)" })).toThrow();
    expect(() => SocialLinks.parse({ instagram: "bad handle with spaces" })).toThrow();
  });

  it("defaults socialLinks on Business and validates UmamiWebsiteConfig", () => {
    const biz = Business.parse({
      id: newId("business"),
      slug: "fuoco-lento",
      name: "Fuoco Lento",
      createdAt: "2026-07-01T10:00:00.000Z",
      updatedAt: "2026-07-01T10:00:00.000Z",
    });
    expect(biz.socialLinks).toBeUndefined();
    const umami = UmamiWebsiteConfig.parse({
      enabled: true,
      mode: "cloud",
      websiteId: "11111111-1111-4111-8111-111111111111",
    });
    expect(umami.enabled).toBe(true);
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
