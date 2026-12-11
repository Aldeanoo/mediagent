import { resolve } from "node:path";
import type { Locator } from "@playwright/test";
import type AxeBuilder from "@axe-core/playwright";
import { expect, test } from "../fixtures/a11y.ts";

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

test.describe("Social analytics, CSV import, and the Umami website studio (demo mode)", () => {
  for (const width of [1440, 390]) {
    test(`imports reports, pairs an extension and manages competitors at ${width}px`, async ({ page, makeAxeBuilder }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      const shot = async (name: string, focus?: Locator) => {
        if (process.env.ANALYTICS_SCREENSHOTS !== "1") return;
        const path = resolve("../../apps/web/.screenshots/analytics-import", width + "-" + name + ".png");
        if (name === "redes") {
          const viewport = page.viewportSize()!;
          await page.setViewportSize({ width, height: 2500 });
          const panel = await page.locator("#respaldo-publico").boundingBox();
          await page.screenshot({ path, clip: { x: 0, y: 0, width, height: Math.ceil(panel!.y + panel!.height + 24) }, animations: "disabled" });
          await page.setViewportSize(viewport);
        } else {
          const viewport = page.viewportSize()!;
          if (width === 390 && name === "competencia") await page.setViewportSize({ width, height: 1250 });
          await focus?.evaluate((element, block) => element.scrollIntoView({ block }), name === "competencia" ? "start" as const : "center" as const);
          await page.screenshot({ path, animations: "disabled" });
          if (width === 390 && name === "competencia") await page.setViewportSize(viewport);
        }
      };
      await page.goto("/app/analytics?tab=redes");
      await expect(page.getByText("Modo demostración · datos etiquetados como Ejemplo")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Importar estadísticas" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Extensión para Chrome/Edge" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Sincronizar ahora" })).toBeVisible();
      await expect(page.getByText("Extensión no detectada en este navegador")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Respaldo automático público" })).toBeVisible();
      await expectNoAxeViolations(makeAxeBuilder);
      await shot("redes");

      await page.locator("#red-youtube summary").click();
      await expect(page.getByRole("link", { name: "Abrir YouTube Studio" })).toHaveAttribute("href", "https://studio.youtube.com/");
      await shot("guia", page.locator("#red-youtube"));
      await page.getByLabel("Seleccionar archivos").setInputFiles({
        name: "TikTok Studio.csv", mimeType: "text/csv",
        buffer: Buffer.from("Video title,Post time,Video views,Likes,Comments,Shares,Watched full video\nMasa madre 48h en vivo,2026-12-09 18:00,8420,690,44,82,46.5%"),
      });
      await expect(page.getByRole("heading", { name: "Resumen de importación" })).toBeVisible();
      await expect(page.getByText("TikTok · 1 fila · 1 publicación")).toBeVisible();
      await expectNoAxeViolations(makeAxeBuilder);
      await shot("resumen", page.getByRole("heading", { name: "Resumen de importación" }));
      await page.getByRole("button", { name: "Confirmar importación" }).click();
      await expect(page.getByText("Estadísticas importadas")).toBeVisible();
      await expect(page.getByText("Masa madre 48h en vivo")).toBeVisible();

      await page.getByRole("button", { name: "Añadir competidor" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Nombre").fill("Forno Vecchio");
      await dialog.getByLabel("Instagram").fill("@fornovecchio");
      await expect(dialog).toHaveCSS("opacity", "1");
      await expectNoAxeViolations(makeAxeBuilder);
      await dialog.getByRole("button", { name: "Guardar competidor" }).click();
      await expect(page.getByText("Forno Vecchio", { exact: true })).toBeVisible();
      await shot("competencia", page.locator("#competencia"));

      await page.getByRole("link", { name: "Configuración de la extensión" }).click();
      await expect(page.getByRole("heading", { name: "Extensión del navegador" })).toBeVisible();
      await expect(page.getByText("Extensión no detectada en este navegador")).toBeVisible();
      await expect(page.getByText("boaceooedcmicgcmfklgcomgafdhddbc")).toBeVisible();
      await page.getByRole("button", { name: "Generar código" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Código de ejemplo" })).toContainText(/[A-Z0-9]{8}/);
      await expectNoAxeViolations(makeAxeBuilder);
      await shot("configuracion", page.locator("#extension-navegador"));
    });
  }

  test("activates Umami Cloud in the website studio, renders Web tab stats, and passes axe", async ({
    page,
    makeAxeBuilder,
  }) => {
    // First check disconnected honest state on Web tab
    await page.goto("/app/analytics?tab=web");
    await expect(page.getByText("Analítica web (Umami) sin conectar")).toBeVisible();
    await expectNoAxeViolations(makeAxeBuilder);

    // Navigate to Estudio web via CTA
    await page
      .getByRole("link", { name: /Configurar Umami en el estudio web/i })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Estudio web" }),
    ).toBeVisible();
    await expect(page.getByText("Analítica web (Umami)")).toBeVisible();

    // Enable Umami Cloud with auto-create website
    const umamiSwitch = page.getByRole("switch", {
      name: /Activar analítica web con Umami/i,
    });
    await umamiSwitch.click();
    await expect(umamiSwitch).toHaveAttribute("aria-checked", "true");
    await page.getByLabel(/Clave de API de Umami Cloud/i).fill("umami_demo_key_free");
    await page
      .getByLabel(/Crear sitio automáticamente vía API/i)
      .click();
    await page.getByRole("button", { name: /Guardar Umami y recompilar sitio/i }).click();

    await expect(page.getByText(/Umami activado/i).first()).toBeVisible();
    await expect(page.locator("code", { hasText: "https://cloud.umami.is/script.js" })).toBeVisible();
    await expectNoAxeViolations(makeAxeBuilder);

    // Go to Web tab in Analytics and verify Umami metrics render
    await page.getByRole("link", { name: "Ver analítica web" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Analíticas e informes" }),
    ).toBeVisible();
    await expect(page.getByText("Tráfico web diario")).toBeVisible();
    await expect(page.getByText("Páginas principales")).toBeVisible();
    await expect(page.getByText("Referentes")).toBeVisible();
    await expect(page.getByText("Países")).toBeVisible();
    await expect(page.getByText("Dispositivos")).toBeVisible();
    await expect(page.getByText("Italia")).toBeVisible();
    await expect(page.getByText("Móvil", { exact: true })).toBeVisible();
    await expectNoAxeViolations(makeAxeBuilder);
  });

  test("onboarding social links step is optional, validates, and passes axe", async ({
    page,
    makeAxeBuilder,
  }) => {
    await page.goto("/onboarding");
    await expect(
      page.getByRole("heading", { level: 1 }),
    ).toBeVisible();

    // Step 1: Identity
    await page.getByLabel(/Nombre del negocio/i).fill("Horno Artesano Sol");
    await page.getByRole("button", { name: /Siguiente/i }).click();
    // Step 2: Brand
    await page.getByRole("button", { name: /Siguiente/i }).click();
    // Step 3: Editing
    await page.getByRole("button", { name: /Siguiente/i }).click();
    // Step 4: Rules
    await page.getByRole("button", { name: /Siguiente/i }).click();
    // Step 5: Contact & Social Links
    await expect(page.getByLabel("Instagram")).toBeVisible();
    await expect(page.getByLabel("TikTok")).toBeVisible();
    await expect(page.getByLabel("YouTube")).toBeVisible();
    await expect(page.getByLabel("Perfil de Empresa en Google")).toBeVisible();
    await page.getByLabel("Instagram").fill("@hornoartesano");
    await page.getByLabel("YouTube").fill("@hornoartesano");
    await expectNoAxeViolations(makeAxeBuilder);
  });
});
