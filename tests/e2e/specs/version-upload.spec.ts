import { expect, test, type Page } from "@playwright/test";

/** Set E2E_SHOTS_DIR to keep a screenshot of each step of the upload walk. */
const shotsDir = process.env.E2E_SHOTS_DIR;
async function shot(page: Page, name: string) {
  if (shotsDir) await page.screenshot({ path: `${shotsDir}/${name}.png`, fullPage: true });
}

/** The demo keeps no uploaded file: any bytes with a video name and type stand for the person's video. */
const video = (name: string, mimeType = "video/mp4") => ({ name, mimeType, buffer: Buffer.from("demo video bytes") });

test("uploads a finished video as the next version and uses it at once", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/app/studio/cnt_01M9HVSFDJ713KNY193AW061VN");
  const v2 = page.getByRole("radio", { name: /^v2/ });
  await expect(v2).toContainText("En uso");

  // A file the API would refuse is refused before sending it, with the same message.
  const chooser = page.getByLabel("Vídeo para la nueva versión");
  await chooser.setInputFiles(video("reel.avi", "video/x-msvideo"));
  await expect(page.getByRole("alert").filter({ hasText: "Sube un vídeo MP4 o MOV." })).toBeVisible();

  await chooser.setInputFiles(video("reel-final.mp4"));
  await expect(page.getByRole("button", { name: "Procesando vídeo" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Crear otra versión" })).toBeDisabled();
  await expect(page.getByText(/^Procesando vídeo\. La versión nueva aparecerá cuando termine/)).toBeVisible();
  await shot(page, "p2-e2e-01-procesando");

  const v3 = page.getByRole("radio", { name: /^v3/ });
  await expect(v3).toContainText("Subida", { timeout: 20_000 });
  await expect(v3).toHaveAttribute("data-state", "on");
  await expect(v2).toContainText("En uso");
  await expect(page.getByText("reel-final.mp4", { exact: true })).toBeVisible();
  const sections = page.getByRole("navigation", { name: "Secciones de la pieza" });
  await sections.getByRole("link", { name: "Plan de edición" }).click();
  const plan = page.getByRole("region", { name: "Plan de edición" });
  await expect(plan.getByText("Las versiones subidas no tienen plan de edición.")).toBeVisible();
  await sections.getByRole("link", { name: "Revisión" }).click();
  await expect(v3).toHaveAttribute("data-state", "on");
  await expect(page.getByText("Este contenido solo tiene vídeos subidos.")).toHaveCount(0);
  await expect(page.getByText("Crear otra versión parte de v2, la última versión generada.")).toBeVisible();
  await shot(page, "p2-e2e-02-v3-subida");

  await page.getByRole("button", { name: "Crear otra versión" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Crear otra versión a partir de v2" })).toBeVisible();
  await expect(dialog.getByRole("option", { name: "Trabajar en la actual" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancelar" }).click();

  await page.getByRole("button", { name: "Usar esta versión" }).click();
  await expect(v3).toContainText("En uso");
  await expect(v3).not.toContainText("Preparando alta calidad");
  await expect(v2).not.toContainText("En uso");
  await expect(page.getByText("v3 está en uso.")).toBeVisible();
  await shot(page, "p2-e2e-03-v3-en-uso");
});
