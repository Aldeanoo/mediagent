import { z } from "zod";
import {
  AnalyticsPlatform,
  ExtensionDailyTime,
  ExtensionExternalRequest as ExternalRequest,
} from "@mos/schemas/analytics-ingest";
import { ApiError, config, pair } from "./api.ts";
import { collectClientMetadata } from "./client-metadata.ts";
import { collect, saveRun, showBadge } from "./collection.ts";
import { DAY_MS, localDay, nextDailySlot } from "./scheduling.ts";
import {
  DEFAULT_API, DEFAULT_TIME, preferencesOf, readState,
} from "./state.ts";
import type { CommandResponse, InternalRequest as InternalRequestType, LocalState, RunLog, SyncResponse, UiState } from "./state.ts";
import { delay, normalWindow, recoveryClose } from "./tabs.ts";

const InternalRequest = z.discriminatedUnion("type", [
  z.object({ type: z.literal("mos.ui_state") }),
  z.object({ type: z.literal("mos.sync_now") }),
  z.object({ type: z.literal("mos.pair"), apiBaseUrl: z.string(), code: z.string().min(1) }),
  z.object({ type: z.literal("mos.unpair") }),
  z.object({ type: z.literal("mos.toggle"), platform: AnalyticsPlatform, enabled: z.boolean() }),
  z.object({ type: z.literal("mos.schedule"), dailyOverride: ExtensionDailyTime.nullable() }),
]);

const ALARM = "mos.daily";
const trustedOrigins = new Set(["http://localhost:3000", "http://127.0.0.1:3000"]);
let active: "sync" | "settings" | undefined;

function setupAlarm(when: number): Promise<void> {
  return chrome.alarms.create(ALARM, { when: Math.max(Date.now() + 500, when) });
}

async function ensureAlarm(state: LocalState): Promise<void> {
  if (!state.connection) return;
  const effective = preferencesOf(state).dailyOverride ?? state.configuredTime ?? DEFAULT_TIME;
  if (state.dailySlot?.time === effective && state.dailySlot.day > (state.completedDay ?? "")) {
    if (!await chrome.alarms.get(ALARM)) await setupAlarm(state.dailySlot.when);
    return;
  }
  const dailySlot = nextDailySlot(effective, new Date(), state.completedDay);
  await chrome.storage.local.set({ dailySlot });
  await setupAlarm(dailySlot.when);
}

const ready = (async () => {
  await chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  await recoveryClose();
  const state = await readState();
  const interrupted = state.history?.[0];
  if (interrupted && !interrupted.finishedAt) {
    await saveRun({ ...interrupted, finishedAt: new Date().toISOString(), message: "El navegador se cerró antes de completar la lectura." });
    await showBadge("!");
  }
  await ensureAlarm(state);
})();

function summary(state: LocalState) {
  const latest = state.connection ? state.history?.[0] : undefined;
  const client = collectClientMetadata();
  return {
    paired: Boolean(state.connection),
    lastRunAt: latest?.finishedAt ?? null,
    lastResults: latest?.results ?? [],
    version: client.extensionVersion,
    browser: client.browser,
    os: client.os,
  };
}

function uiState(state: LocalState): UiState {
  return {
    paired: Boolean(state.connection),
    apiBaseUrl: state.connection?.apiBaseUrl ?? DEFAULT_API,
    configuredTime: state.configuredTime ?? DEFAULT_TIME,
    preferences: preferencesOf(state),
    history: state.history ?? [],
    running: active === "sync" && Boolean(state.history?.[0] && !state.history[0].finishedAt),
  };
}

async function start(trigger: RunLog["trigger"], businessId?: string): Promise<SyncResponse> {
  if (active) {
    if (trigger === "daily") await setupAlarm(Date.now() + 60_000);
    return { started: false, reason: "busy" };
  }
  active = "sync";
  let running = false;
  try {
    await ready;
    const state = await readState();
    const { connection, dailySlot } = state;
    if (!connection) return { started: false, reason: "unpaired" };
    const now = Date.now();
    const lastAttempt = state.history?.[0]?.startedAt;
    const missed = now - (lastAttempt ? Date.parse(lastAttempt) : connection.pairedAt) > DAY_MS;
    const due = Boolean(dailySlot && dailySlot.day > (state.completedDay ?? "") && dailySlot.when <= now);
    if (trigger !== "manual" && !due && !missed) {
      await ensureAlarm(state);
      return { started: false, reason: "not_due" };
    }
    let windowId = await normalWindow();
    if (windowId === undefined && trigger === "startup") {
      // Chromium can activate the service worker slightly before the initial browser window registers.
      for (let attempt = 0; attempt < 4 && windowId === undefined; attempt++) {
        await delay(250);
        windowId = await normalWindow();
      }
    }
    if (windowId === undefined) {
      if (trigger !== "manual") await setupAlarm(Date.now() + 60_000);
      return { started: false, reason: "no_window" };
    }
    if (trigger !== "manual") {
      const completedDay = due && dailySlot ? dailySlot.day : localDay(new Date(now));
      await chrome.storage.local.set({ completedDay });
      await ensureAlarm({ ...state, completedDay });
    }
    const log: RunLog = {
      id: crypto.randomUUID(), startedAt: new Date(now).toISOString(),
      trigger: trigger === "daily" && missed && !due ? "startup" : trigger,
      results: [], pages: [], accepted: 0, warnings: 0, pendingProfiles: 0,
    };
    await saveRun(log);
    running = true;
    void collect(connection, state, windowId, log, businessId)
      .then(async () => ensureAlarm(await readState()))
      .catch(() => showBadge("!"))
      .finally(() => { active = undefined; });
    return { started: true };
  } catch {
    return { started: false, reason: "browser_error" };
  } finally {
    if (!running) active = undefined;
  }
}

async function settings(message: Exclude<InternalRequestType, { type: "mos.ui_state" | "mos.sync_now" }>): Promise<CommandResponse> {
  if (active) return { ok: false, reason: "Hay una operación en curso. Inténtalo cuando termine." };
  active = "settings";
  try {
    await ready;
    const state = await readState();
    const preferences = preferencesOf(state);
    if (message.type === "mos.pair") {
      if (state.connection) return { ok: false, reason: "Desempareja la conexión actual para usar otro código." };
      const connection = await pair(message.apiBaseUrl, message.code.trim());
      const configuration = await config(connection).catch(() => undefined);
      const configuredTime = configuration?.schedule.dailyAtLocal ?? DEFAULT_TIME;
      await chrome.storage.local.set({ connection, configuredTime });
      await ensureAlarm({ ...state, connection, configuredTime });
    } else if (message.type === "mos.unpair") {
      await chrome.storage.local.remove(["connection", "configuredTime", "history", "cursor", "dailySlot", "completedDay"]);
      await chrome.alarms.clear(ALARM);
      await showBadge("");
      await recoveryClose();
    } else if (message.type === "mos.toggle") {
      await chrome.storage.local.set({ preferences: { ...preferences, enabled: { ...preferences.enabled, [message.platform]: message.enabled } } });
    } else {
      const updated = { ...preferences, dailyOverride: message.dailyOverride };
      await chrome.storage.local.set({ preferences: updated });
      await ensureAlarm({ ...state, preferences: updated });
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof ApiError ? error.message : "No se pudo guardar la configuración de la extensión.",
    };
  } finally {
    active = undefined;
  }
}

async function internal(message: InternalRequestType): Promise<UiState | SyncResponse | CommandResponse> {
  if (message.type === "mos.ui_state") {
    await ready;
    return uiState(await readState());
  }
  if (message.type === "mos.sync_now") return start("manual");
  return settings(message);
}

chrome.runtime.onMessage.addListener((message: unknown, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(""))) return false;
  const request = InternalRequest.safeParse(message);
  if (!request.success) {
    respond({ ok: false, reason: "La solicitud de la extensión no es válida." });
    return false;
  }
  void internal(request.data).then(respond, () => respond({ ok: false, reason: "No se pudo consultar la extensión." }));
  return true;
});

chrome.runtime.onMessageExternal.addListener((message: unknown, sender, respond) => {
  if (sender.frameId !== 0 || !sender.origin || !trustedOrigins.has(sender.origin) || !sender.url) return false;
  try {
    if (new URL(sender.url).origin !== sender.origin) return false;
  } catch {
    return false;
  }
  const request = ExternalRequest.safeParse(message);
  if (!request.success) {
    respond({ started: false, reason: "invalid_request" });
    return false;
  }
  const action = request.data.type === "mos.status"
    ? ready.then(readState).then(summary)
    : start("manual", request.data.businessId);
  void action.then(respond, () => respond({ started: false, reason: "browser_error" }));
  return true;
});

chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === ALARM) void start("daily");
});
chrome.runtime.onStartup.addListener(() => { void start("startup"); });
chrome.windows.onCreated.addListener((window) => {
  if (window.type === "normal" && !window.incognito) void start("startup");
});

// An unpacked extension can load after the browser startup event has passed.
void ready.then(() => start("startup")).catch(() => showBadge("!"));
