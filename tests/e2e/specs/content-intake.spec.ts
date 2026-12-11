import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/a11y.ts";

const captures = fileURLToPath(new URL("../../../apps/web/.screenshots/intake/", import.meta.url));
const panelPort = Number(process.env.E2E_PANEL_PORT || Number(process.env.E2E_PORT || 3105) + 1);

for (const width of [1440, 390]) {
  test(`intake and piece creation in the Fuoco Lento example at ${width}px`, async ({ page, makeAxeBuilder }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto("/app/studio?tab=inventory");
    const trigger = page.getByRole("button", { name: "Subir contenido" });
    await trigger.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Subir archivos" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Subir contenido" })).toBeVisible();
    await expect(dialog.getByText("Ejemplo", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("tab", { name: "Desde este navegador" })).toHaveAttribute("aria-selected", "true");
    await mkdir(captures, { recursive: true });
    expect((await makeAxeBuilder().include('[role="dialog"]').analyze()).violations).toEqual([]);
    await dialog.getByLabel("Archivos multimedia").setInputFiles({ name: "lote-demo.mp4", mimeType: "video/mp4", buffer: Buffer.from("demo only") });
    await expect(dialog.getByRole("list", { name: "Cola de subida" })).toContainText("lote-demo.mp4");
    await page.screenshot({ path: captures + `navegador-${width}.png`, animations: "disabled" });
    await dialog.getByRole("button", { name: "Subir archivos", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: "Lote incorporado" })).toBeVisible();
    await dialog.getByRole("button", { name: "Cerrar" }).click();
    await expect(trigger).toBeFocused();
    await expect(page.getByText("lote-demo.mp4", { exact: true })).toBeVisible();

    await trigger.click();
    await page.getByRole("menuitem", { name: "Usar carpeta del dispositivo" }).click();
    await dialog.getByLabel("Ruta de la carpeta").fill("C:\\Users\\Demo\\Videos\\fuoco-lento");
    await dialog.getByLabel("Incluir subcarpetas").check();
    await dialog.getByRole("button", { name: "Ver vista previa" }).click();
    await expect(dialog.getByRole("heading", { name: "Vista previa · 2 archivos" })).toBeVisible();
    await expect(dialog.getByRole("row")).toHaveCount(3);
    await page.screenshot({ path: captures + `ruta-${width}.png`, animations: "disabled" });
    expect((await makeAxeBuilder().include('[role="dialog"]').analyze()).violations).toEqual([]);
    await dialog.getByRole("button", { name: "Confirmar importación" }).click();
    await expect(dialog.getByRole("heading", { name: "Lote incorporado" })).toBeVisible();
    await dialog.getByRole("button", { name: "Crear pieza con este material" }).click();
    await expect(dialog.getByRole("heading", { name: "Crear pieza" })).toBeVisible();
    await expect(dialog.getByText("Material del inventario · 2 seleccionados")).toBeVisible();
    await dialog.getByLabel("Título").fill("Pizza al horno");
    await dialog.getByLabel("Objetivo").fill("Mostrar la preparación y el horneado.");
    await dialog.getByLabel("Campaña", { exact: true }).selectOption({ index: 1 });
    await page.screenshot({ path: captures + `pieza-${width}.png`, animations: "disabled" });
    expect((await makeAxeBuilder().include('[role="dialog"]').analyze()).violations).toEqual([]);
    await dialog.getByRole("button", { name: "Crear pieza", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: "Pieza en cola" })).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Ver ficha de la pieza" })).toHaveAttribute("href", /\/app\/studio\/cnt_/);

    await page.goto("/app");
    const recent = page.getByRole("region", { name: "Lotes recientes" });
    await expect(recent.getByText("Lote de Fuoco Lento", { exact: true })).toBeVisible();
    await expect(recent.getByText("Subida desde el navegador", { exact: true })).toBeVisible();
    await page.screenshot({ path: captures + `panel-${width}.png`, animations: "disabled" });
  });
}

test("Deska panel previews a demo folder, displays its batch and offers piece creation", async ({ page, makeAxeBuilder }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://127.0.0.1:${panelPort}/dev/harness.html?caso=inventario&solo=1`);
  await page.getByText("Subir contenido", { exact: true }).click();
  await page.getByRole("button", { name: "Usar carpeta del dispositivo" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Ruta de la carpeta").fill("C:\\Users\\Demo\\Videos\\fuoco-lento");
  await dialog.getByRole("button", { name: "Ver vista previa" }).click();
  await expect(dialog.getByRole("heading", { name: "Vista previa · 2 archivos" })).toBeVisible();
  expect((await makeAxeBuilder().include("dialog").analyze()).violations).toEqual([]);
  await mkdir(captures, { recursive: true });
  await page.screenshot({ path: captures + "deska-390.png", animations: "disabled" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: captures + "deska-1440.png", animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  const confirm = dialog.getByRole("button", { name: "Confirmar importación" });
  await dialog.getByLabel("Ruta de la carpeta").fill("C:\\Users\\Demo\\Videos\\otro-lote");
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Ruta de la carpeta").fill("C:\\Users\\Demo\\Videos\\fuoco-lento");
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(dialog.getByRole("status")).toHaveText("Lote de ejemplo incorporado.");
  await dialog.getByRole("button", { name: "Cerrar" }).click();
  await page.getByRole("button", { name: "Crear pieza con este material" }).click();
  await expect(dialog.getByRole("heading", { name: "Crear pieza" })).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "IMG_1439.MOV" })).toBeChecked();
  await dialog.getByLabel("Título").fill("Pizza de Fuoco Lento");
  await dialog.getByLabel("Objetivo").fill("Mostrar el horno.");
  await dialog.getByRole("button", { name: "Crear pieza" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Pieza de ejemplo en cola.");
});
