import {
  WebAnalyticsFilters,
  WebAnalyticsMetrics,
  WebAnalyticsResponse,
  type WebMetricItem,
  type WebTimeseriesPoint,
} from "@mos/schemas";
import { z } from "zod";

export const UMAMI_CLOUD_API_BASE = "https://api.umami.is/v1";
export const UMAMI_CLOUD_SCRIPT_URL = "https://cloud.umami.is/script.js";

/** Official Umami v2/v3 filter query parameters supported across /stats, /pageviews and /metrics. */
export const UMAMI_FILTER_KEYS = [
  "path",
  "referrer",
  "country",
  "region",
  "city",
  "device",
  "browser",
  "os",
  "language",
  "utmSource",
  "utmMedium",
  "utmCampaign",
  "event",
  "hostname",
] as const;
export type UmamiFilterKey = (typeof UMAMI_FILTER_KEYS)[number];

export interface UmamiDateRange {
  startMs: number;
  endMs: number;
  days: number;
  unit: "hour" | "day" | "month";
  period: { start: string; end: string; days: number };
}

function parseDateBound(raw: string | undefined, endOfDay: boolean): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^\d{10,14}$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : undefined;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
    return Number.isNaN(ms) ? undefined : ms;
  }
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? undefined : ms;
}

export function resolveUmamiDateRange(
  input: { days?: number; query?: WebAnalyticsFilters },
  now: Date = new Date(),
): UmamiDateRange {
  const q = input.query;
  const nowMs = now.getTime();
  let startMs: number;
  let endMs = nowMs;

  if (q?.range === "custom" || (q?.startAt && q?.endAt)) {
    const parsedStart = parseDateBound(q?.startAt, false);
    const parsedEnd = parseDateBound(q?.endAt, true);
    if (parsedStart !== undefined && parsedEnd !== undefined && parsedEnd > parsedStart) {
      const maxSpanMs = 366 * 86_400_000;
      endMs = parsedEnd;
      startMs = parsedEnd - parsedStart > maxSpanMs ? parsedEnd - maxSpanMs : parsedStart;
    } else {
      startMs = nowMs - 30 * 86_400_000;
    }
  } else {
    const preset = q?.range;
    const presetDays =
      preset === "24h"
        ? 1
        : preset === "7d"
          ? 7
          : preset === "30d"
            ? 30
            : preset === "90d"
              ? 90
              : q?.days
                ? Number(q.days)
                : input.days ?? 30;
    const safeDays = Math.max(1, Math.min(366, Math.round(presetDays)));
    startMs = endMs - safeDays * 86_400_000;
  }

  const spanHours = (endMs - startMs) / 3_600_000;
  const days = Math.max(1, Math.round((endMs - startMs) / 86_400_000));
  const unit: "hour" | "day" | "month" = spanHours <= 48 ? "hour" : days <= 180 ? "day" : "month";

  return {
    startMs,
    endMs,
    days,
    unit,
    period: {
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      days,
    },
  };
}

export function extractUmamiFilterParams(query?: WebAnalyticsFilters): Record<string, string> {
  const out: Record<string, string> = {};
  if (!query) return out;
  for (const key of UMAMI_FILTER_KEYS) {
    const val = query[key]?.trim();
    if (val) out[key] = val;
  }
  return out;
}

export interface UmamiClientConfig {
  mode: "cloud" | "self_hosted";
  websiteId: string;
  /** Cloud API key (sent as `x-umami-api-key`) */
  apiKey?: string;
  /** Self-hosted Bearer token (sent as `Authorization: Bearer`) */
  token?: string;
  /** Defaults to `https://api.umami.is/v1` in cloud mode, or `<instance>/api` in self-hosted mode. */
  apiBaseUrl?: string;
  scriptUrl?: string;
}

export function normalizeSafeUmamiBaseUrl(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return undefined;
  }
  const localHttp = url.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname);
  if ((!localHttp && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) {
    return undefined;
  }
  return url.href.replace(/\/+$/, "");
}

export function defaultUmamiScriptUrl(mode: "cloud" | "self_hosted", apiBaseUrl?: string): string | undefined {
  if (mode === "cloud") return UMAMI_CLOUD_SCRIPT_URL;
  if (!apiBaseUrl) return undefined;
  const safe = normalizeSafeUmamiBaseUrl(apiBaseUrl);
  if (!safe) return undefined;
  const stripped = safe.replace(/\/api$/i, "");
  return `${stripped}/script.js`;
}

export function resolveUmamiApiBase(mode: "cloud" | "self_hosted", apiBaseUrl?: string): string | undefined {
  if (mode === "cloud") {
    return apiBaseUrl ? normalizeSafeUmamiBaseUrl(apiBaseUrl) : UMAMI_CLOUD_API_BASE;
  }
  if (!apiBaseUrl) return undefined;
  const safe = normalizeSafeUmamiBaseUrl(apiBaseUrl);
  if (!safe) return undefined;
  return safe.endsWith("/api") ? safe : `${safe}/api`;
}

function buildUmamiHeaders(config: Pick<UmamiClientConfig, "mode" | "apiKey" | "token">): Record<string, string> | undefined {
  if (config.mode === "cloud") {
    const key = config.apiKey?.trim();
    if (!key || !/^[!-~]+$/.test(key)) return undefined;
    // Official Umami Cloud docs (https://umami.is/docs/cloud/api-key): header x-umami-api-key
    return {
      Accept: "application/json",
      "x-umami-api-key": key,
    };
  }
  const token = config.token?.trim();
  if (!token || !/^[!-~]+$/.test(token)) return undefined;
  return {
    Accept: "application/json",
    Authorization: `Bearer ${token}`,
  };
}

/** Authenticates against a self-hosted Umami instance and returns a Bearer token. */
export async function loginUmamiSelfHosted(params: {
  apiBaseUrl: string;
  username: string;
  password: string;
  fetchImpl?: typeof fetch;
}): Promise<{ token: string }> {
  const base = resolveUmamiApiBase("self_hosted", params.apiBaseUrl);
  if (!base) throw new Error("URL de instancia Umami no válida. Debe usar https:// (o localhost en desarrollo).");
  const fetchImpl = params.fetchImpl ?? fetch;
  const response = await fetchImpl(`${base}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ username: params.username, password: params.password }),
    redirect: "error",
    signal: AbortSignal.timeout(6000),
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error("Usuario o contraseña de Umami rechazados.");
  }
  if (!response.ok) {
    throw new Error(`Umami devolvió HTTP ${response.status} al iniciar sesión.`);
  }
  const payload = (await response.json()) as { token?: unknown };
  if (typeof payload.token !== "string" || !payload.token.trim()) {
    throw new Error("Umami no devolvió un token de sesión válido.");
  }
  return { token: payload.token.trim() };
}

/** Creates a website in Umami Cloud or Self-Hosted via `POST /websites`. */
export async function createUmamiWebsite(params: {
  mode: "cloud" | "self_hosted";
  apiBaseUrl?: string;
  apiKey?: string;
  token?: string;
  name: string;
  domain: string;
  fetchImpl?: typeof fetch;
}): Promise<{ websiteId: string; name: string; domain: string }> {
  const base = resolveUmamiApiBase(params.mode, params.apiBaseUrl);
  const headers = buildUmamiHeaders(params);
  if (!base || !headers) {
    throw new Error("Configuración o credenciales de Umami incompletas.");
  }
  const cleanDomain = params.domain.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  if (!cleanDomain) throw new Error("Indica un dominio válido para crear el sitio en Umami.");

  const fetchImpl = params.fetchImpl ?? fetch;
  const response = await fetchImpl(`${base}/websites`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ name: params.name.trim(), domain: cleanDomain }),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error("La clave o token de Umami no tiene permisos para crear sitios. Crea el sitio en Umami y pega su Website ID.");
  }
  if (!response.ok) {
    throw new Error(`No se pudo crear el sitio en Umami (HTTP ${response.status}).`);
  }
  const payload = (await response.json()) as { id?: unknown; name?: unknown; domain?: unknown };
  const websiteId = z.uuid().safeParse(payload.id).data;
  if (!websiteId) {
    throw new Error("Umami devolvió una respuesta sin Website ID válido.");
  }
  return {
    websiteId,
    name: typeof payload.name === "string" ? payload.name : params.name,
    domain: typeof payload.domain === "string" ? payload.domain : cleanDomain,
  };
}

function readMetricNumber(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return raw;
  if (raw && typeof raw === "object" && "value" in raw) {
    const val = (raw as { value?: unknown }).value;
    if (typeof val === "number" && Number.isFinite(val) && val >= 0) return val;
  }
  return undefined;
}

function readPrevNumber(raw: unknown, comparison: Record<string, unknown> | undefined, key: string): number | undefined {
  if (comparison && typeof comparison[key] === "number" && Number.isFinite(comparison[key]) && (comparison[key] as number) >= 0) {
    return comparison[key] as number;
  }
  if (raw && typeof raw === "object" && "prev" in raw) {
    const prev = (raw as { prev?: unknown }).prev;
    if (typeof prev === "number" && Number.isFinite(prev) && prev >= 0) return prev;
  }
  return undefined;
}

function computeDerivedMetrics(raw: {
  pageviews: number;
  visitors: number;
  visits: number;
  bounces: number;
  totaltime: number;
}): WebAnalyticsMetrics {
  const visits = Math.max(0, Math.round(raw.visits));
  const bounces = Math.max(0, Math.round(raw.bounces));
  const bounceRate = visits > 0 ? Math.min(100, Math.round((bounces / visits) * 1000) / 10) : 0;
  const avgDurationSec = visits > 0 ? Math.round((raw.totaltime / visits) * 10) / 10 : 0;
  return WebAnalyticsMetrics.parse({
    visitors: Math.round(raw.visitors),
    visits,
    pageviews: Math.round(raw.pageviews),
    bounces,
    bounceRate,
    totaltime: Math.round(raw.totaltime * 10) / 10,
    avgDurationSec,
  });
}

function parseUmamiStatsPayload(payload: unknown): {
  current?: WebAnalyticsMetrics;
  previous?: WebAnalyticsMetrics;
} {
  if (!payload || typeof payload !== "object") return {};
  const obj = payload as Record<string, unknown>;
  const pageviews = readMetricNumber(obj.pageviews);
  const visitors = readMetricNumber(obj.visitors);
  const visits = readMetricNumber(obj.visits);
  const bounces = readMetricNumber(obj.bounces);
  const totaltime = readMetricNumber(obj.totaltime);
  if (
    pageviews === undefined ||
    visitors === undefined ||
    visits === undefined ||
    bounces === undefined ||
    totaltime === undefined
  ) {
    return {};
  }
  const current = computeDerivedMetrics({ pageviews, visitors, visits, bounces, totaltime });

  const comparison =
    obj.comparison && typeof obj.comparison === "object"
      ? (obj.comparison as Record<string, unknown>)
      : undefined;
  const prevPageviews = readPrevNumber(obj.pageviews, comparison, "pageviews");
  const prevVisitors = readPrevNumber(obj.visitors, comparison, "visitors");
  const prevVisits = readPrevNumber(obj.visits, comparison, "visits");
  const prevBounces = readPrevNumber(obj.bounces, comparison, "bounces");
  const prevTotaltime = readPrevNumber(obj.totaltime, comparison, "totaltime");
  const previous =
    prevPageviews !== undefined &&
    prevVisitors !== undefined &&
    prevVisits !== undefined &&
    prevBounces !== undefined &&
    prevTotaltime !== undefined
      ? computeDerivedMetrics({
          pageviews: prevPageviews,
          visitors: prevVisitors,
          visits: prevVisits,
          bounces: prevBounces,
          totaltime: prevTotaltime,
        })
      : undefined;

  return { current, previous };
}

function parseUmamiMetricList(payload: unknown): WebMetricItem[] {
  if (!Array.isArray(payload)) return [];
  const items: WebMetricItem[] = [];
  for (const row of payload) {
    if (!row || typeof row !== "object") continue;
    const obj = row as Record<string, unknown>;
    const rawLabel = obj.x ?? obj.name ?? obj.value;
    const rawValue = obj.y ?? obj.count ?? obj.visitors;
    const value = typeof rawValue === "number" ? rawValue : Number(rawValue);
    if (typeof rawLabel === "string" && Number.isFinite(value) && value >= 0) {
      items.push({ label: rawLabel.trim() || "(directo)", value: Math.round(value) });
    }
  }
  return items.sort((a, b) => b.value - a.value).slice(0, 10);
}

function parseUmamiActiveVisitors(payload: unknown): number | undefined {
  if (!payload) return undefined;
  if (Array.isArray(payload) && payload.length > 0 && payload[0] && typeof payload[0] === "object") {
    const first = payload[0] as Record<string, unknown>;
    const val = readMetricNumber(first.visitors ?? first.x ?? first.count);
    return val !== undefined ? Math.round(val) : undefined;
  }
  if (typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    const val = readMetricNumber(obj.visitors ?? obj.x ?? obj.count);
    return val !== undefined ? Math.round(val) : undefined;
  }
  return undefined;
}

function normalizeTimeseriesKey(rawX: string, unit: "hour" | "day" | "month"): string {
  const trimmed = rawX.trim();
  if (unit === "hour") {
    // Handles "2026-12-10 14:00:00" or "2026-12-10T14:00:00Z"
    return trimmed.replace("T", " ").slice(0, 16);
  }
  if (unit === "month") {
    return trimmed.slice(0, 7);
  }
  return trimmed.slice(0, 10);
}

function parseUmamiPageviewsPair(
  pvRows: unknown,
  sessRows: unknown,
  unit: "hour" | "day" | "month",
): WebTimeseriesPoint[] {
  const pvList = Array.isArray(pvRows) ? pvRows : [];
  const sessList = Array.isArray(sessRows) ? sessRows : [];
  const byBucket = new Map<string, { pageviews: number; visitors: number }>();

  for (const row of pvList) {
    if (!row || typeof row !== "object") continue;
    const { x, y } = row as { x?: unknown; y?: unknown };
    if (typeof x === "string" && typeof y === "number" && Number.isFinite(y)) {
      const key = normalizeTimeseriesKey(x, unit);
      const current = byBucket.get(key) ?? { pageviews: 0, visitors: 0 };
      current.pageviews += Math.max(0, Math.round(y));
      byBucket.set(key, current);
    }
  }
  for (const row of sessList) {
    if (!row || typeof row !== "object") continue;
    const { x, y } = row as { x?: unknown; y?: unknown };
    if (typeof x === "string" && typeof y === "number" && Number.isFinite(y)) {
      const key = normalizeTimeseriesKey(x, unit);
      const current = byBucket.get(key) ?? { pageviews: 0, visitors: 0 };
      current.visitors += Math.max(0, Math.round(y));
      byBucket.set(key, current);
    }
  }

  return [...byBucket.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, vals]) => ({ date, pageviews: vals.pageviews, visitors: vals.visitors }));
}

function parseUmamiPageviews(
  payload: unknown,
  unit: "hour" | "day" | "month" = "day",
): { timeseries: WebTimeseriesPoint[]; previousTimeseries?: WebTimeseriesPoint[] } {
  if (!payload || typeof payload !== "object") return { timeseries: [] };
  const obj = payload as {
    pageviews?: unknown;
    sessions?: unknown;
    compare?: { pageviews?: unknown; sessions?: unknown };
  };
  const timeseries = parseUmamiPageviewsPair(obj.pageviews, obj.sessions, unit);
  const previousTimeseries =
    obj.compare && typeof obj.compare === "object"
      ? parseUmamiPageviewsPair(obj.compare.pageviews, obj.compare.sessions, unit)
      : undefined;
  return {
    timeseries,
    previousTimeseries: previousTimeseries && previousTimeseries.length > 0 ? previousTimeseries : undefined,
  };
}

async function fetchUmamiJson(
  url: URL,
  headers: Record<string, string>,
  fetchImpl: typeof fetch,
): Promise<{ status: number; ok: boolean; payload?: unknown }> {
  const response = await fetchImpl(url, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) return { status: response.status, ok: false };
  try {
    return { status: response.status, ok: true, payload: await response.json() };
  } catch {
    return { status: response.status, ok: false };
  }
}

/**
 * Fetches full website analytics from Umami Cloud (`x-umami-api-key`) or Self-Hosted (`Authorization: Bearer`):
 * summary stats (with optional previous-period comparison), active visitors, timeseries, and breakdowns
 * (pages, referrers, countries, devices, browsers, OS, events) with official Umami filter parameters.
 */
export async function fetchUmamiWebAnalytics(params: {
  businessId: string;
  config: UmamiClientConfig;
  days?: number;
  query?: WebAnalyticsFilters;
  now?: Date;
  fetchImpl?: typeof fetch;
}): Promise<WebAnalyticsResponse> {
  const now = params.now ?? new Date();
  const generatedAt = now.toISOString();
  const range = resolveUmamiDateRange({ days: params.days, query: params.query }, now);
  const { startMs, endMs, unit, period } = range;
  const compareEnabled = params.query?.compare !== "none";
  const timezone = params.query?.timezone || "UTC";
  const filterParams = extractUmamiFilterParams(params.query);

  const base = resolveUmamiApiBase(params.config.mode, params.config.apiBaseUrl);
  const headers = buildUmamiHeaders(params.config);
  const siteId = z.uuid().safeParse(params.config.websiteId).data;
  const scriptUrl = params.config.scriptUrl ?? defaultUmamiScriptUrl(params.config.mode, params.config.apiBaseUrl);

  const appliedFilters = params.query ? WebAnalyticsFilters.safeParse(params.query).data : undefined;

  const errorResp = (reason: "configuration" | "access" | "unavailable" | "invalid_response"): WebAnalyticsResponse =>
    WebAnalyticsResponse.parse({
      businessId: params.businessId,
      generatedAt,
      isExample: false,
      source: "Umami",
      period,
      unit,
      compareEnabled,
      appliedFilters,
      status: "error",
      mode: params.config.mode,
      siteId,
      scriptUrl,
      reason,
      timeseries: [],
      topPages: [],
      referrers: [],
      countries: [],
      devices: [],
    });

  if (!base || !headers || !siteId) {
    return errorResp("configuration");
  }

  const fetchImpl = params.fetchImpl ?? fetch;
  const makeUrl = (endpoint: string, extra: Record<string, string> = {}, includeRangeAndFilters = true) => {
    const url = new URL(`${base}/websites/${siteId}/${endpoint}`);
    if (includeRangeAndFilters) {
      url.searchParams.set("startAt", String(startMs));
      url.searchParams.set("endAt", String(endMs));
      for (const [k, v] of Object.entries(filterParams)) url.searchParams.set(k, v);
    }
    for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v);
    return url;
  };

  let statsRes: { status: number; ok: boolean; payload?: unknown };
  try {
    statsRes = await fetchUmamiJson(makeUrl("stats", { timezone }), headers, fetchImpl);
  } catch {
    return errorResp("unavailable");
  }

  if ([401, 403, 404].includes(statsRes.status)) return errorResp("access");
  if (!statsRes.ok && statsRes.payload === undefined) {
    return statsRes.status >= 200 && statsRes.status < 300 ? errorResp("invalid_response") : errorResp("unavailable");
  }

  const { current, previous } = parseUmamiStatsPayload(statsRes.payload);
  if (!current) return errorResp("invalid_response");

  const safeFetch = async (url: URL) => {
    try {
      return await fetchUmamiJson(url, headers, fetchImpl);
    } catch {
      return { status: 0, ok: false };
    }
  };

  if (current.pageviews === 0 && current.visitors === 0 && current.visits === 0) {
    const activeRes = await safeFetch(makeUrl("active", {}, false));
    return WebAnalyticsResponse.parse({
      businessId: params.businessId,
      generatedAt,
      isExample: false,
      source: "Umami",
      period,
      unit,
      compareEnabled,
      activeVisitors: activeRes.ok ? parseUmamiActiveVisitors(activeRes.payload) : undefined,
      appliedFilters,
      status: "empty",
      mode: params.config.mode,
      siteId,
      scriptUrl,
      metrics: current,
      previous: compareEnabled ? previous : undefined,
      timeseries: [],
      topPages: [],
      referrers: [],
      countries: [],
      devices: [],
      browsers: [],
      operatingSystems: [],
      events: [],
    });
  }

  // Fetch timeseries, active visitors, and 7 dimensional breakdowns in parallel (9 calls; 10 total << 50/15s Cloud limit).
  const pvExtra: Record<string, string> = { unit, timezone };
  if (compareEnabled) pvExtra.compare = "prev";

  const [pvRes, activeRes, pathRes, refRes, countryRes, deviceRes, browserRes, osRes, eventRes] = await Promise.all([
    safeFetch(makeUrl("pageviews", pvExtra)),
    safeFetch(makeUrl("active", {}, false)),
    safeFetch(makeUrl("metrics", { type: "path", limit: "10" })),
    safeFetch(makeUrl("metrics", { type: "referrer", limit: "10" })),
    safeFetch(makeUrl("metrics", { type: "country", limit: "10" })),
    safeFetch(makeUrl("metrics", { type: "device", limit: "10" })),
    safeFetch(makeUrl("metrics", { type: "browser", limit: "10" })),
    safeFetch(makeUrl("metrics", { type: "os", limit: "10" })),
    safeFetch(makeUrl("metrics", { type: "event", limit: "10" })),
  ]);

  // Fallback to legacy `type=url` if `type=path` returned 400 on older self-hosted Umami v2
  let topPages = pathRes.ok ? parseUmamiMetricList(pathRes.payload) : [];
  if (!pathRes.ok && pathRes.status === 400) {
    const urlRes = await safeFetch(makeUrl("metrics", { type: "url", limit: "10" }));
    if (urlRes.ok) topPages = parseUmamiMetricList(urlRes.payload);
  }

  const parsedPv = pvRes.ok ? parseUmamiPageviews(pvRes.payload, unit) : { timeseries: [] };

  return WebAnalyticsResponse.parse({
    businessId: params.businessId,
    generatedAt,
    isExample: false,
    source: "Umami",
    period,
    unit,
    compareEnabled,
    activeVisitors: activeRes.ok ? parseUmamiActiveVisitors(activeRes.payload) : undefined,
    appliedFilters,
    status: "ready",
    mode: params.config.mode,
    siteId,
    scriptUrl,
    metrics: current,
    previous: compareEnabled ? previous : undefined,
    timeseries: parsedPv.timeseries,
    previousTimeseries: compareEnabled ? parsedPv.previousTimeseries : undefined,
    topPages,
    referrers: refRes.ok ? parseUmamiMetricList(refRes.payload) : [],
    countries: countryRes.ok ? parseUmamiMetricList(countryRes.payload) : [],
    devices: deviceRes.ok ? parseUmamiMetricList(deviceRes.payload) : [],
    browsers: browserRes.ok ? parseUmamiMetricList(browserRes.payload) : [],
    operatingSystems: osRes.ok ? parseUmamiMetricList(osRes.payload) : [],
    events: eventRes.ok ? parseUmamiMetricList(eventRes.payload) : [],
  });
}
