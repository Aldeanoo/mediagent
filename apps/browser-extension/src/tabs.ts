import type { AnalyticsCollectionStatus as CollectionStatus } from "@mos/schemas";
import type { PageReading, PageRequest, ProfileIdentity } from "./extractors/types.ts";
import { isExpectedPage, redirectStatus } from "./extractors/urls.ts";

export const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class PageError extends Error {
  constructor(readonly status: CollectionStatus, message: string, readonly opened: boolean) { super(message); }
}

export async function recoveryClose(): Promise<void> {
  const { collectionTab } = await chrome.storage.session.get<{ collectionTab?: number }>("collectionTab");
  if (collectionTab !== undefined) await chrome.tabs.remove(collectionTab).catch(() => undefined);
  await chrome.storage.session.remove("collectionTab");
}

export async function normalWindow(): Promise<number | undefined> {
  const active = await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => undefined);
  if (active?.id !== undefined && active.type === "normal" && !active.incognito) return active.id;
  const normal = await chrome.windows.getAll({ windowTypes: ["normal"] });
  return normal.find((window) => !window.incognito)?.id;
}

async function waitForLoad(tabId: number, profile: ProfileIdentity, page: PageRequest): Promise<void> {
  const deadline = Date.now() + 15_000;
  do {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === "complete" && tab.url && tab.url !== "about:blank" && !tab.pendingUrl) {
      const { url } = tab;
      const blocked = redirectStatus(profile.platform, url);
      if (blocked) {
        const message = blocked === "captcha" ? "La red pide una verificación." : "La red pide iniciar sesión o confirmar el acceso.";
        throw new PageError(blocked, message, true);
      }
      if (!isExpectedPage(profile.platform, page, url)) {
        throw new PageError("error", "La página redirigió fuera de la vista prevista.", true);
      }
      return;
    }
    await delay(350);
  } while (Date.now() < deadline);
  throw new PageError("error", "Se agotó el tiempo de carga de la página.", true);
}

export async function readInBackground(windowId: number, profile: ProfileIdentity, page: PageRequest): Promise<PageReading> {
  let tabId: number | undefined;
  try {
    const created = await chrome.tabs.create({ windowId, url: page.url, active: false });
    tabId = created.id;
    if (tabId === undefined) throw new PageError("error", "El navegador no pudo abrir una pestaña de lectura.", false);
    await chrome.storage.session.set({ collectionTab: tabId });
    await waitForLoad(tabId, profile, page);
    // In the isolated world Chrome shares DOM access but not the site's JavaScript globals.
    const [installed] = await chrome.scripting.executeScript({ target: { tabId }, files: ["extractor.js"] });
    if (!installed?.documentId) throw new PageError("error", "No se pudo preparar el lector de la página.", true);
    const target = { tabId, documentIds: [installed.documentId] };
    const deadline = Date.now() + 5_000;
    let reading: PageReading | undefined;
    do {
      const [injection] = await chrome.scripting.executeScript({
        target,
        args: [profile, page] as [ProfileIdentity, PageRequest],
        func: (identity: ProfileIdentity, request: PageRequest) => {
          const scope = globalThis as typeof globalThis & { mosPageExtractor: { extract: (profile: ProfileIdentity, page: PageRequest) => PageReading } };
          return scope.mosPageExtractor.extract(identity, request);
        },
      });
      reading = injection?.result;
      if (reading && (reading.item.status !== "error" || reading.item.message?.includes("redirigió"))) return reading;
      await delay(600);
    } while (Date.now() < deadline);
    if (reading) return reading;
    throw new PageError("error", "No se pudo leer la página.", true);
  } catch (error) {
    if (error instanceof PageError) throw error;
    throw new PageError("error", "La página se cerró o el navegador impidió la lectura.", tabId !== undefined);
  } finally {
    if (tabId !== undefined) {
      await chrome.tabs.remove(tabId).catch(() => undefined);
      await chrome.storage.session.remove("collectionTab");
    }
  }
}
