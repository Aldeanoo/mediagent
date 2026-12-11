import { test, expect } from "../fixtures/a11y.ts";

const appearance = "/app/settings?tab=appearance";

test("workspace dark and custom theme survive reload", async ({ page }) => {
  await page.goto(appearance);
  await page.getByRole("radio", { name: "Oscuro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-workspace-scheme", "dark");
  await page.reload();
  await expect(page.getByRole("radio", { name: "Oscuro" })).toBeChecked();
  await page.getByRole("switch", { name: "Tema personalizado" }).click();
  await page.getByRole("radio", { name: "Océano" }).click();
  const radius = page.getByLabel("Radio de bordes");
  await radius.press("End");
  for (let step = 0; step < 4; step++) await radius.press("ArrowLeft");
  await page.getByRole("radio", { name: "Compacta" }).click();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Océano" })).toBeChecked();
  await expect(page.getByLabel("Radio de bordes")).toHaveValue("16");
  await expect(page.locator("html")).toHaveAttribute("data-workspace-density", "compact");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
});

test("calendar creates, moves and deletes a linked event", async ({ page }) => {
  await page.goto("/app/calendar");
  const source = page.getByRole("button", { name: /Crear evento el/ }).nth(8);
  const target = page.getByRole("button", { name: /Crear evento el/ }).nth(9);
  await source.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Título").fill("Reel de prueba");
  await expect(dialog.getByRole("option", { name: "Dal banco al forno" })).toHaveCount(1);
  await dialog.getByLabel(/Pieza de contenido/).selectOption({ label: "Dal banco al forno" });
  await dialog.getByRole("button", { name: "Guardar evento" }).click();
  const event = page.getByRole("button", { name: /Editar Reel de prueba/ });
  await expect(event).toBeVisible();
  await event.dragTo(target);
  await expect(target.locator("..").getByRole("button", { name: /Editar Reel de prueba/ })).toBeVisible();
  await page.reload();
  await event.click();
  await dialog.getByRole("button", { name: "Eliminar", exact: true }).click();
  await dialog.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(event).toHaveCount(0);
});

test("an event without a piece opens by keyboard and persists in demo", async ({ page }) => {
  await page.goto("/app/calendar");
  await page.getByRole("button", { name: /Crear evento el/ }).nth(8).press("Enter");
  await page.getByLabel("Título").fill("Plan local");
  await page.getByRole("button", { name: "Guardar evento" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: /Editar Plan local/ })).toBeVisible();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`workspace appearance and calendar pass axe in ${colorScheme}`, async ({ page, makeAxeBuilder }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto(appearance);
    await page.getByRole("switch", { name: "Tema personalizado" }).click();
    await expect(page.getByRole("heading", { name: "Vista previa" })).toBeVisible();
    await expect(page.locator("html")).toHaveCSS("color-scheme", colorScheme);
    let result = await makeAxeBuilder().analyze();
    expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
    await page.goto("/app/website");
    await expect(page.getByRole("heading", { name: "Estudio web", level: 1 })).toBeVisible();
    result = await makeAxeBuilder().analyze();
    expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
    await page.goto("/app/calendar");
    await page.getByRole("button", { name: /Crear evento el/ }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    result = await makeAxeBuilder().analyze();
    expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
  });
}

