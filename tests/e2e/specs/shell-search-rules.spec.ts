import { expect, test } from "../fixtures/a11y.ts";

// Valid 1x1 PNG buffer for attachment upload E2E
const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);

test.describe("Shell footer, global Ctrl+K search, and rule image attachments", () => {
  test("finds social analytics and opens the Umami settings from the mobile search", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app");
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog");
    const search = dialog.getByRole("combobox");
    await search.fill("Instagram");
    await dialog.getByRole("option", { name: /Instagram.*fuocolento/i }).first().click();
    await expect(page).toHaveURL(/\/app\/analytics\?tab=redes#red-instagram$/);
    await expect(page.locator("#red-instagram")).toBeInViewport();

    await page.keyboard.press("Control+k");
    await search.fill("Configurar Umami");
    await dialog.getByRole("option", { name: /Configurar Umami/i }).first().click();
    await expect(page).toHaveURL(/\/app\/website\?tab=umami#umami$/);
    await expect(page.locator("#umami")).toBeInViewport();
  });

  test("opens global search with Ctrl+K, searches 'forno', and navigates to Dal banco al forno", async ({
    page,
    makeAxeBuilder,
  }) => {
    await page.goto("/app");
    await expect(
      page.getByRole("heading", { level: 1, name: "Pizzeria Fuoco Lento" })
    ).toBeVisible();

    // Verify white background on workspace main area
    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bgColor).toBe("rgb(255, 255, 255)");

    // Open command palette with Ctrl+K
    await page.keyboard.press("Control+k");
    const searchDialog = page.getByRole("dialog");
    await expect(searchDialog).toBeVisible();

    const searchInput = searchDialog.getByPlaceholder(
      /Buscar piezas, reglas, medios, campañas o acciones/i
    );
    await expect(searchInput).toBeFocused();
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1_000));
    await searchInput.fill("forno");
    const searchStatus = searchDialog.getByRole("status").filter({ hasText: /Buscando en transcripciones/ });
    await expect(searchStatus).toBeVisible();
    await expect(searchDialog.getByRole("listbox").getByRole("status")).toHaveCount(0);
    await page.clock.resume();

    const pieceResult = searchDialog
      .getByRole("option")
      .filter({ hasText: "Dal banco al forno" })
      .first();
    await expect(pieceResult).toBeVisible();

    await expect(searchDialog.getByRole("listbox").getByRole("status")).toHaveCount(0);

    // Accessibility check while command palette is open with results
    const axeResults = await makeAxeBuilder().analyze();
    expect(axeResults.violations, JSON.stringify(axeResults.violations, null, 2)).toEqual([]);

    await pieceResult.click();
    await expect(page).toHaveURL(/\/app\/studio\/cnt_01M9HVSFDJ713KNY193AW061VN$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Dal banco al forno" })
    ).toBeVisible();
  });

  test("attaches an image to a rule in demo mode, edits caption in lightbox, and passes axe", async ({
    page,
    makeAxeBuilder,
  }) => {
    await page.goto("/app/rules");
    await expect(
      page.getByRole("heading", { level: 1, name: "Reglas del negocio" })
    ).toBeVisible();

    // Open uploader on the first rule
    const attachBtn = page.getByRole("button", { name: "Adjuntar imagen" }).first();
    await attachBtn.click();

    const captionInput = page.getByLabel("Pie de foto opcional");
    await captionInput.fill("Referencia E2E de horno encendido");

    const fileInput = page.getByLabel("Seleccionar imagen para adjuntar a la regla");
    await fileInput.setInputFiles({
      name: "horno-e2e.png",
      mimeType: "image/png",
      buffer: TINY_PNG,
    });

    const uploadedThumb = page.getByRole("button", {
      name: /Referencia E2E de horno encendido/i,
    });
    await expect(uploadedThumb).toBeVisible();

    // Open lightbox viewer
    await uploadedThumb.click();
    const viewer = page.getByRole("dialog");
    await expect(viewer).toBeVisible();
    await expect(viewer.getByText("Referencia visual de la regla")).toBeVisible();

    // Axe check with lightbox viewer open
    const axeResults = await makeAxeBuilder().analyze();
    expect(axeResults.violations, JSON.stringify(axeResults.violations, null, 2)).toEqual([]);

    // Edit caption and save
    const viewerCaption = viewer.getByLabel("Pie de foto");
    await viewerCaption.fill("Pie de foto editado en visor");
    await viewer.getByRole("button", { name: "Guardar" }).click();
    await expect(viewer.getByLabel("Pie de foto")).toHaveValue("Pie de foto editado en visor");

    // Delete the newly attached image
    await viewer.getByRole("button", { name: "Eliminar imagen" }).click();
    await viewer.getByRole("button", { name: "Confirmar" }).click();
    await expect(viewer).toBeHidden();
    await expect(
      page.getByRole("button", { name: /Pie de foto editado en visor/i })
    ).toHaveCount(0);
  });

  test("sidebar footer shows sync status, notifications popover, and user menu navigating to Dispositivos", async ({
    page,
    makeAxeBuilder,
  }) => {
    await page.goto("/app");
    await expect(
      page.getByRole("heading", { level: 1, name: "Pizzeria Fuoco Lento" })
    ).toBeVisible();

    // Notifications bell in sidebar footer opens cleanly
    const bellBtn = page.getByRole("button", { name: /Notificaciones/i });
    await expect(bellBtn).toBeVisible();
    await bellBtn.click();
    await expect(page.getByText("Avisos del estudio")).toBeVisible();
    await page.keyboard.press("Escape");

    // User dropdown menu in sidebar footer
    const userBtn = page.getByRole("button", { name: /Menú de usuario/i });
    await expect(userBtn).toBeVisible();
    await userBtn.click();

    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Configuración" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Gestión del negocio" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Dispositivos" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Cerrar sesión" })).toBeVisible();

    const axeResults = await makeAxeBuilder().analyze();
    expect(axeResults.violations, JSON.stringify(axeResults.violations, null, 2)).toEqual([]);

    await menu.getByRole("menuitem", { name: "Dispositivos" }).click();
    await expect(page).toHaveURL(/\/app\/settings\?tab=devices$/);
    await expect(page.getByRole("navigation", { name: "Secciones de configuración" }).getByRole("link", { name: "Dispositivos" })).toHaveAttribute("aria-current", "page");
  });
});
