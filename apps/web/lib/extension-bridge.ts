import {
  ANALYTICS_EXTENSION_ID,
  ExtensionExternalStatus,
  ExtensionExternalSyncResponse,
  type ExtensionExternalNetworkResult,
  type ExtensionExternalRequest,
} from "@mos/schemas";
import * as env from "./env";

interface ChromeRuntimeLike {
  lastError?: { message?: string };
  sendMessage?: (
    extensionId: string,
    message: unknown,
    callback?: (response: unknown) => void,
  ) => unknown;
}

interface WindowWithChrome extends Window {
  chrome?: {
    runtime?: ChromeRuntimeLike;
  };
}

export type ExtensionBridgeStatus =
  | { state: "checking"; extensionId: string }
  | { state: "not_detected"; extensionId: string; reason: "unsupported" | "unreachable" }
  | {
      state: "installed";
      extensionId: string;
      paired: boolean;
      lastRunAt: string | null;
      lastResults: ExtensionExternalNetworkResult[];
      version?: string;
      browser?: string;
      os?: string;
    };

export type ExtensionSyncFailureReason =
  | "not_installed"
  | "unpaired"
  | "busy"
  | "no_window"
  | "browser_error"
  | "invalid_request"
  | "unknown";

export type ExtensionSyncResult =
  | { ok: true; started: true }
  | { ok: false; reason: ExtensionSyncFailureReason; message: string };

type RawSendResult =
  | { ok: true; response: unknown }
  | { ok: false; reason: "unsupported" | "unreachable" };

function getChromeRuntime(): ChromeRuntimeLike | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as WindowWithChrome).chrome?.runtime;
}

function sendRawMessage(
  extensionId: string,
  message: ExtensionExternalRequest,
  timeoutMs = 3000,
): Promise<RawSendResult> {
  const runtime = getChromeRuntime();
  if (!runtime || typeof runtime.sendMessage !== "function") {
    return Promise.resolve({ ok: false, reason: "unsupported" });
  }

  return new Promise<RawSendResult>((resolve) => {
    let settled = false;
    const finish = (result: RawSendResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };
    const timer = window.setTimeout(() => finish({ ok: false, reason: "unreachable" }), timeoutMs);

    try {
      runtime.sendMessage!(extensionId, message, (response) => {
        if (runtime.lastError || response === undefined) {
          finish({ ok: false, reason: "unreachable" });
          return;
        }
        finish({ ok: true, response });
      });
    } catch {
      finish({ ok: false, reason: "unreachable" });
    }
  });
}

function resolveExtensionId(override?: string): string {
  const fromOverride = override?.trim();
  if (fromOverride) return fromOverride;
  try {
    if (typeof env.getExtensionId === "function") return env.getExtensionId();
  } catch {
    // Partial @/lib/env mocks in unit tests may omit getExtensionId.
  }
  return ANALYTICS_EXTENSION_ID;
}

export async function queryExtensionStatus(options?: {
  extensionId?: string;
  timeoutMs?: number;
}): Promise<ExtensionBridgeStatus> {
  const extensionId = resolveExtensionId(options?.extensionId);
  const result = await sendRawMessage(extensionId, { type: "mos.status" }, options?.timeoutMs);
  if (!result.ok) {
    return { state: "not_detected", extensionId, reason: result.reason };
  }
  const parsed = ExtensionExternalStatus.safeParse(result.response);
  if (!parsed.success) {
    return { state: "not_detected", extensionId, reason: "unreachable" };
  }
  return {
    state: "installed",
    extensionId,
    paired: parsed.data.paired,
    lastRunAt: parsed.data.lastRunAt,
    lastResults: parsed.data.lastResults,
    version: parsed.data.version,
    browser: parsed.data.browser,
    os: parsed.data.os,
  };
}

const SYNC_REASON_MESSAGES: Record<ExtensionSyncFailureReason, string> = {
  not_installed:
    "No se detectó la extensión instalada en este navegador. Cárgala desde extension/marketing-os en Chrome o Edge.",
  unpaired: "Empareja la extensión en este navegador antes de sincronizar.",
  busy: "La extensión ya está ejecutando una lectura.",
  no_window: "Abre una ventana normal del navegador para sincronizar.",
  browser_error: "La extensión no pudo iniciar la lectura en este navegador.",
  invalid_request: "La extensión rechazó la solicitud de sincronización.",
  unknown: "No se pudo iniciar la lectura desde la extensión.",
};

function normalizeSyncReason(reason?: string): ExtensionSyncFailureReason {
  switch (reason) {
    case "unpaired":
    case "busy":
    case "no_window":
    case "browser_error":
    case "invalid_request":
      return reason;
    default:
      return "unknown";
  }
}

export async function triggerExtensionSync(
  businessId?: string,
  options?: { extensionId?: string; timeoutMs?: number },
): Promise<ExtensionSyncResult> {
  const extensionId = resolveExtensionId(options?.extensionId);
  const message: ExtensionExternalRequest = businessId
    ? { type: "mos.sync_now", businessId }
    : { type: "mos.sync_now" };
  const result = await sendRawMessage(extensionId, message, options?.timeoutMs);
  if (!result.ok) {
    return {
      ok: false,
      reason: "not_installed",
      message: SYNC_REASON_MESSAGES.not_installed,
    };
  }
  const parsed = ExtensionExternalSyncResponse.safeParse(result.response);
  if (!parsed.success) {
    return {
      ok: false,
      reason: "unknown",
      message: SYNC_REASON_MESSAGES.unknown,
    };
  }
  if (parsed.data.started) {
    return { ok: true, started: true };
  }
  const reason = normalizeSyncReason(parsed.data.reason);
  return { ok: false, reason, message: SYNC_REASON_MESSAGES[reason] };
}
