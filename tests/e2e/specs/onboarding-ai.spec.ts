import fs from "node:fs";
import path from "node:path";
import { expect, test } from "../fixtures/a11y.ts";

const screenshotsDir = path.resolve(import.meta.dirname, "../../../apps/web/.screenshots/onboarding-ai");

test("AI onboarding researches via mocked MiniMax, verifies sources/confidence, supports inline edit, confirms save, and passes axe (1440px)", async ({ page, makeAxeBuilder }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/onboarding");

  await expect(page.getByRole("heading", { name: "Configura tu negocio", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rellenar con IA" })).toBeVisible();
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  await page.getByRole("button", { name: "Rellenar con IA" }).click();
  await expect(page.getByLabel("Háblame de tu negocio")).toBeVisible();
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  if (process.env.E2E_ONBOARDING_SCREENSHOTS === "1") {
    fs.mkdirSync(screenshotsDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotsDir, "intake-1440.png"), fullPage: true, animations: "disabled" });
  }

  // Test homonym disambiguation -> select Madrid candidate -> verify result
  await page.getByLabel("Háblame de tu negocio").fill("Tengo un restaurante llamado Casa Brasa del Sur homónimo");
  await page.getByRole("button", { name: "Investigar mi negocio" }).click();

  await expect(page.getByText("Encontramos varios negocios parecidos")).toBeVisible();
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  await page.getByRole("radio", { name: /Madrid/i }).check();
  await page.getByRole("button", { name: "Investigar este negocio" }).click();

  // Verification banner and prefilled profile with sources & confidence
  await expect(page.getByText("¿Esta información es correcta?")).toBeVisible();
  await expect(page.getByText(/La IA puede equivocarse\. Revisa antes de guardar\./i)).toBeVisible();
  await expect(page.getByText("Casa Brasa del Sur").first()).toBeVisible();
  await expect(page.getByText("+34 910 555 210")).toBeVisible();
  await expect(page.getByText("Calle de Ponzano 42, 28003, Madrid")).toBeVisible();
  await expect(page.getByText("Chuletón a la brasa de encina")).toBeVisible();
  await expect(page.getByText("#9E3321")).toBeVisible();
  await expect(page.getByText("Confianza alta").first()).toBeVisible();
  await expect(page.getByText("No encontrado").first()).toBeVisible();
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  if (process.env.E2E_ONBOARDING_SCREENSHOTS === "1") {
    await page.screenshot({ path: path.join(screenshotsDir, "verify-1440.png"), fullPage: true, animations: "disabled" });
  }

  // Inline edit via "Corregir"
  await page.getByRole("button", { name: "Corregir" }).first().click();
  const phoneInput = page.getByLabel("Teléfono");
  await phoneInput.fill("+34 910 555 999");
  await expect(page.getByText("Editado por ti")).toBeVisible();
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  // Confirm & save -> navigates to /app
  await page.getByRole("button", { name: "Sí, es correcto — guardar" }).click();
  await expect(page).toHaveURL(/\/app$/);
});

test("AI onboarding fictional demo La Fonda de Mario works on mobile 390px with zero axe violations", async ({ page, makeAxeBuilder }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/onboarding");

  if (process.env.E2E_ONBOARDING_SCREENSHOTS === "1") {
    fs.mkdirSync(screenshotsDir, { recursive: true });
    await page.getByRole("button", { name: "Rellenar con IA" }).click();
    await expect(page.getByLabel("Háblame de tu negocio")).toBeVisible();
    await page.screenshot({ path: path.join(screenshotsDir, "intake-390.png"), fullPage: true, animations: "disabled" });
    await page.getByRole("button", { name: "Probar ejemplo" }).click();
  } else {
    await page.getByRole("button", { name: "Probar ejemplo" }).click();
  }
  await expect(page.getByText("Ejemplo ficticio · La Fonda de Mario")).toBeVisible();
  await expect(page.getByText("¿Esta información es correcta?")).toBeVisible();
  await expect(page.getByText("La Fonda de Mario").first()).toBeVisible();
  await expect(page.getByText("+34 910 000 123")).toBeVisible();

  // Check zero horizontal overflow on 390px mobile
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(2);
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  if (process.env.E2E_ONBOARDING_SCREENSHOTS === "1") {
    fs.mkdirSync(screenshotsDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotsDir, "verify-390.png"), fullPage: true, animations: "disabled" });
  }
});
