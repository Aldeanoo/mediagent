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
  test("labels demo social data, connects demo YouTube stats, and imports native CSV", async ({
    page,
    makeAxeBuilder,
  }) => {
    await page.goto("/app/analytics");
    await expect(
      page.getByRole("heading", { level: 1, name: "Analíticas e informes" }),
    ).toBeVisible();
    await expect(
      page.getByText("Modo demostración · datos etiquetados como Ejemplo"),
    ).toBeVisible();

    // Check Resumen tab a11y
    await expect(page.getByRole("tab", { name: "Resumen" })).toHaveAttribute(
      "data-state",
      "active",
    );
    await expectNoAxeViolations(makeAxeBuilder);

    // Switch to Redes tab
    await page.getByRole("tab", { name: "Redes" }).click();
    await expect(page.getByText("Conecta tus redes")).toBeVisible();
    for (const id of ["instagram", "tiktok"]) {
      const row = page.locator(`#red-${id}`);
      await expect(row.getByText("Datos importados")).toBeVisible();
      await expect(row.getByText("Ejemplo", { exact: true })).toBeVisible();
      await expect(row.getByText(/Falta configurar/)).toHaveCount(0);
    }
    await expectNoAxeViolations(makeAxeBuilder);

    // Connect YouTube (public API key demo)
    const youtubeRow = page.locator("li", { hasText: "YouTube" });
    await youtubeRow.getByRole("button", { name: "Conectar" }).click();
    await expect(youtubeRow.getByText("Solo pública")).toBeVisible();
    const toast = page.locator("[data-sonner-toast]").filter({ hasText: /canal.*conectado/i });
    await expect(toast).toBeVisible();
    const main = page.getByRole("main");
    const scrollRegion = await main.locator("..").boundingBox();
    const toastBox = await toast.boundingBox();
    expect(toastBox!.y).toBeGreaterThanOrEqual(scrollRegion!.y + scrollRegion!.height);
    await toast.getByRole("button", { name: "Cerrar aviso" }).click();

    // Demo OAuth explains the CSV option without asking for server configuration.
    const facebookRow = page.locator("li", { hasText: "Facebook" });
    await facebookRow.getByRole("button", { name: "Conectar" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: /En la demostración puedes importar un CSV de Meta/i }).first(),
    ).toBeVisible();

    // Import native TikTok Studio CSV
    await page.getByRole("button", { name: "Importar CSV" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Plataforma de origen").selectOption("tiktok");
    await dialog
      .getByLabel("O pega aquí el contenido CSV")
      .fill(
        [
          "Video title,Post time,Video views,Likes,Comments,Shares,Watched full video",
          "Masa madre 48h en vivo,2026-12-09 18:00,8420,690,44,82,46.5%",
        ].join("\n"),
      );
    await dialog.getByRole("button", { name: "Importar métricas" }).click();
    await expect(dialog.getByText(/Importación completada/)).toBeVisible();
    await dialog.getByRole("button", { name: "Cerrar" }).first().click();
    await expect(dialog).toBeHidden();

    // Verify imported post is listed in Top publicaciones
    await expect(page.getByText("Masa madre 48h en vivo")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Ver en el estudio de contenido" }).first(),
    ).toBeVisible();
  });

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
