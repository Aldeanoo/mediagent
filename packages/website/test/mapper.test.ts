import { describe, expect, it } from "vitest";
import { Brand, Business, ContentItem, Preferences, Revision, newId } from "@mos/schemas";
import {
  buildMonogram,
  buildSiteModel,
  cleanPhoneForLinks,
  normalizeSocialUrl,
  parseOfferingItems,
} from "../src/mapper.ts";
import { selectContentsInUse } from "../src/media.ts";

const NOW = "2026-12-11T05:00:00.000Z";

function makeFuocoFixtures() {
  const businessId = newId("business");
  const business = Business.parse({
    id: businessId,
    slug: "fuoco-lento",
    name: "Pizzeria Fuoco Lento",
    isExample: true,
    sector: "Pizzería napolitana con horno de leña",
    offering:
      "Pizza napolitana de masa madre con 24 h de fermentación, pizzas del mes de temporada, focaccia y encargos para eventos",
    audience: "Familias y grupos de amigos de la zona; reservas de cumpleaños y cenas de empresa",
    location: { city: "Borgo Lieto (ficticio)", region: "Lombardía", country: "Italia" },
    languages: { ui: "es", content: "it" },
    goals: [
      "Llenar las mesas de martes a jueves",
      "Más encargos para eventos y cumpleaños",
      "Dar a conocer la pizza del mes cada mes",
    ],
    channels: ["instagram", "tiktok", "facebook", "website"],
    contact: {
      phone: "+39 000 000 0000 (ejemplo)",
      website: "fuocolento.example",
      social: { instagram: "@fuocolento.example" },
    },
    pending: ["contact.hours"],
    createdAt: NOW,
    updatedAt: NOW,
  });

  const brand = Brand.parse({
    businessId,
    tone: "Cercano, artesano y con humor; el pizzaiolo habla como en su cocina",
    colors: ["#B3261E", "#F4E9D8", "#2E2A24"],
    fonts: { heading: "Fraunces", body: "Nunito", subtitles: "Nunito" },
    protagonists: [{ name: "El pizzaiolo", role: "Maestro pizzero y voz de la casa", mustAppear: true }],
  });

  const preferences = Preferences.parse({ businessId });
  return { business, brand, preferences };
}

describe("data mapping", () => {
  it("parses offerings cleanly without inventing prices", () => {
    const items = parseOfferingItems(
      "Pizza napolitana de masa madre con 24 h de fermentación, pizzas del mes de temporada, focaccia y encargos para eventos",
    );
    expect(items.map((i) => i.name)).toEqual([
      "Pizza napolitana de masa madre con 24 h de fermentación",
      "Pizzas del mes de temporada",
      "Focaccia",
      "Encargos para eventos",
    ]);
    expect(items.every((i) => i.pricePending && i.price === undefined)).toBe(true);
  });

  it("maps Fuoco Lento with example badges, pending hours, LocalBusiness JSON-LD, and gated Umami", () => {
    const { business, brand, preferences } = makeFuocoFixtures();
    const model = buildSiteModel({
      business,
      brand,
      preferences,
      media: {
        ogImageSrc: "/media/og-image.jpg",
        galleryItems: [],
        usingPlaceholders: true,
        warnings: ["No contents in use found"],
      },
      env: {},
    });

    expect(model.monogram).toBe("FL");
    expect(model.isExample).toBe(true);
    expect(model.visit.isExample).toBe(true);
    expect(model.locale).toBe("it");
    expect(model.visit.exampleBadge).toBe("Dati di esempio");
    expect(model.visit.hoursPending).toBe(true);
    expect(model.visit.hours).toBeUndefined();
    expect(model.menu.isPending).toBe(false);
    expect(model.menu.pricesPending).toBe(true);
    expect(model.menu.items).toHaveLength(4);
    expect(model.craft.protagonists).toEqual([
      { name: "El pizzaiolo", role: "Maestro pizzero y voz de la casa" },
    ]);

    // SEO & JSON-LD
    expect(model.seo.title).toContain("Pizzeria Fuoco Lento");
    expect(model.seo.ogImage).toBe("/media/og-image.jpg");
    expect(model.seo.jsonLd["@context"]).toBe("https://schema.org");
    expect(model.seo.canonicalUrl).toBeUndefined();
    expect(model.seo.jsonLd["@type"]).toBe("Restaurant");
    expect(model.seo.jsonLd.openingHours).toBeUndefined();

    // Umami omitted when env var is absent
    expect(model.analytics.umamiWebsiteId).toBeUndefined();
    expect(model.analytics.umamiScriptUrl).toBeUndefined();

    // CTA actions built from phone & social
    expect(model.visit.ctaActions.some((a) => a.id === "whatsapp" && a.isExample)).toBe(true);
    expect(model.visit.ctaActions.some((a) => a.id === "call" && a.href === "tel:+390000000000")).toBe(true);
    expect(model.visit.ctaActions.some((a) => a.id === "instagram" && a.href === "https://instagram.com/fuocolento.example")).toBe(true);
  });

  it("enables Umami snippet only when env var with site id exists", () => {
    const { business, brand, preferences } = makeFuocoFixtures();
    const model = buildSiteModel({
      business,
      brand,
      preferences,
      media: { ogImageSrc: "/media/og-image.jpg", galleryItems: [], usingPlaceholders: false, warnings: [] },
      env: { UMAMI_WEBSITE_ID: "site-abc-123", UMAMI_SCRIPT_URL: "https://analytics.example/script.js" },
    });

    expect(model.analytics.umamiWebsiteId).toBe("site-abc-123");
    expect(model.analytics.umamiScriptUrl).toBe("https://analytics.example/script.js");
  });

  it("uses a clean deployment base and safe public links with localized copy", () => {
    const { business, brand, preferences } = makeFuocoFixtures();
    const model = buildSiteModel({
      business: Business.parse({
        ...business,
        isExample: false,
        contact: {
          ...business.contact,
          social: {
            instagram: "https://user:pass@instagram.example/profile",
            youtube: "javascript:alert(1)",
            tiktok: "@fuocolento",
          },
        },
      }),
      brand,
      preferences,
      media: { ogImageSrc: "media/og-image.jpg", logoSrc: "media/logo.png", galleryItems: [], usingPlaceholders: false, warnings: [] },
      options: {
        locale: "en",
        siteUrl: "https://example.test/restaurant?source=test#menu",
        websiteSettings: { reservationUrl: "https://booking.test/reserve?table=2#slot" },
        umamiWebsiteId: "test-id",
        umamiScriptUrl: "https://user:pass@analytics.test/script.js",
      },
    });
    expect(model.seo.canonicalUrl).toBe("https://example.test/restaurant/");
    expect(model.seo.ogImage).toBe("https://example.test/restaurant/media/og-image.jpg");
    expect(model.seo.jsonLd.image).toBe(model.seo.ogImage);
    expect(model.seo.title).toContain(" in Borgo Lieto");
    expect(model.logoAlt).toBe("Pizzeria Fuoco Lento logo");
    expect(model.visit.ctaActions[0]?.href).toBe("https://booking.test/reserve?table=2#slot");
    const whatsapp = model.visit.ctaActions.find((action) => action.id === "whatsapp")!;
    expect(new URL(whatsapp.href).searchParams.get("text")).toBe("Hi Pizzeria Fuoco Lento, I'd like to book or check availability.");
    expect(model.visit.socialLinks.map((link) => link.href)).toEqual(["https://tiktok.com/@fuocolento"]);
    expect(model.analytics.umamiWebsiteId).toBeUndefined();
  });

  it("marks menu as pending when offering is missing", () => {
    const { business, brand, preferences } = makeFuocoFixtures();
    const noOffering = Business.parse({ ...business, offering: undefined, pending: ["offering", "contact.hours"] });
    const model = buildSiteModel({
      business: noOffering,
      brand,
      preferences,
      media: { ogImageSrc: "/media/og-image.jpg", galleryItems: [], usingPlaceholders: false, warnings: [] },
      env: {},
    });

    expect(model.menu.isPending).toBe(true);
    expect(model.menu.items).toHaveLength(0);
    expect(model.menu.pendingNote).toBeTruthy();
  });

  it("uses structured settings for the menu, reservation and WhatsApp", () => {
    const { business, brand, preferences } = makeFuocoFixtures();
    const model = buildSiteModel({
      business: Business.parse({ ...business, website: { locale: "it" } }),
      brand,
      preferences: Preferences.parse({ ...preferences, website: {
        reservationUrl: "https://fuocolento.example/reserva",
        whatsappPhone: "+39 123 456 7890",
        menu: [{ name: "Focaccia" }, { name: "Margherita", featured: true, price: "€10" }],
      } }),
      media: { ogImageSrc: "/media/og-image.jpg", galleryItems: [], usingPlaceholders: false, warnings: [] },
      env: {},
    });

    expect(model.locale).toBe("it");
    expect(model.menu.items.map(({ name, pricePending }) => [name, pricePending])).toEqual([
      ["Margherita", false], ["Focaccia", true],
    ]);
    expect(model.visit.ctaActions[0]).toMatchObject({ id: "reserve", kind: "primary", href: "https://fuocolento.example/reserva" });
    expect(model.visit.ctaActions.find(({ id }) => id === "whatsapp")?.href).toMatch(/^https:\/\/wa\.me\/391234567890\?/);
  });

  it("cleans phone numbers, social handles, and monograms", () => {
    expect(buildMonogram("Pizzeria Fuoco Lento")).toBe("FL");
    expect(buildMonogram("Atelier")).toBe("AT");
    expect(cleanPhoneForLinks("+39 000 000 0000 (ejemplo)")).toEqual({
      telHref: "tel:+390000000000",
      waDigits: "390000000000",
      looksExample: true,
    });
    expect(normalizeSocialUrl("instagram", "@fuocolento.example")).toEqual({
      network: "Instagram",
      handle: "@fuocolento.example",
      href: "https://instagram.com/fuocolento.example",
    });
  });

  it("ranks reels in use with HQ files ahead of photos and skips contents without a version in use", () => {
    const businessId = newId("business");
    const campaignId = newId("campaign");
    const revPhotoId = newId("revision");
    const revReelId = newId("revision");
    const revDraftId = newId("revision");

    const photo = ContentItem.parse({
      id: newId("content"),
      businessId,
      campaignId,
      kind: "photo",
      title: "Foto horno",
      status: "draft",
      inUseRevisionId: revPhotoId,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const reel = ContentItem.parse({
      id: newId("content"),
      businessId,
      campaignId,
      kind: "reel",
      title: "Reel masa 24h",
      platforms: ["instagram", "website"],
      status: "rendering",
      inUseRevisionId: revReelId,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const draft = ContentItem.parse({
      id: newId("content"),
      businessId,
      campaignId,
      kind: "reel",
      title: "Versión sin usar",
      status: "ready",
      currentRevisionId: revDraftId,
      pendingUseRevisionId: revDraftId,
      createdAt: NOW,
      updatedAt: NOW,
    });

    const sha = "a".repeat(64);
    const revisionsByContent: Record<string, Revision[]> = {
      [photo.id]: [Revision.parse({ id: revPhotoId, contentId: photo.id, number: 1, createdAt: NOW })],
      [reel.id]: [
        Revision.parse({
          id: revReelId,
          contentId: reel.id,
          number: 1,
          posterPath: "campaigns/c/poster.jpg",
          final: {
            id: newId("deliverable"),
            revisionId: revReelId,
            kind: "final",
            path: "campaigns/c/final.mp4",
            width: 1080,
            height: 1920,
            sizeBytes: 1_500_000,
            sha256: sha,
            createdAt: NOW,
          },
          createdAt: NOW,
        }),
      ],
      [draft.id]: [Revision.parse({ id: revDraftId, contentId: draft.id, number: 1, createdAt: NOW })],
    };

    const selected = selectContentsInUse([draft, photo, reel], revisionsByContent);
    expect(selected.map((x) => x.content.id)).toEqual([reel.id, photo.id]);
  });

  it("produces concise SEO titles, complete OG metadata, and @graph JSON-LD without inventing prices or ratings", () => {
    const { business, brand, preferences } = makeFuocoFixtures();
    const model = buildSiteModel({
      business,
      brand,
      preferences,
      media: {
        ogImageSrc: "media/og-image.jpg",
        galleryItems: [],
        usingPlaceholders: false,
        warnings: [],
      },
      options: { siteUrl: "https://fuocolento.example" },
    });

    expect(model.seo.title.length).toBeLessThanOrEqual(60);
    expect(model.seo.title).not.toContain("(ficticio)");
    expect(model.seo.title).not.toContain("—");
    expect(model.seo.description.length).toBeLessThanOrEqual(160);
    expect(model.seo.description).not.toMatch(/\s(?:y|e|o|de|and|or)\.$/i);
    expect(model.seo.ogSiteName).toBe("Pizzeria Fuoco Lento");
    expect(model.seo.ogImageWidth).toBe(1200);
    expect(model.seo.ogImageHeight).toBe(630);
    expect(model.seo.ogImageAlt).toContain("Pizzeria Fuoco Lento");
    expect(model.seo.sitemapUrl).toBe("https://fuocolento.example/sitemap.xml");

    // Business JSON-LD: example notice, ISO country, menu items without invented offers/ratings
    expect(model.seo.jsonLd.disambiguatingDescription).toBe("Sito dimostrativo generato con dati di esempio");
    expect(model.seo.jsonLd.servesCuisine).toBe("Napoletana");
    expect((model.seo.jsonLd.address as Record<string, string>).addressCountry).toBe("IT");
    expect(model.seo.jsonLd.priceRange).toBeUndefined();
    expect(model.seo.jsonLd.aggregateRating).toBeUndefined();
    expect(model.seo.jsonLd.review).toBeUndefined();

    const menu = model.seo.jsonLd.hasMenu as { hasMenuSection: Array<{ hasMenuItem: Array<Record<string, unknown>> }> };
    expect(menu.hasMenuSection[0]!.hasMenuItem).toHaveLength(4);
    expect(menu.hasMenuSection[0]!.hasMenuItem.every((item) => item.offers === undefined)).toBe(true);

    // @graph contains Restaurant + WebSite (no retired SearchAction)
    const graph = (model.seo.jsonLdGraph as { "@graph": Array<Record<string, unknown>> })["@graph"];
    expect(graph.map((node) => node["@type"])).toEqual(["Restaurant", "WebSite"]);
    expect(graph[1]!.potentialAction).toBeUndefined();
  });

  it("includes ReserveAction and MenuItem offers only when explicit prices and reservationUrl are provided", () => {
    const { business, brand, preferences } = makeFuocoFixtures();
    const model = buildSiteModel({
      business: Business.parse({ ...business, isExample: false }),
      brand,
      preferences: Preferences.parse({
        ...preferences,
        website: {
          reservationUrl: "https://fuocolento.example/reservar",
          menu: [
            { name: "Margherita", price: "€10", featured: true },
            { name: "Focaccia" },
          ],
        },
      }),
      media: { ogImageSrc: "media/og-image.jpg", galleryItems: [], usingPlaceholders: false, warnings: [] },
      options: { siteUrl: "https://fuocolento.example" },
    });

    expect(model.seo.jsonLd.disambiguatingDescription).toBeUndefined();
    expect(model.seo.jsonLd.potentialAction).toMatchObject({
      "@type": "ReserveAction",
      target: { "@type": "EntryPoint", urlTemplate: "https://fuocolento.example/reservar" },
    });
    const menu = model.seo.jsonLd.hasMenu as { hasMenuSection: Array<{ hasMenuItem: Array<Record<string, unknown>> }> };
    expect(menu.hasMenuSection[0]!.hasMenuItem[0]!.offers).toBeDefined();
    expect(menu.hasMenuSection[0]!.hasMenuItem[1]!.offers).toBeUndefined();
  });
});
