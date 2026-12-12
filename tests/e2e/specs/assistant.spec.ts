import path from "node:path";
import { expect, test } from "../fixtures/a11y.ts";

const screenshots = path.resolve(import.meta.dirname, "../../../apps/web/.screenshots/assistant");

test("opens with Ctrl+J, streams, docks, confirms a proposal and shows the quota", async ({ page, makeAxeBuilder }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/rules");
  await expect(page.getByRole("heading", { name: "Reglas del negocio", level: 1 })).toBeVisible();

  await page.keyboard.press("Control+j");
  const drawer = page.getByRole("dialog", { name: "Asistente del proyecto" });
  const composer = drawer.getByRole("textbox", { name: "Escribe un mensaje" });
  await expect(drawer.getByText("Prueba MiniMax M4 · API habilitada")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Resume las reglas activas" })).toBeEnabled();

  const resize = drawer.getByRole("separator", { name: "Ancho del asistente" });
  await resize.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(resize).toHaveAttribute("aria-valuenow", "464");

  await composer.fill("¿Qué pieza está lista?");
  await composer.press("Enter");
  await expect(drawer.getByText("Dal banco al forno", { exact: true })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Detener respuesta" })).toBeVisible();
  await expect(drawer.getByText("La versión en uso pasó QA.")).toBeVisible();
  await expect(drawer.locator("pre code")).toHaveText("ready\n");
  await expect(drawer.getByRole("button", { name: "Regenerar respuesta" })).toBeVisible();
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  await drawer.getByRole("button", { name: "Anclar asistente" }).click();
  await expect(drawer).toHaveAttribute("aria-modal", "false");
  await composer.fill("Crea una regla sobre el sonido");
  await drawer.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(drawer.getByText("Grabar el crujido de la corteza.", { exact: false })).toBeVisible();
  await expect(drawer.getByText("Confirmada en el ensayo")).toHaveCount(0);
  await drawer.getByRole("button", { name: "Confirmar propuesta" }).click();
  await expect(drawer.getByText("Confirmada en el ensayo")).toBeVisible();
  await expect(drawer.getByText("Puedes confirmarla desde el chat.", { exact: false })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Detener respuesta" })).toHaveCount(0);
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  if (process.env.E2E_ASSISTANT_SCREENSHOTS === "1") {
    await page.screenshot({ path: path.join(screenshots, "desktop-1440.png"), animations: "disabled" });
  }
  await composer.fill("Otra pregunta");
  await composer.press("Enter");
  await expect(drawer.getByRole("alert")).toContainText("Has alcanzado el límite de mensajes");

  await drawer.getByRole("button", { name: "Cerrar asistente" }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("button", { name: "Asistente", exact: true })).toBeFocused();
  await page.goto("/app/chat");
  await expect(page.getByRole("heading", { level: 1, name: "Asistente del proyecto" })).toBeVisible();
  await expect(page.getByText("Confirmada en el ensayo")).toBeVisible();
});

test("chat page keeps every control reachable on a short viewport", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/app/chat");
  const composer = page.getByRole("textbox", { name: "Escribe un mensaje" });
  await composer.fill("uno\ndos\ntres\ncuatro\ncinco\nseis");

  // A real wheel gesture: scrollIntoView would also move containers the user cannot scroll.
  await page.mouse.move(840, 385);
  await page.mouse.wheel(0, 2000);
  await expect(page.getByRole("button", { name: "Sobre Marketing OS" })).toBeInViewport({ ratio: 1 });

  await page.setViewportSize({ width: 1920, height: 934 });
  await expect.poll(() => page.locator("#main-content").evaluate((main) =>
    main.parentElement!.scrollHeight - main.parentElement!.clientHeight)).toBe(0);
});

test("chat page scrolls on once a long message list is at its end", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.addInitScript(() => localStorage.setItem("mos.assistant.v1:fuoco-lento-demo", JSON.stringify(
    Array.from({ length: 20 }, (_, index) => (
      { id: `seed-${index}`, role: "user", parts: [{ type: "text", text: `Mensaje ${index}` }] })),
  )));
  await page.goto("/app/chat");
  // The list opens at its end, so this gesture has nothing left to scroll inside it.
  await expect(page.getByText("Mensaje 19", { exact: true })).toBeInViewport();
  const about = page.getByRole("button", { name: "Sobre Marketing OS" });
  await expect(about).not.toBeInViewport();

  // Real gestures over the message list; hover() would scroll the page by itself.
  const log = page.getByRole("log", { name: "Conversación" });
  const box = (await log.locator("xpath=../..").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(async () => {
    await page.mouse.wheel(0, 2000);
    return about.evaluate((button) => button.getBoundingClientRect().bottom <= window.innerHeight);
  }).toBe(true);
});

test.describe("on a touch device", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("only the chat page keeps a pull at the top away from pull-to-refresh", async ({ page }) => {
    // The root scroller decides pull-to-refresh, even though the chat page scrolls inside the shell.
    const rootOverscroll = () => page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY);
    await page.goto("/app/chat");
    const composer = page.getByRole("textbox", { name: "Escribe un mensaje" });
    await expect(composer).toBeVisible();
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
    await expect.poll(rootOverscroll).toBe("contain");

    await page.goto("/app/analytics");
    await page.getByRole("button", { name: "Asistente", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Asistente del proyecto" })).toBeVisible();
    expect(await rootOverscroll()).toBe("auto");
  });
});

test("mobile assistant fills the screen and supports Escape and axe", async ({ page, makeAxeBuilder }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/analytics");
  await page.getByRole("button", { name: "Asistente", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Asistente del proyecto" });
  await expect(drawer.getByRole("button", { name: "¿Qué reel funcionó mejor?" })).toBeEnabled();
  expect(await drawer.boundingBox()).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);
  if (process.env.E2E_ASSISTANT_SCREENSHOTS === "1") {
    await page.screenshot({ path: path.join(screenshots, "mobile-390.png"), animations: "disabled" });
  }
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("button", { name: "Asistente", exact: true })).toBeFocused();
});
