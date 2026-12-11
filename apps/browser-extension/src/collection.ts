import { ApiError, config, ingest } from "./api.ts";
import type { AnalyticsIngestItem as AnalyticsItem, AnalyticsPlatform as Platform } from "@mos/schemas";
import { addPost } from "./extractors/reading.ts";
import type { PageRequest } from "./extractors/types.ts";
import { initialPage, isExpectedPage, isPrivatePage, profileUrlFor } from "./extractors/urls.ts";
import type { Connection, LocalState, NetworkResult, ResultStatus, RunLog } from "./state.ts";
import { platformNames, preferencesOf } from "./state.ts";
import { delay, PageError, readInBackground } from "./tabs.ts";

const PAGE_LIMIT = 20;
const priority = { profile: 0, account: 1, listing: 2, content: 3, insight: 4, post: 5 };
const severity: Record<ResultStatus, number> = { skipped: 0, ok: 1, error: 2, not_found: 3, login_wall: 4, captcha: 5 };
type Blocked = "login_wall" | "captcha";
type Target = { businessId: string; item: AnalyticsItem; visited: boolean; blocked: boolean; seen: Set<string> };

export async function saveRun(log: RunLog): Promise<void> {
  const { history = [] } = await chrome.storage.local.get<LocalState>("history");
  await chrome.storage.local.set({ history: [log, ...history.filter(({ id }) => id !== log.id)].slice(0, 20) });
}

export async function showBadge(text: string): Promise<void> {
  await Promise.all([
    chrome.action.setBadgeText({ text }),
    chrome.action.setBadgeBackgroundColor({ color: "#B83823" }),
  ]);
}

async function notifyBlock(platform: Platform, status: Blocked): Promise<void> {
  const reason = status === "captcha" ? "pide una verificación" : "pide iniciar sesión";
  await Promise.allSettled([
    showBadge("!"),
    chrome.notifications.create(`mos-${platform}`, {
      type: "basic",
      title: `${platformNames[platform]} necesita atención`,
      message: `${platformNames[platform]} ${reason}. La lectura de esta red se detuvo.`,
      iconUrl: chrome.runtime.getURL("icons/128.png"),
    }),
  ]);
}

function merge(target: Target, incoming: AnalyticsItem, page: PageRequest): void {
  if (incoming.status === "login_wall" || incoming.status === "captcha") {
    target.item.status = incoming.status;
    target.item.message = incoming.message;
    target.blocked = true;
    return;
  }
  if (page.kind === "profile") {
    target.item.status = incoming.status;
    target.item.message = incoming.message;
  }
  if (incoming.status !== "ok") return;
  if (target.item.status === "error" && !isPrivatePage(page.kind)) {
    target.item.status = "ok";
    delete target.item.message;
  }
  if (incoming.profile) target.item.profile = { ...incoming.profile, ...target.item.profile };
  if (incoming.accountInsights) target.item.accountInsights = incoming.accountInsights;
  for (const post of incoming.posts) addPost(target.item, post, isPrivatePage(page.kind) || page.kind === "post");
}

function appendResult(results: NetworkResult[], platform: Platform, status: ResultStatus, profiles = 0): void {
  const result = results.find((entry) => entry.platform === platform);
  if (!result) {
    results.push({ platform, status, profiles });
    return;
  }
  result.profiles += profiles;
  if (severity[status] > severity[result.status]) result.status = status;
}

function describeError(error: unknown): string {
  return error instanceof ApiError ? error.message : "La lectura se interrumpió por un error del navegador.";
}

export async function collect(
  connection: Connection,
  state: LocalState,
  windowId: number,
  log: RunLog,
  businessId?: string,
): Promise<void> {
  try {
    const configuration = await config(connection);
    await chrome.storage.local.set({ configuredTime: configuration.schedule.dailyAtLocal });
    const businesses = configuration.businesses.filter((business) => !businessId || business.businessId === businessId);
    if (businessId && !businesses.length) {
      log.message = "El negocio solicitado ya no está en la configuración de la extensión.";
      return;
    }

    const targets: Target[] = [];
    for (const business of businesses) {
      for (const source of business.profiles) {
        const { platform, handle, isOwn } = source;
        if (!source.enabled || preferencesOf(state).enabled[platform] === false) {
          appendResult(log.results, platform, "skipped");
          continue;
        }
        const profileUrl = profileUrlFor(platform, source.profileUrl);
        if (!profileUrl) {
          appendResult(log.results, platform, "error");
          log.message = "Hay perfiles con una URL no válida o fuera de los dominios permitidos.";
          continue;
        }
        if (targets.some((target) => target.businessId === business.businessId && target.item.platform === platform
          && target.item.profileUrl === profileUrl && target.item.isOwn === isOwn)) continue;
        targets.push({
          businessId: business.businessId,
          item: { platform, handle, profileUrl, isOwn, status: "error", posts: [] },
          visited: false,
          blocked: false,
          seen: new Set(),
        });
      }
    }
    const cursor = businessId ? 0 : (state.cursor ?? 0) % Math.max(1, targets.length);
    const ordered = [...targets.slice(cursor), ...targets.slice(0, cursor)];
    const hasOwnProfiles = ordered.some(({ item }) => item.isOwn);
    const queue = ordered.map((target) => ({ target, page: initialPage(target.item.platform, target.item.profileUrl) }));
    const blocked = new Map<Platform, Blocked>();
    let attempts = 0;
    let initialPages = 0;
    const rank = ({ page }: (typeof queue)[number]) =>
      page.kind === "profile" && hasOwnProfiles && initialPages >= 14 ? 6 : priority[page.kind];

    while (queue.length && attempts < PAGE_LIMIT) {
      const task = queue.shift();
      if (!task) break;
      const { target, page } = task;
      const { platform, handle, profileUrl, isOwn } = target.item;
      const block = blocked.get(platform);
      if (block || target.seen.has(page.url)) continue;
      if (!isExpectedPage(platform, page, page.url) || (isPrivatePage(page.kind) && !isOwn)) continue;
      if (attempts > 0) await delay(3_000 + Math.floor(Math.random() * 5_001));
      attempts += 1;
      const openedAt = new Date().toISOString();
      if (page.kind === "profile") initialPages += 1;
      target.visited = true;
      target.seen.add(page.url);
      let opened = true;
      let result: AnalyticsItem;
      try {
        const reading = await readInBackground(windowId, { platform, handle, profileUrl, isOwn }, page);
        result = reading.item;
        for (const next of reading.next) {
          if (!queue.some((entry) => entry.target === target && entry.page.url === next.url)) queue.push({ target, page: next });
        }
        queue.sort((a, b) => rank(a) - rank(b));
      } catch (error) {
        opened = error instanceof PageError && error.opened;
        result = {
          platform, handle, profileUrl, isOwn,
          status: error instanceof PageError ? error.status : "error",
          message: error instanceof PageError ? error.message : "No se pudo completar la lectura de la página.",
          posts: [],
        };
      }

      merge(target, result, page);
      if (opened) log.pages.push({ platform, url: page.url, kind: page.kind, openedAt, status: result.status, message: result.message });
      else if (result.message) log.message ??= result.message;
      if (result.status === "login_wall" || result.status === "captcha") {
        blocked.set(platform, result.status);
        await notifyBlock(platform, result.status);
      }
      appendResult(log.results, platform, result.status);
      await saveRun(log);
    }

    if (!businessId) {
      const deferred = ordered.findIndex(({ visited, item }) => !visited && !blocked.has(item.platform));
      await chrome.storage.local.set({ cursor: deferred >= 0 ? (cursor + deferred) % targets.length : 0 });
    }
    if (queue.some(({ target, page }) => !blocked.has(target.item.platform) && !target.seen.has(page.url))) {
      log.message ??= "Se alcanzó el límite de 20 páginas. Quedaron vistas sin leer.";
    }
    const byBusiness = new Map<string, AnalyticsItem[]>();
    for (const target of ordered) {
      const { platform } = target.item;
      const block = blocked.get(platform);
      if (!target.visited && block) {
        target.item.status = block;
        target.item.message = "Se omitió el perfil porque la red ya pidió iniciar sesión o verificarse.";
        target.blocked = true;
      }
      if (!target.visited && !target.blocked) {
        log.pendingProfiles += 1;
        appendResult(log.results, platform, "skipped");
        continue;
      }
      appendResult(log.results, platform, target.item.status, Number(target.visited));
      const items = byBusiness.get(target.businessId) ?? [];
      items.push(target.item);
      byBusiness.set(target.businessId, items);
    }
    if (!targets.length && !log.message) log.message = "No hay perfiles habilitados para esta lectura.";
    const collectedAt = new Date().toISOString();
    for (const [id, items] of byBusiness) {
      for (let index = 0; index < items.length; index += 50) {
        const batch = items.slice(index, index + 50);
        try {
          const response = await ingest(connection, id, collectedAt, batch);
          log.accepted += response.accepted;
          log.warnings += response.warnings.length;
        } catch (error) {
          for (const { platform } of batch) appendResult(log.results, platform, "error");
          log.message = describeError(error);
        }
      }
    }
  } catch (error) {
    log.message = describeError(error);
  } finally {
    log.finishedAt = new Date().toISOString();
    await saveRun(log);
    const attention = log.results.some(({ status }) => severity[status] > severity.ok)
      || (log.message && log.results.every(({ status }) => status !== "skipped")) || log.warnings > 0;
    await showBadge(attention ? "!" : "");
  }
}
