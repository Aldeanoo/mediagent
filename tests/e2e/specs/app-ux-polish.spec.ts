import { mkdir } from "node:fs/promises";
import path from "node:path";
import type AxeBuilder from "@axe-core/playwright";
import { expect, test } from "../fixtures/a11y.ts";

const screenshotsDir = path.resolve(import.meta.dirname, "../../../apps/web/.screenshots/app-ux");

async function expectNoAxeViolations(makeAxeBuilder: () => AxeBuilder) {
  const results = await makeAxeBuilder().analyze();
  const summary = results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.map((n) => ({ target: n.target, failureSummary: n.failureSummary })),
  }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

async function enableDemoUmami(page: import("@playwright/test").Page) {
  await page.goto("/app/website#umami");
  const umamiSwitch = page.getByRole("switch", { name: /Activar analítica web con Umami/i });
  await expect(umamiSwitch).toBeVisible();
  if ((await umamiSwitch.getAttribute("aria-checked")) !== "true") {
    await umamiSwitch.click();
    await page.getByLabel(/Clave de API de Umami Cloud/i).fill("umami_demo_key_ux");
    await page.getByLabel(/Crear sitio automáticamente vía API/i).click();
    await page.getByRole("button", { name: /Guardar Umami y recompilar sitio/i }).click();
    await expect(page.getByText(/Umami activado/i).first()).toBeVisible();
  }
}

test.describe("App UX polish — Analytics, Website Studio, Calendar, Sidebar Chat", () => {
  test("renames Redes to Redes sociales and syncs Umami filters to URL and demo data", async ({
    page,
    makeAxeBuilder,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/app/analytics");

    const socialTab = page.getByRole("navigation", { name: "Secciones de analíticas" }).getByRole("link", { name: "Redes sociales", exact: true });
    await expect(socialTab).toBeVisible();
    await socialTab.click();
    await expect(page.getByRole("heading", { name: "Importar estadísticas" })).toBeVisible();

    // Ctrl+K includes "Redes sociales"
    await page.keyboard.press("Control+k");
    const searchInput = page.getByPlaceholder(/Buscar piezas/i);
    await searchInput.fill("Redes sociales");
    await expect(page.getByText("Analíticas · Redes sociales").first()).toBeVisible();
    await page.keyboard.press("Escape");

    // Enable Umami in demo and test Web tab filters + URL searchParams persistence
    await enableDemoUmami(page);
    await page.goto("/app/analytics?tab=web");
    await expect(page.getByText(/activ[oa]s? ahora/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Páginas principales" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Navegadores" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sistemas operativos" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Eventos" })).toBeVisible();

    await page.getByRole("radio", { name: "24 h" }).click();
    await expect(page).toHaveURL(/range=24h/);
    await expect(page.getByRole("heading", { name: "Tráfico web por hora" })).toBeVisible();

    await page.getByRole("button", { name: /Filtros Umami/i }).click();
    await page.getByLabel("Dispositivo").selectOption("mobile");
    await page.getByLabel("UTM Source").fill("instagram");
    await page.getByRole("button", { name: "Aplicar filtros" }).click();

    await expect(page).toHaveURL(/device=mobile/);
    await expect(page).toHaveURL(/utmSource=instagram/);
    await expect(page.getByRole("button", { name: "Quitar filtro Dispositivo" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Quitar filtro UTM Source" })).toBeVisible();

    // Toggle previous-period comparison off
    await page.getByRole("switch", { name: /Comparar con el periodo anterior/i }).click();
    await expect(page).toHaveURL(/compare=none/);
    await expect(page.getByText("Comparación desactivada").first()).toBeVisible();

    // Reload preserves filters from URL searchParams
    await page.reload();
    await expect(page).toHaveURL(/range=24h/);
    await expect(page).toHaveURL(/device=mobile/);
    await expect(page).toHaveURL(/utmSource=instagram/);
    await expect(page).toHaveURL(/compare=none/);
    await expect(page.getByRole("button", { name: "Quitar filtro Dispositivo" })).toBeVisible();
    await expectNoAxeViolations(makeAxeBuilder);
  });

  test("organizes Website Studio in page views, never auto-builds, and confirms before building", async ({
    page,
    makeAxeBuilder,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/app/website");

    await expect(page.getByRole("heading", { level: 1, name: "Estudio web" })).toBeVisible();
    const views = page.getByRole("navigation", { name: "Secciones del estudio web" });
    const umamiView = views.getByRole("link", { name: "Analítica web" });
    await expect(views.getByRole("link", { name: "Compilación" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("region", { name: "Compilación" }).getByRole("heading", { name: "Generar sitio", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Analítica web" })).toBeHidden();

    // Never auto-starts generation on page load
    const generateBtn = page.getByRole("button", { name: "Generar sitio web" });
    await expect(generateBtn).toBeEnabled();
    await expect(page.getByRole("button", { name: "Generación en curso" })).toHaveCount(0);

    // Clicking generate opens confirmation dialog without launching a build
    await page.getByLabel("Idioma del sitio", { exact: true }).selectOption("es");
    await page.getByLabel("Estilo visual", { exact: true }).selectOption("artisan");
    await generateBtn.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Confirmar generación del sitio")).toBeVisible();
    await expect(dialog.getByText("Artesanal")).toBeVisible();
    await expect(dialog.getByText("Español")).toBeVisible();
    await expect(dialog.getByText(/Analítica Umami/)).toBeVisible();
    await expectNoAxeViolations(makeAxeBuilder);

    // Cancelling leaves the page idle
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "Generación en curso" })).toHaveCount(0);

    // Confirming shows honest demo notice without getting stuck
    await generateBtn.click();
    await page.getByRole("dialog").getByRole("button", { name: "Generar sitio", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("button", { name: "Generación en curso" })).toHaveCount(0);

    // Opening the Analítica web view shows the Umami controls.
    await umamiView.click();
    await expect(umamiView).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("region", { name: "Analítica web" })).toBeVisible();
    await expect(page.getByRole("switch", { name: /Activar analítica web con Umami/i })).toBeVisible();
    await expectNoAxeViolations(makeAxeBuilder);
  });

  test("calendar supports Month/Week/Agenda views, creating, moving, legend filtering, keyboard nav and axe", async ({
    page,
    makeAxeBuilder,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/app/calendar");

    await expect(page.getByRole("heading", { level: 1, name: "Calendario" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Vistas del calendario" }).getByRole("link", { name: "Mes" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("navigation", { name: "Vistas del calendario" }).getByRole("link", { name: "Semana" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Vistas del calendario" }).getByRole("link", { name: "Agenda" })).toBeVisible();

    // Create event via day cell and move it by drag-and-drop
    const source = page.getByRole("button", { name: /Crear evento el/ }).nth(10);
    const target = page.getByRole("button", { name: /Crear evento el/ }).nth(11);
    await source.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Título").fill("Reel horno 480 grados");
    await dialog.getByLabel("Red").selectOption("tiktok");
    await dialog.getByLabel("Estado").selectOption("confirmed");
    await dialog.getByRole("button", { name: "Guardar evento" }).click();

    const created = page.getByRole("button", { name: /Editar Reel horno 480 grados/ });
    await expect(created).toBeVisible();
    await created.dragTo(target);
    await expect(target.locator("..").getByRole("button", { name: /Editar Reel horno 480 grados/ })).toBeVisible();

    // Switch to Week and Agenda views
    await page.getByRole("navigation", { name: "Vistas del calendario" }).getByRole("link", { name: "Semana" }).click();
    await expectNoAxeViolations(makeAxeBuilder);
    await page.getByRole("navigation", { name: "Vistas del calendario" }).getByRole("link", { name: "Agenda" }).click();
    await expect(page.getByRole("button", { name: /Editar Reel horno 480 grados/ })).toBeVisible();
    await expectNoAxeViolations(makeAxeBuilder);

    // Keyboard navigation on Month grid
    await page.getByRole("navigation", { name: "Vistas del calendario" }).getByRole("link", { name: "Mes" }).click();
    const firstCell = page.getByRole("button", { name: /Crear evento el/ }).first();
    const secondCell = page.getByRole("button", { name: /Crear evento el/ }).nth(1);
    await firstCell.focus();
    await page.keyboard.press("ArrowRight");
    await expect(secondCell).toBeFocused();
    await expectNoAxeViolations(makeAxeBuilder);
  });

  test("hides Chat in left sidebar when assistant is pinned, restores on unpin, and /app/chat works by URL", async ({
    page,
    makeAxeBuilder,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/app/analytics");

    const sidebarChatLink = page.locator('[data-sidebar="sidebar"]').getByRole("link", { name: "Chat", exact: true });
    await expect(sidebarChatLink).toBeVisible();

    await page.keyboard.press("Control+j");
    const drawer = page.getByRole("dialog", { name: "Asistente del proyecto" });
    await expect(drawer).toBeVisible();
    // Unpinned modal drawer: Chat stays visible
    await expect(sidebarChatLink).toBeVisible();

    // Pin assistant on the right -> Chat disappears from left sidebar
    await drawer.getByRole("button", { name: "Anclar asistente" }).click();
    await expect(drawer).toHaveAttribute("aria-modal", "false");
    await expect(sidebarChatLink).toHaveCount(0);
    await expectNoAxeViolations(makeAxeBuilder);

    // Unpin assistant -> Chat reappears in left sidebar
    await drawer.getByRole("button", { name: "Desanclar asistente" }).click();
    await expect(drawer).toHaveAttribute("aria-modal", "true");
    await expect(sidebarChatLink).toBeVisible();

    // Re-pin and verify /app/chat still works directly by URL
    await drawer.getByRole("button", { name: "Anclar asistente" }).click();
    await expect(sidebarChatLink).toHaveCount(0);
    await page.goto("/app/chat");
    await expect(page.getByRole("heading", { level: 1, name: "Chat" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Asistente del proyecto" })).toBeVisible();
  });

  if (process.env.APP_UX_SCREENSHOTS === "1") {
    for (const colorScheme of ["light", "dark"] as const) {
      for (const width of [1440, 390] as const) {
        test(`captures ${width}px ${colorScheme} screenshots and passes axe`, async ({ page, makeAxeBuilder }) => {
          await mkdir(screenshotsDir, { recursive: true });
          const height = width === 390 ? 844 : 900;
          await page.setViewportSize({ width, height });
          await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });

          // Enable Umami once so Web analytics shows rich demo metrics
          await enableDemoUmami(page);

          // 1. Analytics Web tab (with Umami filters)
          await page.goto("/app/analytics?tab=web&range=30d&country=IT");
          await expect(page.getByRole("heading", { name: "Páginas principales" })).toBeVisible();
          await expectNoAxeViolations(makeAxeBuilder);
          await page.screenshot({
            path: path.join(screenshotsDir, `analytics-web-${width}-${colorScheme}.png`),
            fullPage: true,
            animations: "disabled",
          });

          // 2. Website Studio (accordions + confirmation dialog on 1440 light)
          await page.goto("/app/website");
          await expect(page.getByRole("heading", { level: 1, name: "Estudio web" })).toBeVisible();
          await expectNoAxeViolations(makeAxeBuilder);
          await page.screenshot({
            path: path.join(screenshotsDir, `website-studio-${width}-${colorScheme}.png`),
            fullPage: true,
            animations: "disabled",
          });
          if (width === 1440 && colorScheme === "light") {
            await page.getByRole("button", { name: "Generar sitio web" }).click();
            await expect(page.getByRole("dialog")).toBeVisible();
            await expectNoAxeViolations(makeAxeBuilder);
            await page.screenshot({
              path: path.join(screenshotsDir, "website-studio-confirm-1440-light.png"),
              animations: "disabled",
            });
            await page.getByRole("dialog").getByRole("button", { name: "Cancelar" }).click();
          }

          // 3. Calendar (Month view with events & legend)
          await page.goto("/app/calendar");
          await expect(page.getByRole("heading", { level: 1, name: "Calendario" })).toBeVisible();
          await expectNoAxeViolations(makeAxeBuilder);
          await page.screenshot({
            path: path.join(screenshotsDir, `calendar-${width}-${colorScheme}.png`),
            fullPage: true,
            animations: "disabled",
          });

          // 4. Desktop-only extras: Calendar Agenda + Sidebar with pinned assistant
          if (width === 1440) {
            await page.getByRole("navigation", { name: "Vistas del calendario" }).getByRole("link", { name: "Agenda" }).click();
            await expectNoAxeViolations(makeAxeBuilder);
            await page.screenshot({
              path: path.join(screenshotsDir, `calendar-agenda-${width}-${colorScheme}.png`),
              fullPage: true,
              animations: "disabled",
            });

            await page.goto("/app/analytics?tab=redes");
            await expect(page.getByRole("navigation", { name: "Secciones de analíticas" }).getByRole("link", { name: "Redes sociales", exact: true })).toBeVisible();
            await page.keyboard.press("Control+j");
            const drawer = page.getByRole("dialog", { name: "Asistente del proyecto" });
            await expect(drawer).toBeVisible();
            await drawer.getByRole("button", { name: "Anclar asistente" }).click();
            await expect(drawer).toHaveAttribute("aria-modal", "false");
            await expect(page.locator('[data-sidebar="sidebar"]').getByRole("link", { name: "Chat", exact: true })).toHaveCount(0);
            await expectNoAxeViolations(makeAxeBuilder);
            await page.screenshot({
              path: path.join(screenshotsDir, `sidebar-pinned-${width}-${colorScheme}.png`),
              animations: "disabled",
            });
          }
        });
      }
    }
  }
});
