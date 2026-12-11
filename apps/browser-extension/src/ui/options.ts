import type { CommandResponse, RunLog } from "../state.ts";
import { pageNames, platformNames, statusNames } from "../state.ts";
import { connectionLabel, element, friendlyDate, friendlyTime, get, observeState, runCommand, send, showVersion } from "./common.ts";

showVersion();

const url = get<HTMLInputElement>("api-url");
const code = get<HTMLInputElement>("pair-code");
const pair = get<HTMLButtonElement>("pair");
const unpair = get<HTMLButtonElement>("unpair");
const customTime = get<HTMLInputElement>("custom-time");
const time = get<HTMLInputElement>("read-time");
const save = get<HTMLButtonElement>("save-time");
const pairFeedback = get("pair-feedback");
const scheduleFeedback = get("schedule-feedback");
const historyList = get("history-list");
let configuredTime = "";
let editableTime = false;
let timeDirty = false;
let previousPairing: boolean | undefined;

const triggerName = { manual: "Manual", daily: "Diaria", startup: "Al abrir el navegador" };

function renderLog(log: RunLog, open: boolean): HTMLDetailsElement {
  const details = element("details", "run");
  details.dataset.runId = log.id;
  details.open = open;
  const summary = element("summary");
  const heading = element("span", "run-title", friendlyDate(log.startedAt));
  const subtitle = element("span", "run-subtitle", `${triggerName[log.trigger]} · ${log.finishedAt ? `${log.accepted} perfiles recibidos` : "En curso"}`);
  summary.append(heading, subtitle);
  details.append(summary);
  const contents = element("div", "run-body");
  if (log.results.length) {
    const results = element("ul", "result-list");
    for (const result of log.results) {
      const item = element("li", "result", `${platformNames[result.platform]} · ${statusNames[result.status]}`);
      item.dataset.status = result.status;
      results.append(item);
    }
    contents.append(results);
  }
  if (log.message) contents.append(element("p", "log-message", log.message));
  if (log.pendingProfiles) contents.append(element("p", "hint", `Perfiles pendientes por límite de páginas · ${log.pendingProfiles}`));
  if (log.warnings) contents.append(element("p", "hint", `Avisos de la API · ${log.warnings}`));
  if (!log.pages.length) contents.append(element("p", "hint", "No se abrieron páginas."));
  else {
    const list = element("ol", "page-list");
    for (const visit of log.pages) {
      const item = element("li");
      const visitTime = element("time", "visit-time", friendlyTime(visit.openedAt));
      visitTime.dateTime = visit.openedAt;
      const body = element("div", "visit-body");
      body.append(element("span", "visit-title", `${platformNames[visit.platform]} · ${pageNames[visit.kind]}`), element("span", "visit-url", visit.url));
      if (visit.message) body.append(element("span", "visit-message", visit.message));
      const status = element("span", "visit-status", statusNames[visit.status]);
      status.dataset.status = visit.status;
      item.append(visitTime, body, status);
      list.append(item);
    }
    contents.append(list);
  }
  details.append(contents);
  return details;
}

const refresh = observeState((state) => {
  connectionLabel(state);
  if (previousPairing !== state.paired) url.value = state.apiBaseUrl;
  previousPairing = state.paired;
  configuredTime = state.configuredTime;
  editableTime = !state.running && scheduleFeedback.dataset.pending !== "true";
  if (!timeDirty) {
    customTime.checked = state.preferences.dailyOverride !== null;
    time.value = state.preferences.dailyOverride ?? state.configuredTime;
  }
  time.disabled = !customTime.checked || !editableTime;
  customTime.disabled = !editableTime;
  save.disabled = !editableTime;
  const connecting = state.running || pairFeedback.dataset.pending === "true";
  const codeField = get("code-field");
  codeField.hidden = state.paired;
  code.required = !state.paired;
  code.disabled = state.paired || connecting;
  pair.hidden = state.paired;
  pair.disabled = state.paired || connecting;
  url.readOnly = state.paired || connecting;
  get("unpair-field").hidden = !state.paired;
  unpair.disabled = connecting;

  const open = new Map([...historyList.querySelectorAll("details")].map((node) => [node.dataset.runId, node.open]));
  const focusedRun = (document.activeElement?.closest("details") as HTMLDetailsElement | null)?.dataset.runId;
  historyList.replaceChildren(...state.history.map((log, index) => renderLog(log, open.get(log.id) ?? index === 0)));
  if (focusedRun) historyList.querySelector<HTMLElement>(`[data-run-id="${CSS.escape(focusedRun)}"] summary`)?.focus();
  get("empty-history").hidden = state.history.length > 0;
}, pairFeedback);

get<HTMLFormElement>("pair-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const submittedCode = code.value.trim();
  if (!submittedCode) {
    pairFeedback.textContent = "Escribe el código de emparejamiento.";
    code.focus();
    return;
  }
  code.value = "";
  void runCommand(pair, pairFeedback, "Emparejando…", async () => {
    const response = await send<CommandResponse>({ type: "mos.pair", apiBaseUrl: url.value, code: submittedCode });
    return response.ok ? "Extensión emparejada." : response.reason ?? "No se pudo emparejar la extensión.";
  }, refresh);
});

unpair.addEventListener("click", () => void runCommand(unpair, pairFeedback, "Desemparejando…", async () => {
  const response = await send<CommandResponse>({ type: "mos.unpair" });
  return response.ok ? "Extensión desemparejada." : response.reason ?? "No se pudo desemparejar la extensión.";
}, refresh));

customTime.addEventListener("change", () => {
  timeDirty = true;
  time.disabled = !customTime.checked || !editableTime;
  if (!customTime.checked) time.value = configuredTime;
});
time.addEventListener("input", () => { timeDirty = true; });
get<HTMLFormElement>("schedule-form").addEventListener("submit", (event) => {
  event.preventDefault();
  void runCommand(save, scheduleFeedback, "Guardando horario…", async () => {
    const response = await send<CommandResponse>({ type: "mos.schedule", dailyOverride: customTime.checked ? time.value : null });
    if (response.ok) timeDirty = false;
    return response.ok ? "Horario guardado." : response.reason ?? "No se pudo guardar el horario.";
  }, refresh);
});
