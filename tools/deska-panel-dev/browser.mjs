import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { card, dashboardSnapshot, realSnapshot, scenarios, snapshot, storyboardFiles } from "./fixtures.js";
import manifest from "../../apps/deska-panel/panel.json" with { type: "json" };
import { failureAnswer, isActionAnswer } from "../../apps/deska-panel/state.js";

// Keep test-only dependencies outside the folder Deska loads as its package.
const require = createRequire(import.meta.url);
const { chromium } = require("../../node_modules/.mos-panel-browser/node_modules/playwright");
const axe = require("../../node_modules/.mos-panel-browser/node_modules/axe-core");

process.argv[2] = "0";
const { server } = await import("./serve.mjs");
if (!server.listening) await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;
const screenshots = new URL("screenshots/new-york/", import.meta.url);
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
  inventario: "Trabajos en curso",
  miniaturas: "Trabajos en curso",
  contenido: "L’impasto riposa",
  revision: "Usar esta versión",
  "en-uso": "Es la versión en uso.",
  preparando: "Preparando alta calidad",
  "trabajo-fallido": "No se pudo leer el archivo de origen",
  pendiente: "Decisión guardada.",
  cola: "1 decisión pendiente de procesar",
  "no-aplicada": "Puedes enviar una nueva",
  reglas: "Desactivada",
  "error-video": "Puedes revisar los fotogramas disponibles.",
  calendario: "Instagram",
  web: "Volver a generar",
  "error-almacenamiento": "No se pudo consultar el estado guardado.",
  "dashboard-datos": "Mozzarella del mattino",
  "dashboard-real": "Aún no hay piezas porque falta material.",
};
const dashboards = ["dashboard-datos", "dashboard-real"];
const checks = [];
let captured = 0;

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

async function verifyDashboardLayout(page, scenario, width) {
  const columns = await page.locator(".kpi").evaluateAll(tiles =>
    new Set(tiles.map(tile => Math.round(tile.getBoundingClientRect().left))).size);
  assert.equal(columns, width >= 900 ? 4 : 2, "KPI columns");
  assert.equal(await page.locator(".kpi").count(), 8);
  assert.equal(await page.locator(".kpi-value").first().evaluate(node => getComputedStyle(node).fontFamily.startsWith('"JetBrains Mono"')), true);
  assert.equal(await page.locator(".business h1").evaluate(node => getComputedStyle(node).fontFamily.startsWith("Fraunces")), true);
  assert.ok(await page.evaluate(() => document.fonts.check('600 16px Fraunces')), "Fraunces loaded");
  if (scenario === "dashboard-real") {
    await page.getByRole("button", { name: "Sube material" }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Últimas piezas" }).count(), 0);
    assert.equal(await page.locator(".rule-preview").count(), 3);
    await page.getByRole("button", { name: `Ver las ${realSnapshot.rules.length} reglas` }).waitFor();
    assert.equal(await page.locator(".flow-segment").count(), 0);
  } else {
    assert.equal(await page.locator(".flow-legend li").count(), 3);
    assert.equal(await page.locator(".upcoming").count(), 5);
    assert.equal(await page.locator(".kpi", { hasText: "Próximos 7 días" }).locator(".kpi-value").textContent(), "4");
    assert.equal(await page.locator(".kpi-media img").count(), 2);
    await page.getByText("1 decisión pendiente de procesar").waitFor();
  }
}

async function verifyDashboardFocus(page) {
  // Walk the page with the keyboard until focus reaches the dashboard, then check its visible ring.
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press("Tab");
    if (await page.evaluate(() => Boolean(document.activeElement?.closest(".dashboard")))) break;
  }
  const ring = await page.evaluate(() => {
    const node = document.activeElement;
    const style = getComputedStyle(node);
    return { inside: Boolean(node.closest(".dashboard")), visible: node.matches(":focus-visible"),
      drawn: style.outlineStyle !== "none" || style.boxShadow !== "none" };
  });
  assert.deepEqual(ring, { inside: true, visible: true, drawn: true }, "dashboard keyboard focus");
}

/** Nothing in the panel overflows the viewport sideways, and axe finds no WCAG 2.1 A/AA violation. */
async function verifyLayout(page) {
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
  if (!await page.evaluate(() => Boolean(window.axe))) await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () => {
    const result = await window.axe.run({
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return result.violations.map(rule => [rule.id, rule.nodes.map(node => node.target)]);
  });
  assert.deepEqual(violations, [], "WCAG A/AA");
}

async function capture(scenario, width, feedbackState, colorScheme = "light") {
  const page = await browser.newPage({ viewport: { width, height: 900 }, locale: "es-ES", colorScheme });
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => checks.push(`${scenario}/${width}: ${error.message}`));
  page.on("request", request => {
    if (!request.url().startsWith(origin + "/")) checks.push(`External request: ${request.url()}`);
  });
  try {
    await open(page, scenario);
    if (feedbackState) {
      const request = page.getByRole("button", { name: "Crear otra versión" });
      await request.focus();
      await page.keyboard.press("Enter");
      assert.equal(await request.getAttribute("aria-expanded"), "true");
      const feedback = page.getByLabel("Qué quieres cambiar de v2");
      assert.ok(await feedback.evaluate(field => field.matches(":focus-visible")));
      if (feedbackState === "error") {
        await page.getByRole("button", { name: "Enviar cambios" }).click();
        assert.equal(await feedback.getAttribute("aria-invalid"), "true");
      }
    }
    await page.evaluate(() => document.fonts.ready);
    const video = page.locator("video:visible");
    if (await video.count()) {
      await page.getByText("0:05", { exact: true }).waitFor();
      await page.waitForFunction(() => document.querySelector("video")?.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA);
      // Chromium fades its native loading indicator after the first frame is ready.
      await page.waitForTimeout(1000);
      const bounds = await video.boundingBox();
      assert.ok(Math.abs(bounds.width / bounds.height - 9 / 16) < 0.002);
    }
    await page.locator("img").evaluateAll(images => Promise.all(images.map(image => image.decode())));
    if (scenario === "miniaturas") {
      const images = page.locator(".inventory-previews img");
      assert.equal(await images.count(), 2);
      const [first, second] = await images.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
      assert.equal(first, second, "inventory thumbnails should share a row");
    }
    if (scenario === "error-video") assert.equal(await page.locator(".storyboard img").count(), 2);
    if (dashboards.includes(scenario)) await verifyDashboardLayout(page, scenario, width);
    if (scenario === "reglas") {
      assert.equal(await page.getByText("Activa", { exact: true }).count(), 2);
      await page.getByText("Desactivada", { exact: true }).waitFor();
      await page.getByText("Aprendida", { exact: true }).waitFor();
      await page.getByText("Configuración inicial", { exact: true }).waitFor();
    }
    if (scenario === "revision") {
      const navRows = await page.locator("nav button").evaluateAll(buttons =>
        new Set(buttons.map(button => button.getBoundingClientRect().top)).size);
      assert.equal(navRows, 1, "navigation should fit in one row");
      const back = await page.getByRole("button", { name: "Todo el contenido", exact: false }).boundingBox();
      const heading = await page.getByRole("heading", { name: card.title }).boundingBox();
      assert.ok(back.y + back.height <= heading.y, "review heading overlaps navigation");
      const use = await page.getByRole("button", { name: "Usar esta versión" }).boundingBox();
      const request = await page.getByRole("button", { name: "Crear otra versión" }).boundingBox();
      assert.equal(use.y, request.y);
      assert.equal(use.height, request.height);
      const player = await page.locator(".player").boundingBox();
      const storyboard = await page.locator(".storyboard").boundingBox();
      assert.equal(player.x, storyboard.x);
      assert.equal(player.width, storyboard.width);
      assert.ok(await page.locator(".technical code").isHidden());
      assert.ok(await page.locator(".detail-heading .duration").isVisible());
    }
    await verifyLayout(page);
    await page.screenshot({
      animations: "disabled",
      path: fileURLToPath(new URL(`${scenario}${feedbackState ? `-comentario-${feedbackState}` : ""}${colorScheme === "dark" ? "-oscuro" : ""}-${width}.png`, screenshots)),
      fullPage: true,
    });
    captured += 1;
    if (dashboards.includes(scenario)) await verifyDashboardFocus(page);
  } catch (error) {
    checks.push(`${scenario}/${width}${feedbackState ? `/${feedbackState}` : ""}/${colorScheme}: ${error.message}`);
  } finally {
    await page.close();
  }
}

async function verifyReview(use, learnRule = false) {
  const page = await browser.newPage({ viewport: { width: 360, height: 900 } });
  try {
    await open(page, "revision");
    const video = page.locator("video");
    assert.equal(await video.evaluate(player => player.controls && player.playsInline), true);
    await video.evaluate(player => { player.muted = true; return player.play(); });
    await page.waitForFunction(() => document.querySelector("video")?.currentTime > 0);
    await video.evaluate(player => player.pause());
    if (use) {
      await page.getByRole("button", { name: "Usar esta versión" }).click({ clickCount: 2 });
    } else {
      await page.getByRole("button", { name: "Crear otra versión" }).click();
      await page.getByRole("button", { name: "Enviar cambios" }).click();
      await page.getByText("Describe los cambios antes de enviarlos.").waitFor();
      await page.getByLabel("Qué quieres cambiar de v2").fill("  Mantener el plano del horno.  ");
      if (learnRule) await page.getByLabel("Guardar como regla").check();
      await page.getByRole("button", { name: "Enviar cambios" }).click({ clickCount: 2 });
    }
    await page.getByText("Decisión guardada.", { exact: false }).waitFor();
    assert.equal(await page.locator(".detail-heading .duration").textContent(), "0:05");
    const queue = await action(page, "get_pending_decisions");
    const [decision] = queue.decisions;
    assert.equal(queue.businessId, snapshot.business.id);
    assert.deepEqual(queue.decisions, [{
      contentId: card.contentId, revision: card.revision, decisionId: decision.decisionId, at: decision.at,
      decision: use ? "use_revision" : "request_changes",
      ...(!use && { mode: "new", feedback: "Mantener el plano del horno.", learnRule }),
    }]);
    assert.ok(Number.isSafeInteger(decision.decisionId));
    await page.reload();
    await page.getByText("Decisión guardada.", { exact: false }).waitFor();
    assert.deepEqual(await action(page, "get_pending_decisions"), queue);
    assert.equal(await page.getByRole("button", { name: "Usar esta versión" }).count(), 0);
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

/**
 * The version flow end to end, with the agent played by panel actions: v1 in use, the person
 * creates v2, v1 stays in use while v2 renders and once it is ready, the person uses v2 and,
 * after its high quality file, v2 is the one in use. Each step leaves a capture.
 */
async function verifyVersions() {
  const page = await browser.newPage({ viewport: { width: 480, height: 1100 }, locale: "es-ES" });
  page.setDefaultTimeout(5000);
  const businessId = snapshot.business.id;
  const heading = page.locator(".detail-heading");
  const shot = name => page.screenshot({ animations: "disabled", fullPage: true,
    path: fileURLToPath(new URL(`versiones-${name}-480.png`, screenshots)) });
  let minute = 20;
  const show = async version => {
    const updatedAt = `2026-12-11T12:${minute++}:00Z`;
    const answer = await action(page, "upsert_content", { ...version, businessId, storyboardFiles, updatedAt });
    assert.equal(answer.ok, true, JSON.stringify(answer));
    // A reworked version keeps its file names, so the player URL follows updatedAt.
    if (await page.locator(".review-detail video").count()) {
      await page.waitForFunction(stamp => document.querySelector("video")?.src.includes(encodeURIComponent(stamp)), updatedAt);
    }
    return { ...version, updatedAt };
  };
  const answerDecision = async expected => {
    const { decisions: [decision] } = await action(page, "get_pending_decisions", { businessId });
    assert.deepEqual({ ...decision, decisionId: undefined, at: undefined }, { ...expected, decisionId: undefined, at: undefined });
    const ack = await action(page, "ack_decisions", { businessId, decisions: [{
      contentId: decision.contentId, revision: decision.revision, decisionId: decision.decisionId, outcome: "applied" }] });
    assert.equal(ack.ok, true);
  };
  try {
    await open(page, "contenido");
    const v1 = { ...card, revision: 1, revisionId: "rev_fuoco_01_1", inUseRevisionId: "rev_fuoco_01_1" };
    assert.equal((await action(page, "remove_content", { businessId, contentId: card.contentId })).ok, true);
    await show(v1);
    await action(page, "focus_content", { businessId, contentId: card.contentId, autoplay: false });
    await heading.getByText("En uso", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Usar esta versión" }).count(), 0);
    await page.getByRole("button", { name: "Crear otra versión" }).click();
    const mode = page.getByLabel("Dónde aplicar los cambios");
    assert.equal(await mode.inputValue(), "new");
    assert.equal(await mode.locator("option[value=replace]").isDisabled(), true);
    await page.getByText("Esta versión está en uso", { exact: true }).waitFor();
    await page.getByLabel("Qué quieres cambiar de v1").fill("Empieza con la pizza entrando al horno.");
    await shot("1-v1-en-uso");
    await page.getByRole("button", { name: "Enviar cambios" }).click();
    await page.getByText("Decisión guardada.", { exact: false }).waitFor();
    await answerDecision({ contentId: card.contentId, revision: 1, decision: "request_changes", mode: "new",
      feedback: "Empieza con la pizza entrando al horno.", learnRule: false });

    const v2 = { ...v1, revision: 2, revisionId: "rev_fuoco_01_2", status: "rendering" };
    await show(v2);
    await heading.getByText("Generando", { exact: true }).waitFor();
    await page.getByText("Se está generando la vista previa de esta versión.").waitFor();
    assert.equal(await heading.getByText("En uso", { exact: true }).count(), 0);
    await shot("2-v2-generando");
    await show({ ...v2, status: "ready" });
    await page.getByText("Otra versión sigue en uso.").waitFor();
    assert.equal(await heading.getByText("En uso", { exact: true }).count(), 0);
    await page.getByRole("button", { name: "Crear otra versión" }).click();
    // v2 is not in use yet, so it can still be reworked in place.
    assert.equal(await page.getByLabel("Dónde aplicar los cambios").locator("option[value=replace]").isDisabled(), false);
    await page.getByRole("button", { name: "Crear otra versión" }).click();
    await shot("3-v2-lista-v1-en-uso");

    await page.getByRole("button", { name: "Usar esta versión" }).click();
    await page.getByText("Decisión guardada.", { exact: false }).waitFor();
    await answerDecision({ contentId: card.contentId, revision: 2, decision: "use_revision" });
    await show({ ...v2, status: "ready", pendingUseRevisionId: v2.revisionId });
    await heading.getByText("Preparando alta calidad", { exact: true }).waitFor();
    await page.getByText("La versión en uso no cambia hasta que termine.", { exact: false }).waitFor();
    await shot("4-v2-preparando");
    await show({ ...v2, status: "ready", inUseRevisionId: v2.revisionId });
    await heading.getByText("En uso", { exact: true }).waitFor();
    await page.getByText("Es la versión en uso.").waitFor();
    assert.equal(await page.getByRole("button", { name: "Usar esta versión" }).count(), 0);
    await page.getByRole("button", { name: "Crear otra versión" }).waitFor();
    await shot("5-v2-en-uso");
  } finally {
    await page.close();
  }
}

/**
 * A video uploaded as the next version, with the agent played by panel actions: the person gives the path of the
 * video on the computer running the agent, the agent processes it while v1 stays in use, v2 arrives marked
 * "Subida" with its notices, cannot be reworked, starts another version from v1, and is in use at once.
 * A content with only uploaded videos can only get another upload. Each step leaves a capture.
 */
async function verifyUpload() {
  const page = await browser.newPage({ viewport: { width: 480, height: 1100 }, locale: "es-ES" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const businessId = snapshot.business.id;
  const heading = page.locator(".detail-heading");
  const shot = async name => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => !document.querySelector("video") ||
      document.querySelector("video").readyState >= HTMLMediaElement.HAVE_CURRENT_DATA);
    await page.screenshot({ animations: "disabled", fullPage: true,
      path: fileURLToPath(new URL(`subida-${name}-480.png`, screenshots)) });
  };
  let minute = 40;
  const show = async version => {
    const answer = await action(page, "upsert_content", { ...version, businessId, storyboardFiles, updatedAt: `2026-12-11T12:${minute++}:00Z` });
    assert.equal(answer.ok, true, JSON.stringify(answer));
  };
  const answerDecision = async expected => {
    const { decisions: [decision] } = await action(page, "get_pending_decisions", { businessId });
    assert.deepEqual({ ...decision, decisionId: undefined, at: undefined }, { ...expected, decisionId: undefined, at: undefined });
    const ack = await action(page, "ack_decisions", { businessId, decisions: [{
      contentId: decision.contentId, revision: decision.revision, decisionId: decision.decisionId, outcome: "applied" }] });
    assert.equal(ack.ok, true);
  };
  try {
    await open(page, "contenido");
    const v1 = { ...card, revision: 1, revisionId: "rev_fuoco_01_1", inUseRevisionId: "rev_fuoco_01_1" };
    assert.equal((await action(page, "remove_content", { businessId, contentId: card.contentId })).ok, true);
    await show(v1);
    await action(page, "focus_content", { businessId, contentId: card.contentId, autoplay: false });
    await heading.getByText("En uso", { exact: true }).waitFor();

    // One form at a time: "Subir vídeo" closes the changes form.
    const request = page.getByRole("button", { name: "Crear otra versión" });
    const upload = page.getByRole("button", { name: "Subir vídeo" });
    await request.click();
    await upload.click();
    assert.deepEqual([await request.getAttribute("aria-expanded"), await upload.getAttribute("aria-expanded")], ["false", "true"]);
    const path = page.getByLabel("Ruta del vídeo en el equipo de Deska");
    assert.ok(await path.evaluate(field => field === document.activeElement));
    await path.fill("final.mp4");
    await page.getByRole("button", { name: "Enviar ruta" }).click();
    await page.getByText("Escribe la ruta completa de un vídeo MP4 o MOV de ese equipo.").waitFor();
    assert.equal(await path.getAttribute("aria-invalid"), "true");
    assert.deepEqual((await action(page, "get_pending_decisions", { businessId })).decisions, []);
    await path.fill("C:\\Users\\Ana\\Videos\\final.mp4");
    await page.getByText("Será v2.", { exact: false }).waitFor();
    await verifyLayout(page);
    await shot("1-ruta");
    await page.getByRole("button", { name: "Enviar ruta" }).click();
    await page.getByText("Decisión guardada.", { exact: false }).waitFor();
    await answerDecision({ contentId: card.contentId, revision: 1, decision: "upload_version", path: "C:\\Users\\Ana\\Videos\\final.mp4" });

    // The agent processes the video: v1 is still the version shown and in use.
    await show({ ...v1, status: "rendering", processingUpload: true });
    await heading.getByText("Procesando vídeo", { exact: true }).waitFor();
    await heading.getByText("En uso", { exact: true }).waitFor();
    await page.getByText("La versión nueva aparecerá cuando termine; la versión en uso no cambia.", { exact: false }).waitFor();
    assert.equal(await upload.count(), 0, "nothing else starts while the video is processed");
    await shot("2-procesando");

    const v2 = { ...v1, revision: 2, revisionId: "rev_fuoco_01_2", status: "ready", uploaded: true, planBase: 1,
      uploadNotes: "El vídeo no tiene audio.\nConvertido a H.264 para que se vea bien en redes" };
    await show(v2);
    await heading.getByText("Subida", { exact: true }).waitFor();
    assert.equal(await heading.getByText("En uso", { exact: true }).count(), 0);
    const notes = page.getByRole("list", { name: "Avisos del vídeo subido" }).getByRole("listitem");
    assert.deepEqual(await notes.allTextContents(), ["El vídeo no tiene audio.", "Convertido a H.264 para que se vea bien en redes"]);
    await page.getByText("Crear otra versión parte de v1, la última versión generada.").waitFor();
    await request.click();
    const mode = page.getByLabel("Dónde aplicar los cambios");
    assert.equal(await mode.locator("option[value=replace]").isDisabled(), true);
    await page.getByText("Esta versión es un vídeo subido", { exact: true }).waitFor();
    await page.getByLabel("Qué quieres cambiar de v1").waitFor();
    await verifyLayout(page);
    await shot("3-v2-subida");

    // Its file is already the published one, so it is in use without a high quality render.
    await page.getByRole("button", { name: "Usar esta versión" }).click();
    await page.getByText("Decisión guardada.", { exact: false }).waitFor();
    await answerDecision({ contentId: card.contentId, revision: 2, decision: "use_revision" });
    await show({ ...v2, inUseRevisionId: v2.revisionId });
    await heading.getByText("En uso", { exact: true }).waitFor();
    await heading.getByText("Subida", { exact: true }).waitFor();
    assert.equal(await page.locator("#panel").getByText("Preparando alta calidad", { exact: false }).count(), 0);
    await page.getByText("Es la versión en uso.").waitFor();
    await shot("4-v2-en-uso");

    const onlyUploads = { ...snapshot.contents[1], status: "ready", revisionId: "rev_fuoco_02_1", uploaded: true,
      videoFile: card.videoFile, posterFile: card.posterFile };
    await show(onlyUploads);
    await action(page, "focus_content", { businessId, contentId: onlyUploads.contentId, autoplay: false });
    await page.getByText("Este contenido solo tiene vídeos subidos. Sube otro vídeo para crear otra versión.").waitFor();
    assert.equal(await request.isDisabled(), true);
    assert.equal(await upload.isDisabled(), false);
    await verifyLayout(page);
    await shot("5-solo-subidas");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

/** Activates a control from the keyboard and expects focus on the heading of the view it opens. */
async function openWithKeyboard(page, control, heading) {
  await control.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(name => {
    const node = document.activeElement;
    return node?.matches("main h2") && node.textContent === name;
  }, heading);
}

async function verifyDashboardFlows() {
  const page = await browser.newPage({ viewport: { width: 480, height: 900 }, locale: "es-ES" });
  page.setDefaultTimeout(5000);
  const home = () => page.getByRole("button", { name: "Inicio" }).click();
  const dashCard = title => page.locator(".dash-card", { hasText: title });
  try {
    await open(page, "dashboard-real");
    await page.getByRole("button", { name: "Sube material" }).click();
    const dialog = page.getByRole("dialog", { name: "Subir contenido" });
    await dialog.getByLabel("Ruta de la carpeta").waitFor();
    await dialog.getByRole("button", { name: "Cerrar" }).click();
    await openWithKeyboard(page, page.getByRole("button", { name: `Ver las ${realSnapshot.rules.length} reglas` }), "Reglas");
    await home();
    await openWithKeyboard(page, page.getByRole("button", { name: "Ver calendario" }), "Calendario");
    await home();
    await openWithKeyboard(page, page.getByRole("button", { name: "Abrir calendario" }), "Calendario");
    await home();
    await openWithKeyboard(page, page.getByRole("button", { name: "Generar sitio web" }), "Sitio web");
    await page.getByText("Solicitud guardada.", { exact: false }).waitFor();
    assert.equal((await action(page, "get_website_request")).request.businessId, realSnapshot.business.id);
    await home();
    await openWithKeyboard(page, page.getByRole("button", { name: "Ver estado del sitio web" }), "Sitio web");
    await action(page, "set_rules", { businessId: realSnapshot.business.id, rules: [] });
    for (const index of [0, 1]) {
      // With no active rules, both the KPI link and the empty rules block offer the way to Reglas.
      await home();
      await openWithKeyboard(page, page.getByRole("button", { name: "Ver reglas", exact: true }).nth(index), "Reglas");
    }

    await open(page, "dashboard-datos");
    // A piece outside "Últimas piezas" still titles its upcoming publication.
    const upcomingOnly = dashboardSnapshot().contents.find(item => item.contentId === "cnt_fuoco_07");
    await page.locator(".upcoming").getByRole("button", { name: upcomingOnly.title }).waitFor();
    assert.equal((await action(page, "upsert_content", { ...upcomingOnly, title: "La pala nuova", businessId: snapshot.business.id })).ok, true);
    await page.locator(".upcoming").getByRole("button", { name: "La pala nuova" }).waitFor();
    await openWithKeyboard(page, page.getByRole("button", { name: "Ver contenido" }), "Contenido");
    await home();
    await openWithKeyboard(page, page.getByRole("button", { name: "Revisar", exact: true }), "Margherita in 90 secondi");
    await openWithKeyboard(page, page.getByRole("button", { name: "Todo el contenido" }), "Contenido");
    await home();
    await openWithKeyboard(page, dashCard("Próximas publicaciones").getByRole("button", { name: "Ver todo" }), "Calendario");
    await home();
    await openWithKeyboard(page, dashCard("Últimas piezas").getByRole("button", { name: "Ver todo" }), "Contenido");
    await home();
    await dashCard("Últimas piezas").getByRole("button", { name: card.title }).click();
    await page.getByRole("heading", { name: card.title }).waitFor();
    await page.getByRole("button", { name: "Inicio" }).click();
    await page.getByRole("button", { name: "Crear pieza", exact: true }).click();
    await page.getByRole("dialog", { name: "Crear pieza" }).getByLabel("Título").waitFor();
  } finally {
    await page.close();
  }
}

async function verifyCalendarDates() {
  const page = await browser.newPage({ locale: "es-ES" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const entry = date => ({ date, contentId: card.contentId, platform: "Instagram", status: "proposed" });
  try {
    await open(page, "dashboard-real");
    for (const date of ["2026-13-01", "2026-12-32", "2099-00-10"]) {
      const answer = await action(page, "set_calendar", { businessId: realSnapshot.business.id, entries: [entry(date)] });
      assert.deepEqual(answer, { ok: false, error: "invalid" }, date);
    }
    // A calendar saved before dates were validated must not stop Inicio from drawing.
    await page.evaluate(entries => {
      const key = "mos-test:dashboard-real:workspace";
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), calendar: entries }));
    }, [entry("2026-13-01"), entry("2026-12-32"), entry("2099-00-10")]);
    await page.reload();
    await page.locator(".kpi", { hasText: "Próximos 7 días" }).getByText("Nada programado").waitFor();
    assert.ok(await page.getByText("No se pudo consultar el estado guardado.").isHidden());
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function verifyMidnight() {
  const page = await browser.newPage({ locale: "es-ES", timezoneId: "Europe/Madrid" });
  page.setDefaultTimeout(5000);
  try {
    await page.clock.install({ time: new Date("2026-12-11T23:59:00+01:00") });
    await open(page, "dashboard-real");
    await action(page, "set_calendar", { businessId: realSnapshot.business.id, entries: [
      { date: "2026-12-11", contentId: card.contentId, platform: "Instagram", status: "proposed" },
    ] });
    const week = page.locator(".kpi", { hasText: "Próximos 7 días" });
    await week.getByText("Siguiente:", { exact: false }).waitFor();
    assert.equal(await week.locator(".kpi-value").textContent(), "1");
    // No event arrives after midnight: Inicio has to move to the new day by itself.
    await page.clock.fastForward(2 * 60_000);
    await week.getByText("Nada programado").waitFor();
    assert.equal(await week.locator(".kpi-value").textContent(), "0");
  } finally {
    await page.close();
  }
}

async function verifyDeadline() {
  const page = await browser.newPage();
  try {
    await open(page, "inventario");
    const before = await action(page, "get_panel_state");
    await page.clock.install();
    await page.evaluate(() => {
      const storage = window.deska.storage;
      const read = storage.get;
      storage.get = key => new Promise(resolve => {
        window.releasePanelRead = () => {
          storage.get = read;
          resolve(read.call(storage, key));
        };
      });
    });
    const answer = action(page, "remove_content", {
      businessId: snapshot.business.id, contentId: card.contentId,
    });
    await page.waitForFunction(() => typeof window.releasePanelRead === "function");
    await page.clock.fastForward(27_001);
    assert.deepEqual(await answer, { ok: false, error: "failed" });
    await page.getByText("No se pudo completar la acción.", { exact: false }).waitFor();
    await page.evaluate(() => window.releasePanelRead());
    assert.deepEqual(await action(page, "get_panel_state"), before);
    await page.getByRole("alert").waitFor({ state: "hidden" });
  } finally {
    await page.close();
  }
}

try {
  assert.deepEqual(Object.keys(expected).sort(), Object.keys(scenarios).sort());
  await verifyDeadline();
  await mkdir(screenshots, { recursive: true });
  for (const width of [360, 480, 1200]) {
    for (const scenario of Object.keys(scenarios)) await capture(scenario, width);
    await capture("revision", width, "abierto");
    await capture("revision", width, "error");
    for (const scenario of dashboards) await capture(scenario, width, undefined, "dark");
  }
  assert.deepEqual(checks, []);
  await verifyDashboardFlows();
  await verifyCalendarDates();
  await verifyMidnight();
  await verifyReview(true);
  await verifyReview(false);
  await verifyReview(false, true);
  await verifyVersions();
  await verifyUpload();
  const page = await browser.newPage();
  await open(page, "error-almacenamiento");
  await page.getByRole("button", { name: "Volver a consultar" }).click();
  await page.getByText("Aún no hay un negocio conectado").waitFor();
  await action(page, "set_snapshot", snapshot);
  const heading = page.getByRole("heading", { name: snapshot.business.name });
  const before = await action(page, "get_panel_state");
  for (const { name } of manifest.agent.actions) {
    const invalid = await action(page, name, null);
    assert.deepEqual(invalid, failureAnswer(name, "invalid"), name);
    assert.ok(isActionAnswer(name, invalid), name);
    await page.getByRole("alert").getByText("La acción recibió datos no válidos.", { exact: false }).waitFor();
    assert.ok(await heading.isVisible(), name);
  }
  assert.deepEqual(await action(page, "get_panel_state"), before);
  await page.getByRole("alert").waitFor({ state: "hidden" });
  await open(page, "error-video");
  await page.getByRole("button", { name: "Reintentar vídeo" }).click();
  await page.getByText(expected["error-video"], { exact: false }).waitFor();
  await action(page, "upsert_content", card);
  await page.getByText("0:05", { exact: true }).waitFor();
  await page.close();
  console.log(`Captured ${captured} layouts. Dashboard flows and focus, calendar dates, the midnight refresh, review, the version flow, the uploaded version, playback, storage recovery, action errors and the deadline passed.`);
} finally {
  await browser.close();
  server.close();
}
