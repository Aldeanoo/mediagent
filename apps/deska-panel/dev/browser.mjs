import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { card, scenarios, snapshot } from "./fixtures.js";

// Keep test-only dependencies outside the folder Deska loads as its package.
const require = createRequire(import.meta.url);
const { chromium } = require("../../../node_modules/.mos-panel-browser/node_modules/playwright");
const axe = require("../../../node_modules/.mos-panel-browser/node_modules/axe-core");

process.argv[2] = "0";
const { server } = await import("./serve.mjs");
if (!server.listening) await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;
const screenshots = new URL("screenshots/", import.meta.url);
const browser = await chromium.launch({
  ...(process.env.MOS_PANEL_BROWSER ? { executablePath: process.env.MOS_PANEL_BROWSER } : { channel: "chrome" }),
}).catch(error => {
  if (process.env.MOS_PANEL_BROWSER) throw error;
  return chromium.launch();
});

const expected = {
  "sin-snapshot": "Aún no hay un negocio conectado",
  cargando: "Consultando el estado guardado…",
  "sin-contenidos": "Tu agente puede enviar aquí contenido para revisar.",
  inventario: "El agente aún no ha enviado miniaturas del inventario.",
  miniaturas: "Inventario",
  contenido: "L’impasto riposa",
  revision: "Aprobar versión 2",
  aprobado: "Aprobado",
  final: "Entrega final",
  "trabajo-fallido": "No se pudo leer el archivo de origen",
  pendiente: "Decisión guardada.",
  cola: "1 decisión pendiente de procesar",
  "no-aplicada": "Puedes enviar una nueva",
  reglas: "Desactivada",
  "error-video": "Puedes revisar los fotogramas disponibles.",
  calendario: "Instagram",
  web: "Volver a generar",
  "error-almacenamiento": "No se pudo consultar el estado guardado.",
};
const checks = [];

async function open(page, scenario) {
  await page.goto(`${origin}/dev/index.html?caso=${scenario}&solo=1`);
  await page.locator("#panel").getByText(expected[scenario], { exact: false }).first().waitFor();
}

async function action(page, name, input = {}) {
  return page.evaluate(async ({ name, input }) => {
    const { call } = await import("/dev/harness.js");
    return call(name, input);
  }, { name, input });
}

async function capture(scenario, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, locale: "es-ES" });
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => checks.push(`${scenario}/${width}: ${error.message}`));
  page.on("request", request => {
    if (!request.url().startsWith(origin + "/")) checks.push(`External request: ${request.url()}`);
  });
  try {
    await open(page, scenario);
    await page.evaluate(() => document.fonts.ready);
    if (await page.locator("video:visible").count()) {
      await page.getByText("0:05", { exact: true }).waitFor();
      const bounds = await page.locator("video").boundingBox();
      assert.ok(Math.abs(bounds.width / bounds.height - 9 / 16) < 0.002);
    }
    await page.locator("img").evaluateAll(images => Promise.all(images.map(image => image.decode())));
    if (scenario === "miniaturas") assert.equal(await page.locator(".inventory-previews img").count(), 2);
    if (scenario === "error-video") assert.equal(await page.locator(".storyboard img").count(), 2);
    if (scenario === "reglas") {
      await page.getByText("Activa", { exact: true }).waitFor();
      await page.getByText("Desactivada", { exact: true }).waitFor();
    }
    if (scenario === "revision") {
      const approve = await page.getByRole("button", { name: "Aprobar versión 2" }).boundingBox();
      const request = await page.getByRole("button", { name: "Pedir cambios" }).boundingBox();
      assert.equal(approve.y, request.y);
      assert.equal(approve.height, request.height);
    }
    const overflow = await page.locator("#panel").evaluate(panel => {
      const viewport = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth > viewport) return "page";
      return [...panel.querySelectorAll("*")].find(node => {
        if (!node.getClientRects().length) return false;
        const rect = node.getBoundingClientRect();
        return rect.left < -1 || rect.right > viewport + 1;
      })?.outerHTML.slice(0, 130);
    });
    assert.equal(overflow, undefined, "horizontal overflow");
    await page.addScriptTag({ content: axe.source });
    const violations = await page.evaluate(async () => {
      const result = await window.axe.run({
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      });
      return result.violations.map(rule => [rule.id, rule.nodes.map(node => node.target)]);
    });
    assert.deepEqual(violations, [], "WCAG A/AA");
    await page.screenshot({
      path: fileURLToPath(new URL(`${scenario}-${width}.png`, screenshots)),
      fullPage: true,
    });
  } catch (error) {
    checks.push(`${scenario}/${width}: ${error.message}`);
  } finally {
    await page.close();
  }
}

async function verifyReview(approve, learnRule = false) {
  const page = await browser.newPage({ viewport: { width: 360, height: 900 } });
  try {
    await open(page, "revision");
    const video = page.locator("video");
    assert.equal(await video.evaluate(player => player.controls && player.playsInline), true);
    await video.evaluate(player => { player.muted = true; return player.play(); });
    await page.waitForFunction(() => document.querySelector("video")?.currentTime > 0);
    await video.evaluate(player => player.pause());
    if (approve) {
      await page.getByRole("button", { name: "Aprobar versión 2" }).click({ clickCount: 2 });
    } else {
      await page.getByRole("button", { name: "Pedir cambios" }).click();
      await page.getByRole("button", { name: "Enviar cambios" }).click();
      await page.getByText("Describe los cambios antes de enviarlos.").waitFor();
      await page.getByLabel("Cambios para esta versión").fill("  Mantener el plano del horno.  ");
      if (learnRule) await page.getByLabel("Guardar como regla").check();
      await page.getByRole("button", { name: "Enviar cambios" }).click({ clickCount: 2 });
    }
    await page.getByText("Decisión guardada.", { exact: false }).waitFor();
    const queue = await action(page, "get_pending_decisions");
    const [decision] = queue.decisions;
    assert.equal(queue.businessId, snapshot.business.id);
    assert.deepEqual(queue.decisions, [{
      contentId: card.contentId, revision: card.revision, decisionId: decision.decisionId, at: decision.at,
      decision: approve ? "approve" : "request_changes",
      ...(!approve && { feedback: "Mantener el plano del horno.", learnRule }),
    }]);
    assert.ok(Number.isSafeInteger(decision.decisionId));
    await page.reload();
    await page.getByText("Decisión guardada.", { exact: false }).waitFor();
    assert.deepEqual(await action(page, "get_pending_decisions"), queue);
    assert.equal(await page.getByRole("button", { name: "Aprobar versión 2" }).count(), 0);
    const ack = { businessId: queue.businessId, decisions: [{
      contentId: card.contentId, revision: card.revision, decisionId: decision.decisionId, outcome: "applied",
    }] };
    const accepted = await action(page, "ack_decisions", ack);
    assert.equal(accepted.ok, true);
    assert.deepEqual(await action(page, "ack_decisions", ack), accepted);
    assert.deepEqual((await action(page, "get_pending_decisions")).decisions, []);
    await page.getByText("El agente confirmó la decisión.", { exact: false }).waitFor();
  } finally {
    await page.close();
  }
}

try {
  assert.deepEqual(Object.keys(expected).sort(), Object.keys(scenarios).sort());
  await mkdir(screenshots, { recursive: true });
  for (const width of [360, 480, 1200]) {
    for (const scenario of Object.keys(scenarios)) await capture(scenario, width);
  }
  assert.deepEqual(checks, []);
  await verifyReview(true);
  await verifyReview(false);
  await verifyReview(false, true);
  const page = await browser.newPage();
  await open(page, "error-almacenamiento");
  await page.getByRole("button", { name: "Volver a consultar" }).click();
  await page.getByText("Aún no hay un negocio conectado").waitFor();
  const invalid = await action(page, "set_snapshot", {});
  assert.deepEqual(invalid, { ok: false, error: "invalid" });
  await page.getByRole("alert").getByText("La acción recibió datos no válidos.", { exact: false }).waitFor();
  await action(page, "set_snapshot", snapshot);
  await page.getByRole("heading", { name: snapshot.business.name }).waitFor();
  assert.equal(await page.getByRole("alert").count(), 0);
  await open(page, "error-video");
  await page.getByRole("button", { name: "Reintentar vídeo" }).click();
  await page.getByText(expected["error-video"], { exact: false }).waitFor();
  await action(page, "upsert_content", card);
  await page.getByText("0:05", { exact: true }).waitFor();
  await page.close();
  console.log(`Captured ${Object.keys(scenarios).length * 3} layouts. Review, playback, storage recovery and action errors passed.`);
} finally {
  await browser.close();
  server.close();
}
