import { expect, test, type Page } from "@playwright/test";

/** Set E2E_SHOTS_DIR to keep a screenshot of each step of the versions walk. */
const shotsDir = process.env.E2E_SHOTS_DIR;
async function shot(page: Page, name: string) {
  if (shotsDir) await page.screenshot({ path: `${shotsDir}/${name}.png`, fullPage: true });
}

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
    await expect(page.getByText("Versión 2 · En uso")).toBeVisible();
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
    await expect(page.getByRole("radio", { name: /^v2 · 0:34/ })).toContainText("En uso");
    await expect(page.getByRole("radio", { name: /^v1 · 0:32/ })).not.toContainText("En uso");
    await expect(page.getByRole("button", { name: "Usar esta versión" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Crear otra versión" })).toBeEnabled();
    await expect(page.getByRole("tab", { name: /Control QA/i })).toBeVisible();

    const standaloneLink = page.getByRole("link", { name: /Ver ficha/i });
    await standaloneLink.click();
    await expect(page).toHaveURL(/\/app\/studio\/cnt_01M9HVSFDJ713KNY193AW061VN$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Dal banco al forno" }),
    ).toBeVisible();
  });

  test("creating another version from v2 persists feedback as a rule and appears in Rules", async ({
    page,
  }) => {
    await page.goto("/app/studio");

    await expect(
      page.getByRole("heading", { level: 2, name: "Dal banco al forno" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Crear otra versión" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    const feedbackField = dialog.getByLabel(/Qué quieres cambiar de v2/i);
    await expect(feedbackField).toBeVisible();
    await feedbackField.fill(
      "Baja el volumen de la música cuando Matteo abre la puerta del horno.",
    );

    const learnRuleCheckbox = dialog.getByRole("checkbox", {
      name: /Guardar como regla del negocio/i,
    });
    await expect(learnRuleCheckbox).toBeChecked();

    await dialog.getByRole("button", { name: "Enviar cambios" }).click();

    await expect(page.getByText("Versión v3 creada. Se está generando su vista previa.")).toBeVisible();
    await expect(page.getByRole("radio", { name: /^v2/ })).toContainText("En uso");
    await page.getByRole("radio", { name: /^v2/ }).click();
    await expect(page.getByText("Comentario sobre v2")).toBeVisible();
    await expect(
      page
        .getByText(/Baja el volumen de la música cuando Matteo abre la puerta del horno\./i)
        .first(),
    ).toBeVisible();

    await page.goto("/app/rules");
    await expect(
      page.getByText(
        "Baja el volumen de la música cuando Matteo abre la puerta del horno.",
        { exact: true },
      ),
    ).toBeVisible();
  });

  test("a new version waits until the person uses it, and any version can be put in use", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/app/studio/cnt_01M9HVSFDJ713KNY193AW061VN");
    const v2 = page.getByRole("radio", { name: /^v2/ });
    await expect(v2).toContainText("En uso");
    await shot(page, "01-v2-en-uso");

    await page.getByRole("button", { name: "Crear otra versión" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(/Qué quieres cambiar de v2/i).fill("Empieza con la pizza saliendo del horno.");
    await expect(dialog.getByRole("option", { name: "Trabajar en la actual" })).toBeDisabled();
    await expect(dialog.getByText("Esta versión está en uso")).toBeVisible();
    await shot(page, "02-crear-otra-version");
    await dialog.getByRole("button", { name: "Enviar cambios" }).click();

    const v3 = page.getByRole("radio", { name: /^v3/ });
    await expect(v3).toBeVisible();
    await expect(page.getByText("Generando").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Crear otra versión" })).toBeDisabled();
    await shot(page, "03-v3-generando");
    await expect(page.getByText("Lista", { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    await expect(v2).toContainText("En uso");
    await expect(v3).not.toContainText("En uso");
    await shot(page, "04-v3-lista-v2-sigue-en-uso");

    await page.getByRole("button", { name: "Usar esta versión" }).click();
    await expect(v3).toContainText("Preparando alta calidad");
    await expect(v2).toContainText("En uso");
    await shot(page, "05-v3-preparando-alta-calidad");
    await expect(v3).toContainText("En uso", { timeout: 20_000 });
    await expect(v2).not.toContainText("En uso");
    await shot(page, "06-v3-en-uso");

    await page.getByRole("radio", { name: /^v1/ }).click();
    await page.getByRole("button", { name: "Usar esta versión" }).click();
    await expect(page.getByRole("radio", { name: /^v1/ })).toContainText("En uso", { timeout: 20_000 });
    await expect(v3).not.toContainText("En uso");
    await shot(page, "07-v1-antigua-en-uso");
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
