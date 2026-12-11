import type { InternalRequest, UiState } from "../state.ts";

export function get<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing view element: ${id}`);
  return element as T;
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function send<T>(message: InternalRequest): Promise<T> {
  return chrome.runtime.sendMessage(message);
}

export function connectionLabel(state: UiState): void {
  const status = get("pair-status");
  status.textContent = state.paired ? "Emparejada" : "Sin emparejar";
  status.dataset.paired = String(state.paired);
}

export function showVersion(): void {
  const target = document.getElementById("extension-version");
  if (!target) return;
  const version = chrome.runtime.getManifest().version;
  target.textContent = `v${version}`;
}

const dateFormat = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });
const timeFormat = new Intl.DateTimeFormat("es", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const friendlyDate = (date: string) => dateFormat.format(new Date(date));
export const friendlyTime = (date: string) => timeFormat.format(new Date(date));

export function observeState(render: (state: UiState) => void, feedback: HTMLElement): () => Promise<void> {
  let version = 0;
  const update = async () => {
    const request = ++version;
    try {
      const state = await send<UiState>({ type: "mos.ui_state" });
      if (request === version) render(state);
    } catch {
      feedback.textContent = "No se pudo consultar la extensión.";
    }
  };
  chrome.storage.onChanged.addListener((_changes, area) => { if (area === "local") void update(); });
  void update();
  return update;
}

export async function runCommand(
  button: HTMLButtonElement,
  feedback: HTMLElement,
  pending: string,
  submit: () => Promise<string>,
  update: () => Promise<void>,
): Promise<void> {
  button.disabled = true;
  feedback.textContent = pending;
  feedback.dataset.pending = "true";
  try {
    feedback.textContent = await submit();
  } catch {
    feedback.textContent = "No se pudo completar la operación.";
  } finally {
    delete feedback.dataset.pending;
    await update();
  }
}
