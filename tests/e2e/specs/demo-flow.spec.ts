import { expect, test } from "@playwright/test";

test.describe("Marketing OS demo E2E flow", () => {
  test("landing loads with localized status, primary CTAs, and enters the demo workspace", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /De tu cocina al reel final, sin perder tu oficio\./i,
      }),
    ).toBeVisible();
    await expect(page.getByText("Versión 2 · Final listo")).toBeVisible();
    await expect(page.getByRole("link", { name: "Crear cuenta gratis" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Entrar" }).first()).toBeVisible();

    const demoCta = page.getByRole("link", { name: /Explorar demo: Fuoco Lento/i });
    await expect(demoCta).toBeVisible();
    await demoCta.click();

    await expect(page).toHaveURL(/\/app$/);
    await expect(
      page.getByRole("status").filter({ hasText: "Modo demostración" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: "Pizzeria Fuoco Lento" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: /Campañas/i })).toBeVisible();
    await page.getByRole("navigation", { name: "Secciones del panel" }).getByRole("link", { name: /^Actividad/ }).click();
    await expect(
      page.getByRole("heading", { level: 2, name: /Actividad del estudio/i }),
    ).toBeVisible();
  });

  test("Content studio inspects Dal banco al forno revisions, QA and standalone detail", async ({
    page,
  }) => {
    await page.goto("/app/studio");

    await expect(page.getByRole("heading", { level: 1, name: "Estudio de contenido" })).toBeVisible();

    const pieceButton = page.getByRole("button", { name: "Dal banco al forno" });
    await expect(pieceButton).toBeVisible();
    await pieceButton.click();

    await expect(
      page.getByRole("heading", { level: 2, name: "Dal banco al forno" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Versión v2 aprobada" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Versión final lista" }),
    ).toBeDisabled();
    await expect(page.getByRole("tab", { name: /Control QA/i })).toBeVisible();

    const standaloneLink = page.getByRole("link", { name: /Ver ficha/i });
    await standaloneLink.click();
    await expect(page).toHaveURL(/\/app\/studio\/cnt_01M9HVSFDJ713KNY193AW061VN$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Dal banco al forno" }),
    ).toBeVisible();
  });

  test("requesting changes on v2 persists feedback as a rule and appears in Rules", async ({
    page,
  }) => {
    await page.goto("/app/studio");

    await expect(
      page.getByRole("heading", { level: 2, name: "Dal banco al forno" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Pedir cambios" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    const feedbackField = dialog.getByLabel(/Pedir cambios sobre la revisión v2/i);
    await expect(feedbackField).toBeVisible();
    await feedbackField.fill(
      "Baja el volumen de la música cuando Matteo abre la puerta del horno.",
    );

    const learnRuleCheckbox = dialog.getByRole("checkbox", {
      name: /Guardar como regla del negocio/i,
    });
    await expect(learnRuleCheckbox).toBeChecked();

    await dialog.getByRole("button", { name: "Pedir cambios" }).click();

    await expect(page.getByText("Corrección registrada en v2")).toBeVisible();
    await expect(
      page
        .getByText(/Baja el volumen de la música cuando Matteo abre la puerta del horno\./i)
        .first(),
    ).toBeVisible();
    await expect(page.getByText("Cambios pedidos").first()).toBeVisible();

    await page.goto("/app/rules");
    await expect(
      page.getByText(
        "Baja el volumen de la música cuando Matteo abre la puerta del horno.",
        { exact: true },
      ),
    ).toBeVisible();
  });

  test("toggling a business rule switches between Activa and Pausada and the filter bar works via keyboard", async ({
    page,
  }) => {
    await page.goto("/app/rules");

    await expect(
      page.getByRole("heading", { level: 1, name: "Reglas del negocio" }),
    ).toBeVisible();

    const bar = page.getByRole("navigation", { name: "Secciones de reglas" });
    const onboardingTab = bar.getByRole("link", { name: /Configuración inicial/i });
    await onboardingTab.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/app\/rules\?tab=onboarding$/);
    await expect(onboardingTab).toHaveAttribute("aria-current", "page");
    await bar.getByRole("link", { name: /Todas/i }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("region", { name: "Todas" })).toBeVisible();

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
