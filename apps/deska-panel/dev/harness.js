import { card, job, snapshot, storyboardFiles } from "./fixtures.js";

const listeners = new Map();
const responses = new Map();
const storagePrefix = "mos-test:";
const output = document.querySelector("#result");
const fixtures = document.querySelector("#fixtures");
let callNumber = 0;
let connected = true;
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
    async get(key) { return JSON.parse(localStorage.getItem(storagePrefix + key) ?? "null"); },
    async set(key, value) { localStorage.setItem(storagePrefix + key, JSON.stringify(value)); return true; },
    async remove(key) { localStorage.removeItem(storagePrefix + key); return true; },
  },
  agent: {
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

function call(action, input = {}) {
  const callId = String(++callNumber);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      responses.delete(callId);
      reject(new Error("La acción agotó el tiempo de respuesta."));
    }, 3000);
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
