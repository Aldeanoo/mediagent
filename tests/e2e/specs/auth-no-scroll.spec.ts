import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "../fixtures/a11y.ts";

const authPort =
  process.env.E2E_AUTH2_PORT ||
  process.env.E2E_AUTH_PORT ||
  String(Number(process.env.E2E_PORT || 3105) + 2);
const authOrigin = process.env.E2E_AUTH_URL || `http://127.0.0.1:${authPort}`;
const screenshotDir = process.env.MOS_SCREENSHOT_DIR || "";
const screenshotPrefix = process.env.MOS_SCREENSHOT_PREFIX || "auth";

const VIEWPORTS = [
  { name: "1440x900", width: 1440, height: 900, mobile: false },
  { name: "1366x768", width: 1366, height: 768, mobile: false },
  { name: "1280x720", width: 1280, height: 720, mobile: false },
  { name: "390x844", width: 390, height: 844, mobile: true },
] as const;

const ROUTES = [
  { slug: "login", path: "/auth/login", heading: "Entra a tu estudio" },
  { slug: "register", path: "/auth/register", heading: "Crea tu cuenta" },
] as const;

async function measureViewportFit(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const authPage = document.querySelector<HTMLElement>(".auth-page");
    const header = document.querySelector<HTMLElement>(".auth-header");
    const formCol = document.querySelector<HTMLElement>(".auth-form-column");
    const visual = document.querySelector<HTMLElement>(".auth-visual");
    const visualImg = document.querySelector<HTMLImageElement>(".auth-visual img");
    const formColStyle = formCol ? getComputedStyle(formCol) : null;
    const visualStyle = visual ? getComputedStyle(visual) : null;
    const imgStyle = visualImg ? getComputedStyle(visualImg) : null;

    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      docScrollWidth: document.documentElement.scrollWidth,
      docScrollHeight: document.documentElement.scrollHeight,
      bodyScrollHeight: document.body.scrollHeight,
      authPageHeight: authPage ? Math.round(authPage.getBoundingClientRect().height) : 0,
      headerVisible: header ? getComputedStyle(header).display !== "none" && header.getBoundingClientRect().height > 0 : false,
      formColScrollHeight: formCol ? formCol.scrollHeight : 0,
      formColClientHeight: formCol ? formCol.clientHeight : 0,
      formColOverflowY: formColStyle?.overflowY ?? "",
      formColOverscrollY: formColStyle?.overscrollBehaviorY ?? "",
      visualVisible: visual ? visualStyle?.display !== "none" : false,
      visualBottom: visual ? Math.round(visual.getBoundingClientRect().bottom) : 0,
      visualImgFit: imgStyle?.objectFit ?? "",
      visualImgBottom: visualImg ? Math.round(visualImg.getBoundingClientRect().bottom) : 0,
    };
  });
}

test("login and register fit 100dvh with no page scroll across desktop and mobile viewports", async ({
  page,
  makeAxeBuilder,
}) => {
  if (screenshotDir) {
    mkdirSync(screenshotDir, { recursive: true });
  }

  for (const route of ROUTES) {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${authOrigin}${route.path}`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts?.ready);
      await expect(page.getByRole("heading", { name: route.heading, level: 1 })).toBeVisible();

      const metrics = await measureViewportFit(page);
      expect(metrics.docScrollHeight, `${route.path} @ ${vp.name} doc scrollHeight`).toBeLessThanOrEqual(
        metrics.innerHeight,
      );
      expect(metrics.bodyScrollHeight, `${route.path} @ ${vp.name} body scrollHeight`).toBeLessThanOrEqual(
        metrics.innerHeight,
      );
      expect(metrics.docScrollWidth, `${route.path} @ ${vp.name} horizontal overflow`).toBeLessThanOrEqual(
        metrics.innerWidth,
      );
      expect(Math.abs(metrics.authPageHeight - metrics.innerHeight)).toBeLessThanOrEqual(1);
      expect(metrics.headerVisible).toBe(true);

      if (vp.mobile) {
        expect(metrics.visualVisible, `${route.path} @ ${vp.name} visual hidden on mobile`).toBe(false);
        expect(
          metrics.formColScrollHeight,
          `${route.path} @ ${vp.name} mobile form fits without internal scroll`,
        ).toBeLessThanOrEqual(metrics.formColClientHeight + 1);
      } else {
        expect(metrics.visualVisible, `${route.path} @ ${vp.name} visual visible on desktop`).toBe(true);
        expect(metrics.visualBottom).toBeLessThanOrEqual(metrics.innerHeight);
        expect(metrics.visualImgFit).toBe("contain");
        expect(metrics.visualImgBottom).toBeLessThanOrEqual(metrics.visualBottom);
      }

      if (screenshotDir) {
        await page.screenshot({
          path: path.join(screenshotDir, `${screenshotPrefix}-${route.slug}-${vp.name}.png`),
        });
      }

      // Switch to magic link tab and verify no layout shift and no page scroll
      const headingBefore = await page.getByRole("heading", { level: 1 }).boundingBox();
      const emailBefore = await page.getByLabel("Correo electrónico").boundingBox();
      const magicTab = page.getByRole("button", { name: "Enlace mágico" });
      if (await magicTab.isVisible()) {
        await magicTab.click();
        await expect(page.getByRole("button", { name: "Enviar enlace mágico" })).toBeVisible();

        const headingAfter = await page.getByRole("heading", { level: 1 }).boundingBox();
        const emailAfter = await page.getByLabel("Correo electrónico").boundingBox();
        expect(Math.abs((headingAfter?.y ?? 0) - (headingBefore?.y ?? 0))).toBeLessThanOrEqual(1);
        expect(Math.abs((emailAfter?.y ?? 0) - (emailBefore?.y ?? 0))).toBeLessThanOrEqual(1);

        const magicMetrics = await measureViewportFit(page);
        expect(
          magicMetrics.docScrollHeight,
          `${route.path} magic_link @ ${vp.name}`,
        ).toBeLessThanOrEqual(magicMetrics.innerHeight);

        if (screenshotDir && route.slug === "login" && vp.name === "1280x720") {
          await page.screenshot({
            path: path.join(screenshotDir, `${screenshotPrefix}-login-magic-1280x720.png`),
          });
        }

        await page.getByRole("button", { name: "Contraseña" }).click();
      }

      // Expand "Más opciones" if present (e.g. 6 providers) and verify page never scrolls
      const moreSummary = page.locator(".auth-more summary");
      if ((await moreSummary.count()) > 0) {
        await moreSummary.click();
        const expandedMetrics = await measureViewportFit(page);
        expect(
          expandedMetrics.docScrollHeight,
          `${route.path} expanded providers @ ${vp.name}`,
        ).toBeLessThanOrEqual(expandedMetrics.innerHeight);

        if (screenshotDir && route.slug === "login" && vp.name === "1440x900") {
          await page.screenshot({
            path: path.join(screenshotDir, `${screenshotPrefix}-login-expanded-1440x900.png`),
          });
        }

        await moreSummary.click();
      }
    }
  }

  // Accessibility check at desktop and mobile
  for (const vp of [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[3]]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(`${authOrigin}/auth/login`, { waitUntil: "networkidle" });
    expect((await makeAxeBuilder().analyze()).violations).toEqual([]);
  }
});

test("error banner and short viewports keep page locked at 100dvh with internal form scroll", async ({
  page,
}) => {
  if (screenshotDir) {
    mkdirSync(screenshotDir, { recursive: true });
  }

  // Error banner on desktop 1280x720 must not cause document scroll
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${authOrigin}/auth/login?error=cancelled`, { waitUntil: "networkidle" });
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Cancelaste el acceso");
  const errorMetrics = await measureViewportFit(page);
  expect(errorMetrics.docScrollHeight).toBeLessThanOrEqual(errorMetrics.innerHeight);

  if (screenshotDir) {
    await page.screenshot({
      path: path.join(screenshotDir, `${screenshotPrefix}-login-error-1280x720.png`),
    });
  }

  // Short viewports (1280x640 and landscape phone 844x390): page never scrolls; form column scrolls internally
  for (const vp of [
    { name: "1280x640", width: 1280, height: 640 },
    { name: "844x390", width: 844, height: 390 },
  ]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(`${authOrigin}/auth/register`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts?.ready);

    const shortMetrics = await measureViewportFit(page);
    expect(shortMetrics.docScrollHeight, `short ${vp.name}`).toBeLessThanOrEqual(shortMetrics.innerHeight);
    expect(shortMetrics.formColOverflowY).toBe("auto");
    expect(shortMetrics.formColOverscrollY).toBe("contain");

    // Verify internal scrolling reaches the bottom legal link cleanly
    const legalLink = page.getByRole("link", { name: "política de privacidad" });
    await legalLink.scrollIntoViewIfNeeded();
    await expect(legalLink).toBeVisible();

    if (screenshotDir && vp.name === "1280x640") {
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-register-short-1280x640.png`),
      });
    }
  }
});
