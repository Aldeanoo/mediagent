import { card, dashboardSnapshot, job, realSnapshot, ruleAttachments, rules, scenarios, snapshot, storyboardFiles, website } from "./fixtures.js";
import { createStore, enqueueDecision } from "../state.js";

const listeners = new Map();
const responses = new Map();
const params = new URLSearchParams(location.search);
const requestedScenario = params.get("caso") ?? document.body.dataset.scenario;
const scenario = Object.hasOwn(scenarios, requestedScenario) ? requestedScenario : "sin-snapshot";
const storagePrefix = "mos-test:" + scenario + ":";
const output = document.querySelector("#result");
const fixtures = document.querySelector("#fixtures");
const picker = document.querySelector("#scenario");
document.querySelector(".harness").hidden = params.get("solo") === "1" || document.body.hasAttribute("data-panel-only");
for (const [id, label] of Object.entries(scenarios)) picker.append(new Option(label, id));
picker.value = scenario;
picker.addEventListener("change", () => {
  params.set("caso", picker.value);
  location.search = params;
});
let callNumber = 0;
let connected = true;
let failRead = scenario === "error-almacenamiento";
let slowRead = scenario === "cargando";
const alternate = {
  ...snapshot, business: { ...snapshot.business, id: "biz_other_test", name: "Negocio de prueba B" },
};

function emit(event, payload) {
  listeners.get(event)?.forEach(listener => listener(payload));
}

window.deska = {
  on(event, listener) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(listener);
    return () => listeners.get(event)?.delete(listener);
  },
  async ready() {
    queueMicrotask(() => emit("agent.connected", { tasks: Number(connected) }));
    return {
      place: "panel", panel: { dev: true }, permissions: ["agent", "notify"],
      visibility: { visible: true, idle: false }, theme: { mode: "light" },
    };
  },
  // Browser-only persistence for the simulated SDK.
  storage: {
    async get(key) {
      if (failRead) {
        failRead = false;
        throw new Error("Fallo de lectura simulado");
      }
      if (slowRead) {
        slowRead = false;
        await new Promise(resolve => setTimeout(resolve, 5000));
      }
      return JSON.parse(localStorage.getItem(storagePrefix + key) ?? "null");
    },
    async set(key, value) { localStorage.setItem(storagePrefix + key, JSON.stringify(value)); return true; },
    async remove(key) { localStorage.removeItem(storagePrefix + key); return true; },
  },
  agent: {
    async offer(value) {
      output.textContent = value.text ?? "";
      return !!value.text;
    },
    async respond(callId, result) {
      responses.get(callId)?.(result);
      return true;
    },
  },
  async notify(notice) {
    output.textContent = "Aviso simulado: " + notice.body;
    return true;
  },
};

export function call(action, input = {}) {
  const callId = String(++callNumber);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      responses.delete(callId);
      reject(new Error("La acción agotó el tiempo de respuesta."));
    }, 30_000);
    responses.set(callId, result => {
      clearTimeout(timer);
      responses.delete(callId);
      output.textContent = action + "\n" + JSON.stringify(result, null, 2);
      resolve(result);
    });
    emit("agent.action", { callId, action, input: structuredClone(input) });
  });
}

function exampleButton(label, run) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button button-outline button-sm";
  button.textContent = label;
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await run();
    } catch (error) {
      output.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  fixtures.append(button);
}

const { start } = await import("../panel.js");
start(window.deska, document.querySelector("#panel"), window.resolveHarnessAsset);

const catalog = { businessId: snapshot.business.id,
  campaigns: [{ id: "cmp_fuoco_demo", name: "Fuoco Lento · Reels de cocina" }],
  assets: [{ id: "ast_fuoco_oven", name: "IMG_1439.MOV" }, { id: "ast_fuoco_dough", name: "IMG_1440.MOV" }],
};

async function loadScenario() {
  if (["sin-snapshot", "cargando", "error-almacenamiento"].includes(scenario) ||
      localStorage.getItem(storagePrefix + "workspace")) return;
  if (scenario === "dashboard-real") {
    // The real business has no intake catalog yet, so none is loaded.
    await call("set_snapshot", structuredClone(realSnapshot));
    return;
  }
  if (scenario === "dashboard-datos") {
    await call("set_snapshot", dashboardSnapshot());
    await call("set_intake_catalog", catalog);
    const store = createStore(deska.storage);
    await store.transaction(state => enqueueDecision(state, card, "use_revision"));
    await call("get_panel_state");
    return;
  }
  const projection = structuredClone(snapshot);
  if (scenario === "miniaturas") projection.inventory.thumbnailFiles = storyboardFiles;
  if (scenario === "sin-contenidos") {
    projection.contents = [];
    projection.calendar = [];
    projection.jobs = [];
  }
  if (scenario === "trabajo-fallido") projection.jobs = [{
    ...job, status: "failed", label: "No se pudo leer el archivo de origen. Comprueba que la carpeta siga disponible.",
  }];
  if (scenario === "reglas") projection.rules = rules;
  await call("set_snapshot", projection);
  await call("set_intake_catalog", catalog);
  if (scenario === "reglas") {
    await call("set_rules", { businessId: snapshot.business.id, rules, attachments: ruleAttachments });
  }
  if (["revision", "en-uso", "preparando", "pendiente", "cola", "no-aplicada", "error-video"].includes(scenario)) {
    const use = { "en-uso": { inUseRevisionId: card.revisionId },
      preparando: { inUseRevisionId: "rev_fuoco_01_1", pendingUseRevisionId: card.revisionId } }[scenario];
    await call("upsert_content", { ...card, ...use, storyboardFiles,
      videoFile: scenario === "error-video" ? "media/ausente.mp4" : card.videoFile });
    if (["pendiente", "cola", "no-aplicada"].includes(scenario)) {
      const store = createStore(deska.storage);
      await store.transaction(state => enqueueDecision(state, card, "request_changes", "Dejar un segundo más al plano del horno.", true));
      if (scenario === "no-aplicada") await resolveFirstDecision("rejected");
    }
    if (scenario === "cola") await call("get_panel_state");
    else await call("focus_content", { contentId: card.contentId, autoplay: false });
  }
  if (scenario === "web") await call("set_website", website);
  const target = { "sin-contenidos": "Contenido", contenido: "Contenido",
    calendario: "Calendario", reglas: "Reglas", web: "Sitio web" }[scenario];
  if (target) [...document.querySelectorAll("nav button")].find(button => button.textContent === target)?.click();
}

await loadScenario();

exampleButton("Cargar ejemplo", async () => {
  const answer = await call("set_snapshot", snapshot);
  if (answer.ok) await call("upsert_content", { ...card, storyboardFiles });
});
exampleButton("Abrir vídeo", () => call("focus_content", { contentId: card.contentId, autoplay: true }));
exampleButton("Vídeo ausente", async () => {
  const answer = await call("upsert_content", { ...card, videoFile: "media/ausente.mp4", storyboardFiles });
  if (answer.ok) await call("focus_content", { contentId: card.contentId, autoplay: false });
});
exampleButton("Completar trabajo", () => call("set_job", { ...job, status: "completed", progress: 1 }));
exampleButton("Actualizar reglas", () => call("set_rules", { rules: snapshot.rules }));
exampleButton("Actualizar calendario", () => call("set_calendar", { entries: snapshot.calendar }));
exampleButton("Leer estado", () => call("get_panel_state"));
exampleButton("Leer decisiones", () => call("get_pending_decisions"));
async function resolveFirstDecision(outcome) {
  const { businessId, decisions: [first] } = await call("get_pending_decisions");
  if (!first) return;
  const { contentId, revision, decisionId } = first;
  await call("ack_decisions", { businessId, decisions: [{ contentId, revision, decisionId, outcome }] });
}
exampleButton("Confirmar decisión", () => resolveFirstDecision("applied"));
exampleButton("Rechazar decisión", () => resolveFirstDecision("rejected"));
exampleButton("Marcar decisión desfasada", () => resolveFirstDecision("stale"));
exampleButton("Cambiar al negocio B", () => call("set_snapshot", alternate));
exampleButton("Retirar ficha", () => call("remove_content", { contentId: card.contentId }));
exampleButton("Entrada inválida", () => call("upsert_content", { ...card, videoFile: "media/../privado.mp4" }));
exampleButton("Conectar / desconectar agente", () => {
  connected = !connected;
  emit("agent.connected", { tasks: Number(connected) });
});
exampleButton("Reiniciar panel de prueba", async () => {
  await deska.storage.remove("workspace");
  location.reload();
});
