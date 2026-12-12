import { expect, test } from "@playwright/test";

test.describe("Referencias de estilo — flujo completo en modo demo", () => {
  test("create link reference -> see analysing -> ready detail -> edit profile -> save business style -> create piece with style -> piece Estilo tab shows warnings", async ({
    page,
  }) => {
    // 1. Open Estudio > Estilos
    await page.goto("/app/studio?tab=styles");
    await expect(
      page.getByRole("heading", { name: "Estudio de contenido", level: 1 })
    ).toBeVisible();

    const stylesView = page.getByRole("region", { name: "Estilos", exact: true });
    await expect(stylesView).toBeVisible();
    await expect(stylesView.getByRole("heading", { name: "Estilo ASMR cocina" })).toBeVisible();
    await expect(stylesView.getByText(/Esperando análisis visual del agente/i)).toBeVisible();

    // 2. Create a new reference by link -> see Analizando status immediately
    await stylesView.getByRole("button", { name: "Nueva referencia" }).click();
    const dialog = page.getByRole("dialog", { name: "Nueva referencia de estilo" });
    await expect(dialog).toBeVisible();

    await dialog
      .getByLabel("Enlace del vídeo público")
      .fill("https://www.tiktok.com/@fuocolento/video/741908234129999");
    await expect(dialog.getByText("TikTok", { exact: true })).toBeVisible();
    await dialog
      .getByLabel("Indicaciones del estilo")
      .fill("Quiero que el vídeo sea con este estilo rápido de cocina y cortes al pulso.");
    await dialog.getByRole("button", { name: "Analizar referencia" }).click();

    await expect(dialog).toBeHidden();
    const createdCard = stylesView
      .locator("[data-reference-id]")
      .filter({ hasText: "Quiero que el vídeo sea con este estilo rápido de cocina" })
      .first();
    await expect(createdCard).toBeVisible();
    await expect(createdCard.getByText("Analizando", { exact: true })).toBeVisible();

    // 3. Open ready reference detail
    const readyCard = stylesView.locator(
      '[data-reference-id="ref_01M9J5A5MR0000000000000001"]'
    );
    await expect(readyCard).toBeVisible();
    await readyCard.getByRole("link", { name: /Ver detalle/i }).click();

    await expect(page).toHaveURL(/\/app\/studio\/styles\/ref_01M9J5A5MR0000000000000001/);
    await expect(
      page.getByRole("heading", { name: "Estilo ASMR cocina", level: 1 })
    ).toBeVisible();
    await expect(page.locator("video")).toBeVisible();
    await expect(page.getByTestId("reference-timeline")).toBeVisible();
    await expect(page.getByText("37,5", { exact: true })).toBeVisible();
    await expect(page.getByText("120", { exact: true })).toBeVisible();
    await expect(page.getByText("78 %", { exact: true })).toBeVisible();
    await expect(page.getByText("Cálido natural · contraste medio", { exact: true })).toBeVisible();
    await expect(page.getByText("Así sí", { exact: true })).toBeVisible();
    await expect(page.getByText("Así no", { exact: true })).toBeVisible();

    // Click timeline shot and open keyframe lightbox
    await page.getByRole("button", { name: /Ir al plano 3/i }).click();
    await page.getByRole("button", { name: /Fotograma 1/i }).click();
    const lightbox = page.getByRole("dialog", { name: /Fotograma 1 de 6/i });
    await expect(lightbox).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(lightbox).toBeHidden();

    // 4. Edit profile form and save
    const profileNameInput = page.getByLabel("Nombre del perfil");
    await profileNameInput.fill("Estilo ASMR horno vivo");
    const minShotInput = page.getByLabel("Duración mínima por plano (s)");
    await minShotInput.fill("0.9");
    await page.getByRole("button", { name: "Guardar perfil de referencia" }).click();
    await expect(
      page.getByRole("heading", { name: "Estilo ASMR horno vivo", level: 1 })
    ).toBeVisible();

    // 5. Save as business style
    await page.getByRole("button", { name: "Guardar como estilo del negocio" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Guardar como estilo del negocio" });
    await expect(saveDialog).toBeVisible();
    await saveDialog.getByLabel("Nombre del estilo").fill("Estilo Horno Rápido");
    await saveDialog.getByRole("button", { name: "Guardar estilo" }).click();
    await expect(saveDialog).toBeHidden();

    // Verify new business style appears in Estudio > Estilos
    await page.getByRole("link", { name: "Volver a Estilos" }).click();
    await expect(page).toHaveURL(/\/app\/studio\?tab=styles/);
    await expect(page.getByRole("heading", { name: "Estilo Horno Rápido" })).toBeVisible();

    // 6. Create a piece with the saved style via IntakeActions menu
    await page.getByRole("button", { name: /Subir contenido/i }).click();
    await page.getByRole("menuitem", { name: /Crear pieza/i }).click();
    const pieceDialog = page.getByRole("dialog", { name: "Crear pieza" });
    await expect(pieceDialog).toBeVisible();
    await pieceDialog.getByLabel("Título").fill("Reel horno con estilo rápido");
    await pieceDialog
      .getByLabel("Objetivo")
      .fill("Mostrar el estirado y el horno al ritmo del nuevo estilo.");
    await pieceDialog
      .getByLabel("Campaña")
      .selectOption({ label: "Demo 0112 · Del banco al horno" });
    await pieceDialog
      .getByLabel("Estilo (opcional)")
      .selectOption({ label: "Estilo Horno Rápido" });
    await pieceDialog.locator('input[type="checkbox"]').first().check();
    await pieceDialog.getByRole("button", { name: "Crear pieza" }).click();

    const createdDialog = page.getByRole("dialog", { name: "Pieza en cola" });
    await expect(createdDialog).toBeVisible();
    await createdDialog.getByRole("link", { name: "Ver ficha de la pieza" }).click();
    await expect(
      page.getByRole("heading", { name: "Reel horno con estilo rápido", level: 1 })
    ).toBeVisible();

    const pieceNav = page.getByRole("navigation", { name: "Secciones de la pieza" });
    await pieceNav.getByRole("link", { name: /Estilo/i }).click();
    const stylePanel = page.getByTestId("piece-style-panel");
    await expect(stylePanel).toBeVisible();
    await expect(stylePanel.getByText("Estilo Horno Rápido")).toBeVisible();
    await expect(stylePanel.getByText("Estilo de subtítulos")).toBeVisible();
    await expect(stylePanel.getByText(/La referencia corta cada/i)).toBeVisible();
    await expect(stylePanel.getByText(/tu reel corta cada 2,8 s/i)).toBeVisible();

    // 7. Verify Rules page links to Estilos & Ctrl+K indexes business styles
    await page.goto("/app/rules");
    await expect(page.getByRole("heading", { name: "Estilos del negocio" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Estilo Horno Rápido/i })).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Gestionar en Estudio › Estilos/i })
    ).toBeVisible();

    await page.keyboard.press("Control+k");
    const searchDialog = page.getByRole("dialog");
    await searchDialog.getByPlaceholder(/Buscar/i).fill("ASMR cocina");
    await expect(searchDialog.getByText("Estilo ASMR cocina").first()).toBeVisible();
  });
});
