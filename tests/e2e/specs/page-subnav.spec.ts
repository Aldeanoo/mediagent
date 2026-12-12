import { expect, test } from "@playwright/test";

const consoleViews = [
  { path: "/app", tabs: ["campaigns", "activity", "notifications"] },
  { path: "/app/studio", tabs: ["campaigns", "inventory", "styles"] },
  { path: "/app/studio/cnt_01M9HVSFDJ713KNY193AW061VN", tabs: ["review", "qa", "style", "rules", "storyboard", "plan"] },
  { path: "/app/settings", tabs: ["profile", "brand", "preferences", "appearance", "devices", "extension", "repo", "compute", "account"] },
  { path: "/app/rules", tabs: ["all", "onboarding", "learned", "video", "copy"] },
  { path: "/app/calendar", tabs: ["month", "week", "agenda"] },
  { path: "/app/website", tabs: ["build", "umami"] },
  { path: "/app/analytics", tabs: ["resumen", "redes", "web"] },
];

for (const { path, tabs } of consoleViews) {
  test(`${path} switches views with keyboard, focus, history and reload`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${path}?tab=unknown&qa=kept`);
    const bar = page.locator('[data-slot="page-subnav"]');
    const links = bar.getByRole("navigation").getByRole("link");
    const active = bar.locator('[aria-current="page"]');
    const panel = page.locator("main section[tabindex='-1'][aria-label]:visible");
    await expect(links).toHaveCount(tabs.length);
    await expect(active).toHaveAttribute("href", `?tab=${tabs[0]}&qa=kept`);

    await links.first().focus();
    for (let index = 1; index < tabs.length; index += 1) {
      await page.keyboard.press("Tab");
      await expect(links.nth(index)).toBeFocused();
    }
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`${path}?tab=${tabs.at(-1)}&qa=kept`);
    await expect(active).toHaveAttribute("href", `?tab=${tabs.at(-1)}&qa=kept`);
    await expect(panel).toBeFocused();
    await expect.poll(() => active.evaluate((link) => {
      const area = link.closest("nav")!.getBoundingClientRect();
      const bounds = link.getBoundingClientRect();
      return bounds.left >= area.left - 1 && bounds.right <= area.right + 1;
    })).toBe(true);

    await page.goBack();
    await expect(page).toHaveURL(`${path}?tab=unknown&qa=kept`);
    await expect(active).toHaveAttribute("href", `?tab=${tabs[0]}&qa=kept`);
    await expect(panel).toBeFocused();
    await page.goForward();
    await expect(active).toHaveAttribute("href", `?tab=${tabs.at(-1)}&qa=kept`);
    await expect(panel).toBeFocused();
    await page.reload();
    await expect(active).toHaveAttribute("href", `?tab=${tabs.at(-1)}&qa=kept`);
    await expect(panel).toBeVisible();
  });
}

test("the rules bar stays below the shell header while scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/rules");
  const bar = page.locator('[data-slot="page-subnav"]');
  await expect(bar).toBeVisible();
  await page.evaluate(() => window.scrollBy(0, 500));
  await expect.poll(() => bar.evaluate((node) => node.getBoundingClientRect().top)).toBe(56);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

test("legacy rule links open the dialog and preserve the rules view", async ({ page }) => {
  await page.goto("/app/rules?tab=learned&qa=kept#new-rule-text");
  const dialog = page.getByRole("dialog", { name: "Añadir regla manual" });
  await expect(dialog.getByLabel("Indicación")).toBeFocused();
  await expect(page).toHaveURL("/app/rules?tab=learned&qa=kept&new=1");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Nueva regla" })).toBeFocused();
  await expect(page).toHaveURL("/app/rules?tab=learned&qa=kept");
});

test("legacy inventory links reveal the requested asset", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const asset = "ast_01M9HV2CZZ9SZN72Q6FEWFAE4A";
  await page.goto(`/app/studio?tab=inventory&asset=${asset}`);
  const result = page.locator(`[data-linked-asset="${asset}"]`);
  await expect(result).toBeInViewport();
  await expect.poll(() => result.evaluate((card) => {
    const barBottom = document.querySelector('[data-slot="page-subnav"]')!.getBoundingClientRect().bottom;
    const top = card.getBoundingClientRect().top;
    return top >= barBottom - 1 && top < window.innerHeight;
  })).toBe(true);
  await expect(page.getByRole("navigation", { name: "Secciones del estudio" }).getByRole("link", { name: /^Inventario/ })).toHaveAttribute("aria-current", "page");
});

test("legacy Umami links land below the sticky navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/website?qa=kept#umami");
  const bar = page.locator('[data-slot="page-subnav"]');
  await expect(bar.getByRole("link", { name: "Analítica web" })).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveURL("/app/website?qa=kept&tab=umami#umami");
  await expect.poll(() => page.locator("#umami").evaluate((anchor) => {
    const header = document.querySelector("header:has([aria-label='Alternar barra lateral'])")!;
    const bar = document.querySelector('[data-slot="page-subnav"]')!.getBoundingClientRect();
    const headerBounds = header.getBoundingClientRect();
    const top = anchor.getBoundingClientRect().top;
    return {
      anchorBelowBar: top >= bar.bottom - 1 && top <= bar.bottom + 20,
      headerPinned: Math.abs(headerBounds.top) < 1 && bar.top >= headerBounds.bottom - 1,
      scrolledToAnchor: header.parentElement!.scrollTop > 0,
    };
  })).toEqual({ anchorBelowBar: true, headerPinned: true, scrolledToAnchor: true });
});

test("the Panel still links to editorial memory and shows sync status", async ({ page }) => {
  await page.goto("/app");
  await expect(page.getByLabel("Sincronía: Demostración")).toBeVisible();
  await page.getByRole("link", { name: "Revisar o añadir reglas" }).click();
  await expect(page).toHaveURL("/app/rules");
  await expect(page.getByRole("button", { name: "Nueva regla" })).toBeVisible();
});

test("the demo account email fits at 390px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/app/settings?tab=account");
  const email = page.getByText("demo@fuocolento.example", { exact: true });
  await expect(email).toBeVisible();
  await expect.poll(() => email.evaluate(async (element) => {
    await document.fonts.ready;
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getClientRects().length;
  })).toBe(1);
});

test("back and forward restore Chat and the previous page view", async ({ page }) => {
  await page.goto("/app/analytics?tab=web");
  const chat = page.locator('[data-sidebar="sidebar"]').getByRole("link", { name: "Chat", exact: true });
  const heading = page.getByRole("heading", { name: "Chat", level: 1 });
  const webAnalytics = page.getByRole("navigation", { name: "Secciones de analíticas" })
    .getByRole("link", { name: "Web", exact: true });

  await expect(webAnalytics).toHaveAttribute("aria-current", "page");
  await chat.click();
  await expect(page).toHaveURL("/app/chat");
  await expect(heading).toBeVisible();
  await expect(chat).toHaveAttribute("aria-current", "page");

  await page.goBack();
  await expect(page).toHaveURL("/app/analytics?tab=web");
  await expect(webAnalytics).toHaveAttribute("aria-current", "page");

  await page.goForward();
  await expect(page).toHaveURL("/app/chat");
  await expect(heading).toBeVisible();
  await expect(page.getByRole("heading", { name: "Asistente del proyecto" })).toBeVisible();
  await expect(chat).toHaveAttribute("aria-current", "page");
});
