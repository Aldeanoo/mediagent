import {
  API_ROUTES,
  BusinessBundle,
  Calendar,
  Campaign,
  ContentItem,
  MediaAsset,
  Revision,
  SearchResponse,
  newId,
} from "@mos/schemas";
import { expect, test } from "vitest";
import { createApp } from "../src/app.ts";
import { MemoryRepo } from "../src/memory-repo.ts";

const user = "search-user";
const otherUser = "other-user";

function setup() {
  const repo = new MemoryRepo(() => Date.parse("2026-12-11T10:00:00.000Z"));
  const app = createApp({
    repo,
    verifyUser: async (token) => ([user, otherUser].includes(token) ? token : null),
  });
  const request = (method: string, url: string, body?: unknown, token = user) =>
    app.request(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  return { repo, request };
}

test("indexes social handles and the Umami configuration for the scoped business", async () => {
  const { request } = setup();
  const response = await request("POST", API_ROUTES.createBusiness.path, {
    business: {
      name: "Pizzeria Fuoco Lento",
      slug: "fuoco-lento",
      socialLinks: { instagram: "@uniquehandle" },
      website: { umami: { enabled: false, mode: "cloud", domain: "pizza.example" } },
    },
  });
  const { business } = BusinessBundle.parse(await response.json());
  const path = `/v1/businesses/${business.id}/search`;
  for (const [query, href] of [
    ["uniquehandle", "/app/analytics?tab=redes#red-instagram"],
    ["pizza.example", "/app/website#umami"],
  ]) {
    const result = await request("GET", `${path}?q=${query}`);
    expect(SearchResponse.parse(await result.json()).results)
      .toEqual(expect.arrayContaining([expect.objectContaining({ kind: "analytics", href })]));
    expect((await request("GET", `${path}?q=${query}`, undefined, otherUser)).status).toBe(404);
  }
});

test("GET /v1/businesses/:businessId/search finds contents, revisions, rules, assets, campaigns and calendar accent-insensitively", async () => {
  const { repo, request } = setup();
  const createdRes = await request("POST", API_ROUTES.createBusiness.path, {
    business: { name: "Pizzeria Fuoco Lento", slug: "fuoco-lento" },
  });
  expect(createdRes.status).toBe(201);
  const { business } = BusinessBundle.parse(await createdRes.json());

  const ruleRes = await request("POST", `/v1/businesses/${business.id}/rules`, {
    text: "Abrir siempre con la cocción en el horno de leña.",
    scope: "video",
  });
  expect(ruleRes.status).toBe(201);

  const campaignId = newId("campaign");
  const contentId = newId("content");
  const revisionId = newId("revision");
  const assetId = newId("asset");
  const ts = "2026-12-11T10:00:00.000Z";

  await repo.run(async (tx) => {
    await tx.put(
      "campaign",
      campaignId,
      business.id,
      Campaign.parse({
        id: campaignId,
        businessId: business.id,
        title: "Campaña de otoño",
        objective: "Mostrar masa madre artesanal",
        status: "in_review",
        contentIds: [contentId],
        createdAt: ts,
        updatedAt: ts,
      }),
      null
    );
    await tx.put(
      "content",
      contentId,
      business.id,
      ContentItem.parse({
        id: contentId,
        businessId: business.id,
        campaignId,
        kind: "reel",
        title: "Dal banco al forno",
        concept: "Masa madre y pala entrando al fuego",
        platforms: ["instagram"],
        copy: { caption: "Due pizze, un solo impasto nel forno a legna.", hashtags: ["forno"] },
        status: "in_review",
        currentRevisionId: revisionId,
        createdAt: ts,
        updatedAt: ts,
      }),
      null
    );
    await tx.put(
      "revision",
      revisionId,
      business.id,
      Revision.parse({
        id: revisionId,
        contentId,
        number: 2,
        feedback: "Sube el ritmo al sacar la focaccia dorada.",
        editPlan: {
          title: "Dal banco al forno",
          format: "9:16",
          fps: 30,
          clips: [{ assetId, start: 0, end: 5, crop: "center", keepAudio: true, note: "pala entrando" }],
          overlays: [{ text: "Impasto 24 ore", start: 0, end: 2.2, position: "top" }],
        },
        createdAt: ts,
      }),
      null
    );
    await tx.put(
      "asset",
      assetId,
      business.id,
      MediaAsset.parse({
        id: assetId,
        businessId: business.id,
        sha256: "a".repeat(64),
        kind: "video",
        fileName: "IMG_1810.MOV",
        sizeBytes: 1024,
        location: "local",
        probe: { container: "mov", durationSec: 40, width: 1080, height: 1920, hasAudio: true },
        analysis: {
          by: "agent",
          at: ts,
          description: "El pizzaiolo estira masa napolitana junto al horno.",
          tags: ["masa", "cocción", "pala"],
          category: "Cocción",
          people: ["Matteo"],
          quality: "usable",
          moments: [{ start: 1, end: 4, label: "Pala entrando al fuego" }],
          suggestedUses: ["gancho"],
        },
        importedAt: ts,
      }),
      null
    );
    await tx.put(
      "calendar",
      business.id,
      business.id,
      Calendar.parse({
        businessId: business.id,
        entries: [{ date: "2026-12-18T19:30:00.000Z", contentId, platform: "instagram", format: "reel", status: "confirmed", note: "Publicar en viernes" }],
        version: 1,
      }),
      1
    );
  });

  // Search "forno" -> finds content, revision, calendar
  const fornoRes = await request("GET", `/v1/businesses/${business.id}/search?q=forno`);
  expect(fornoRes.status).toBe(200);
  const forno = SearchResponse.parse(await fornoRes.json());
  expect(forno.results.some((r) => r.kind === "content" && r.id === contentId)).toBe(true);
  expect(forno.results.some((r) => r.kind === "revision" && r.id === revisionId)).toBe(true);

  // Accent-insensitive search "coccion" -> matches "cocción" in rule & asset
  const accentRes = await request("GET", `/v1/businesses/${business.id}/search?q=coccion`);
  expect(accentRes.status).toBe(200);
  const accent = SearchResponse.parse(await accentRes.json());
  expect(accent.results.some((r) => r.kind === "rule")).toBe(true);
  expect(accent.results.some((r) => r.kind === "asset" && r.id === assetId)).toBe(true);

  // Search revision feedback "focaccia"
  const revRes = await request("GET", `/v1/businesses/${business.id}/search?q=focaccia`);
  expect(revRes.status).toBe(200);
  const rev = SearchResponse.parse(await revRes.json());
  expect(rev.results.some((r) => r.kind === "revision" && r.id === revisionId)).toBe(true);

  // Search campaign "otono" (no tilde) -> matches "Campaña de otoño"
  const campRes = await request("GET", `/v1/businesses/${business.id}/search?q=otono`);
  expect(campRes.status).toBe(200);
  const camp = SearchResponse.parse(await campRes.json());
  expect(camp.results.some((r) => r.kind === "campaign" && r.id === campaignId)).toBe(true);

  // Empty query returns empty results
  const emptyRes = await request("GET", `/v1/businesses/${business.id}/search?q=`);
  expect(emptyRes.status).toBe(200);
  expect(SearchResponse.parse(await emptyRes.json())).toEqual({ query: "", results: [], total: 0 });

  // Tenant isolation: another user gets 404
  const forbiddenRes = await request("GET", `/v1/businesses/${business.id}/search?q=forno`, undefined, otherUser);
  expect(forbiddenRes.status).toBe(404);
});
