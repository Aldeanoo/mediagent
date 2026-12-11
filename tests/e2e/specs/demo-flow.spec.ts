import { expect, test } from "@playwright/test";

test.describe("Marketing OS demo E2E flow", () => {
  test("landing loads with primary CTAs and enters the demo workspace", async ({ page }) => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /Tu material real de cocina o taller/i,
      }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Crear cuenta gratis" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Entrar a mi estudio" })).toBeVisible();

    const demoCta = page.getByRole("link", { name: /Ver demo: Fuoco Lento/i });
    await expect(demoCta).toBeVisible();
    await demoCta.click();

    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("status").filter({ hasText: "Datos de demostración" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Pizzeria Fuoco Lento" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Campañas" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Trabajos en curso" })).toBeVisible();
  });

  test("Content Studio opens a piece and approving updates its status", async ({ page }) => {
    await page.goto("/app/studio");

    await expect(page.getByRole("heading", { level: 1, name: "Content Studio" })).toBeVisible();

    const ovenPieceButton = page.getByRole("button", {
      name: /90 secondi a 480 gradi — la pala entra al forno/i,
    });
    await expect(ovenPieceButton).toBeVisible();
    await ovenPieceButton.click();

    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "90 secondi a 480 gradi — la pala entra al forno",
      }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 3, name: /Decisión sobre revisión v2/i })).toBeVisible();
    await expect(page.getByRole("heading", { level: 3, name: /Control de calidad \(QA\)/i })).toBeVisible();

    const approveButton = page.getByRole("button", { name: "Aprobar esta versión" });
    await expect(approveButton).toBeEnabled();
    await approveButton.click();

    await expect(
      page.getByRole("status").filter({ hasText: /Revisión v2 aprobada/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Versión v2 aprobada" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: /Renderizar versión final/i }),
    ).toBeVisible();
  });

  test("requesting changes on a revision persists feedback and updates status", async ({ page }) => {
    await page.goto("/app/studio");

    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "90 secondi a 480 gradi — la pala entra al forno",
      }),
    ).toBeVisible();

    const feedbackField = page.getByLabel(/Pedir cambios sobre la revisión v2/i);
    await expect(feedbackField).toBeVisible();
    await feedbackField.fill("Baja el volumen de la música cuando Matteo abre la puerta del horno.");

    const learnRuleCheckbox = page.getByRole("checkbox", {
      name: /Guardar como regla del negocio/i,
    });
    await expect(learnRuleCheckbox).toBeChecked();

    await page.getByRole("button", { name: "Pedir cambios" }).click();

    await expect(page.getByText("Corrección registrada en v2")).toBeVisible();
    await expect(
      page.getByText(/Baja el volumen de la música cuando Matteo abre la puerta del horno\./i).first(),
    ).toBeVisible();
    await expect(page.getByText("Cambios pedidos").first()).toBeVisible();
  });

  test("toggling a business rule switches between Activa and Pausada", async ({ page }) => {
    await page.goto("/app/rules");

    await expect(page.getByRole("heading", { level: 1, name: "Reglas del negocio" })).toBeVisible();

    const firstRuleSwitch = page
      .getByRole("switch", { name: /Activar o desactivar regla:/i })
      .first();
    await expect(firstRuleSwitch).toBeVisible();
    await expect(firstRuleSwitch).toBeChecked();

    const ruleContainer = firstRuleSwitch.locator("..");
    await expect(ruleContainer).toContainText("Activa");

    await firstRuleSwitch.click();
    await expect(firstRuleSwitch).not.toBeChecked();
    await expect(ruleContainer).toContainText("Pausada");

    await firstRuleSwitch.click();
    await expect(firstRuleSwitch).toBeChecked();
    await expect(ruleContainer).toContainText("Activa");
  });
});
