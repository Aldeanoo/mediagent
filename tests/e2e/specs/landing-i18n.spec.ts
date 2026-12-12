import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/a11y.ts";

async function waitForJourneyAnimation(panel: Locator) {
  await panel.evaluate((element) => Promise.allSettled(element.getAnimations().map((animation) => animation.finished)));
}

test.describe("Bilingual public routes (ES/EN), SEO hreflang, and 4-step workflow", () => {
  test("language switcher preserves exact routes across landing, verticals, legal, and docs", async ({
    page,
    makeAxeBuilder,
  }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.getByRole("heading", { level: 1, name: /De tu cocina al reel final/ })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: /Del lote grabado al reel publicado/ })).toBeVisible();
    await waitForJourneyAnimation(page.getByRole("tabpanel"));
    expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

    // Switch to English via navbar switcher
    await page.getByRole("banner").getByRole("link", { name: "EN", exact: true }).click();
    await expect(page).toHaveURL(/\/en$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(
      page.getByRole("heading", { level: 1, name: /From your kitchen to the final reel/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: /From raw clips to published reel/ }),
    ).toBeVisible();
    await waitForJourneyAnimation(page.getByRole("tabpanel"));
    expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

    // Step through the new 4-step workflow in English
    const tablist = page.getByRole("tablist", {
      name: "Workflow from raw footage batch to published reel",
    });
    await expect(tablist.getByRole("tab")).toHaveCount(4);
    await tablist.getByRole("tab", { name: /Edit plan & QA/ }).click();
    await expect(page.getByRole("tabpanel").getByText(/QA 20\/21/)).toBeVisible();
    await tablist.getByRole("tab", { name: /Correction → rule/ }).click();
    await expect(page.getByRole("tabpanel").getByText(/Start with the pizza sliding into the oven/)).toBeVisible();
    await tablist.getByRole("tab", { name: /Publish & analytics/ }).click();
    await expect(page.getByRole("tabpanel").getByText(/Astro website \(ZIP\)/)).toBeVisible();

    // Navigate to an English non-real vertical via business selector and verify Illustrative example
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    await nav.getByText("What's your business?").click();
    await nav.getByRole("link", { name: "Auto shop" }).click();
    await expect(page).toHaveURL(/\/en\/for\/auto-shops$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByText("Illustrative example").first()).toBeVisible();
    expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

    // Switch back to Spanish via footer language switcher -> preserves the exact vertical!
    await page.getByRole("contentinfo").getByRole("link", { name: "Español", exact: true }).click();
    await expect(page).toHaveURL(/\/para\/talleres$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.getByText("Ejemplo ilustrativo").first()).toBeVisible();

    // Legal page round-trip preserving exact document
    await page
      .getByRole("contentinfo")
      .getByRole("navigation", { name: "Legal" })
      .getByRole("link", { name: "Privacidad", exact: true })
      .click();
    await expect(page).toHaveURL(/\/legal\/privacidad$/);
    await page.getByRole("banner").getByRole("link", { name: "EN", exact: true }).click();
    await expect(page).toHaveURL(/\/en\/legal\/privacy$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
    expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

    // Docs page round-trip
    await page.getByRole("contentinfo").getByRole("link", { name: "Documentation", exact: true }).click();
    await expect(page).toHaveURL(/\/en\/docs$/);
    await expect(page.getByRole("heading", { level: 1, name: "Documentation" })).toBeVisible();
    expect((await makeAxeBuilder().analyze()).violations).toEqual([]);
    await page.getByRole("banner").getByRole("link", { name: "ES", exact: true }).click();
    await expect(page).toHaveURL(/\/documentacion$/);
  });

  test("Accept-Language shows a non-redirecting language suggestion banner and remembers dismissal", async ({
    browser,
    baseURL,
  }) => {
    // Visitor preferring English lands on Spanish vertical -> HTTP 200 (no redirect) + English banner
    const enContext = await browser.newContext({
      baseURL,
      locale: "en-US",
    });
    const page = await enContext.newPage();
    const response = await page.goto("/para/pizzerias");
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/para\/pizzerias$/);
    const banner = page.getByRole("complementary", { name: "Language suggestion" });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole("link", { name: "Switch to English" })).toHaveAttribute(
      "href",
      "/en/for/pizzerias",
    );

    // Dismissing hides the banner and persists across reloads
    await banner.getByRole("button", { name: "Dismiss language suggestion" }).click();
    await expect(banner).toBeHidden();
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Language suggestion" })).toHaveCount(0);
    await enContext.close();

    // Visitor preferring Spanish lands on English vertical -> HTTP 200 (no redirect) + Spanish banner
    const esContext = await browser.newContext({
      baseURL,
      locale: "es-ES",
    });
    const esPage = await esContext.newPage();
    const esResponse = await esPage.goto("/en/for/pizzerias");
    expect(esResponse?.status()).toBe(200);
    await expect(esPage).toHaveURL(/\/en\/for\/pizzerias$/);
    const esBanner = esPage.getByRole("complementary", { name: "Sugerencia de idioma" });
    await expect(esBanner).toBeVisible();
    await expect(esBanner.getByRole("link", { name: "Ver en español" })).toHaveAttribute(
      "href",
      "/para/pizzerias",
    );
    await esContext.close();
  });

  test("hreflang, canonical, JSON-LD, OG images, and bilingual sitemap are consistent", async ({
    page,
    request,
    baseURL,
  }) => {
    await page.goto("/en/for/pizzerias");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/en\/for\/pizzerias$/);
    await expect(page.locator('link[rel="alternate"][hreflang="es"]')).toHaveAttribute(
      "href",
      /\/para\/pizzerias$/,
    );
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute(
      "href",
      /\/en\/for\/pizzerias$/,
    );
    await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute(
      "href",
      /\/para\/pizzerias$/,
    );

    const schema = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? "{}");
    expect(schema).toMatchObject({ "@type": "WebPage", inLanguage: "en" });

    const og = await request.get(`${baseURL}/en/for/pizzerias/opengraph-image`);
    expect(og.status()).toBe(200);
    expect(og.headers()["content-type"]).toBe("image/png");

    const sitemapRes = await request.get(`${baseURL}/sitemap.xml`);
    expect(sitemapRes.status()).toBe(200);
    const xml = await sitemapRes.text();
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(xml).toContain(`/en</loc>`);
    expect(xml).toContain(`/para/talleres</loc>`);
    expect(xml).toContain(`/en/for/auto-shops</loc>`);
    expect(xml).toContain(`/en/legal/privacy</loc>`);
    expect(xml).toContain('rel="alternate" hreflang="es"');
    expect(xml).toContain('rel="alternate" hreflang="en"');
    expect(xml).toContain('rel="alternate" hreflang="x-default"');
  });
});
