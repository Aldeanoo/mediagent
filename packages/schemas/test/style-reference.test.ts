import { expect, test } from "vitest";
import { Business, ContentItem, CreatePieceRequest, EditPlan, Preferences, StyleProfile, StyleVisualAnalysis,
  newId, publicReferenceLink, renderStylePlan, styleEditing } from "../src/index.ts";

const profile = StyleProfile.parse({ name: "ASMR", cutRhythm: { targetShotSec: [1, 2] }, hook: { seconds: 1, technique: "Acción" },
  color: { preset: "warm-natural", warmth: .15 }, subtitles: { style: "static", position: "top", fontHint: "Arial", sizePx: 45, case: "upper", textColor: "#FFFFFF", bold: false } });

test("old content, plans and preferences parse without style fields", () => {
  const business = Business.parse({ id: newId("business"), slug: "demo", name: "Demo",
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  const piece = ContentItem.parse({ businessId: business.id, campaignId: newId("campaign"), id: newId("content"),
    kind: "reel", title: "Test", createdAt: business.createdAt, updatedAt: business.updatedAt });
  const plan = EditPlan.parse({ title: "Test", clips: [{ assetId: newId("asset"), start: 0, end: 2 }] });
  expect(piece.styleId).toBeUndefined();
  expect(plan.style).toBeUndefined();
  expect(Preferences.parse({ businessId: business.id }).styles).toBeUndefined();
  const body = { requestId: crypto.randomUUID(), title: "Test", objective: "Publicar", platform: "instagram",
    campaignId: piece.campaignId, assetIds: [newId("asset")] };
  expect(CreatePieceRequest.safeParse(body).success).toBe(true);
  expect(CreatePieceRequest.safeParse({ ...body, styleId: newId("businessStyle"), styleReferenceId: newId("styleReference") }).success).toBe(false);
  expect(StyleProfile.safeParse({ ...profile, cutRhythm: { targetShotSec: [4, 1] } }).success).toBe(false);
  expect(StyleVisualAnalysis.safeParse({ summary: "Faltan dimensiones" }).success).toBe(false);
});

test("active checks override a piece style while defaults stay intact", () => {
  const plan = EditPlan.parse({ title: "Test", clips: [{ assetId: newId("asset"), start: 0, end: 2 }] });
  const prefs = Preferences.parse({ businessId: newId("business"), rules: [{
    id: newId("rule"), text: "Subtítulos abajo", active: true, scope: "video", source: { kind: "manual" },
    createdAt: new Date().toISOString(), check: { check: "subtitle_position", value: "bottom" },
  }] });
  const style = { styleId: newId("businessStyle"), profile, applied: [] };
  const effective = styleEditing(prefs.editing, style, prefs.rules);
  expect(effective.shotChangeSeconds).toEqual([1, 2]);
  const rendered = renderStylePlan(plan, effective, style, prefs.rules);
  expect(rendered.subtitles).toMatchObject({ enabled: true, style: "static", position: "bottom", font: "Arial", sizePx: 45, textCase: "upper", textColor: "#FFFFFF", bold: false });
  expect(rendered.colorProfile).toBe("warm-natural");
  expect(EditPlan.parse(JSON.parse(JSON.stringify(rendered)))).toEqual(rendered);
  expect(prefs.editing.shotChangeSeconds).toEqual([2, 3]);
  expect(plan.subtitles.enabled).toBe(false);
});

test("reference URLs canonicalize supported public video paths", () => {
  expect(publicReferenceLink("https://www.tiktok.com/@chef/video/12345?tracking=yes")?.url)
    .toBe("https://www.tiktok.com/@chef/video/12345");
  expect(publicReferenceLink("https://www.instagram.com/reel/Chef/?igsh=abc")).toMatchObject({ platform: "instagram" });
  expect(publicReferenceLink("http://www.youtube.com/watch?v=abcdefghijk")).toBeUndefined();
  expect(publicReferenceLink("https://www.youtube.com/redirect?q=http://localhost")).toBeUndefined();
});
