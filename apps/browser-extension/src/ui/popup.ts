import { Platform } from "../contract.ts";
import { platformNames, statusNames } from "../state.ts";
import type { CommandResponse, SyncResponse } from "../state.ts";
import { connectionLabel, element, friendlyDate, get, observeState, runCommand, send } from "./common.ts";

const sync = get<HTMLButtonElement>("sync");
const feedback = get("feedback");
const rows = new Map(Platform.options.map((platform) => {
  const row = element("li");
  const status = element("span", "network-status");
  const copy = element("div", "network-copy");
  copy.append(element("span", "network-name", platformNames[platform]), status);
  const toggle = element("input", "switch");
  toggle.type = "checkbox";
  toggle.setAttribute("role", "switch");
  toggle.setAttribute("aria-label", `Leer estadísticas de ${platformNames[platform]}`);
  toggle.disabled = true;
  toggle.addEventListener("change", async () => {
    toggle.disabled = true;
    try {
      const response = await send<CommandResponse>({ type: "mos.toggle", platform, enabled: toggle.checked });
      feedback.textContent = response.ok ? `Preferencia de ${platformNames[platform]} guardada.` : response.reason ?? "No se pudo guardar la preferencia.";
    } catch {
      feedback.textContent = "No se pudo guardar la preferencia.";
    }
    await refresh();
  });
  row.append(copy, toggle);
  get("networks").append(row);
  return [platform, { status, toggle }] as const;
}));

const refresh = observeState((state) => {
  connectionLabel(state);
  const latest = state.history[0];
  get("last-run").textContent = latest ? friendlyDate(latest.finishedAt ?? latest.startedAt) : "Sin lecturas todavía";
  const nextTime = state.preferences.dailyOverride ?? state.configuredTime;
  get("summary-caption").textContent = state.running ? "Lectura en curso…"
    : latest?.message ?? (state.paired ? `Horario diario · ${nextTime}` : "Empareja la extensión para activar la lectura.");
  for (const [platform, { status, toggle }] of rows) {
    const enabled = state.preferences.enabled[platform] !== false;
    const result = latest?.results.find((entry) => entry.platform === platform);
    toggle.checked = enabled;
    toggle.disabled = state.running;
    status.dataset.status = enabled ? result?.status ?? "" : "skipped";
    status.textContent = !enabled ? "Desactivada" : result ? `${result.status === "ok" ? "✓ " : ""}${statusNames[result.status]}` : "Sin datos";
  }
  sync.disabled = !state.paired || state.running || feedback.dataset.pending === "true";
  sync.textContent = state.running ? "Actualizando…" : "Actualizar ahora";
  if (!state.running && feedback.textContent === "Lectura iniciada.") feedback.textContent = "Lectura finalizada. Consulta el registro.";
}, feedback);

sync.addEventListener("click", () => void runCommand(sync, feedback, "Iniciando lectura…", async () => {
  const response = await send<SyncResponse>({ type: "mos.sync_now" });
  if (response.started) return "Lectura iniciada.";
  if (response.reason === "no_window") return "Abre una ventana normal para actualizar las estadísticas.";
  if (response.reason === "busy") return "Ya hay una operación en curso.";
  if (response.reason === "unpaired") return "Empareja la extensión antes de actualizar.";
  return "No se pudo iniciar la lectura.";
}, refresh));
