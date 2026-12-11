import { BusinessId, WebsiteTrafficMetrics, type AnalyticsReport } from "@mos/schemas";
import { z } from "zod";

type Traffic = AnalyticsReport["traffic"];
type Period = AnalyticsReport["period"];

const Site = z.object({
  websiteId: z.uuid(),
  apiBaseUrl: z.url(),
  tokenEnv: z.string().regex(/^MOS_UMAMI_READ_TOKEN_[A-Z0-9_]+$/),
}).strict();
const SiteMap = z.record(BusinessId, z.unknown());

function readSites(raw: string | undefined) {
  try {
    return SiteMap.safeParse(JSON.parse(raw?.trim() || "{}")).data;
  } catch {
    return undefined;
  }
}

function apiBase(raw: string) {
  const url = new URL(raw);
  const localHttp = url.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname);
  if ((!localHttp && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) return;
  return url.href.replace(/\/+$/, "");
}

export function umamiTraffic(env: NodeJS.ProcessEnv, fetchStats: typeof fetch = fetch) {
  const sites = readSites(env.MOS_ANALYTICS_UMAMI_SITES);

  return async (businessId: string, period: Period): Promise<Traffic> => {
    const reading = () => ({ source: "Umami" as const, checkedAt: new Date().toISOString() });
    const failure = (reason: Extract<Traffic, { status: "error" }>["reason"]): Traffic =>
      ({ ...reading(), status: "error", reason });

    if (!sites) return failure("configuration");
    if (!Object.hasOwn(sites, businessId)) return { ...reading(), status: "disconnected" };
    const site = Site.safeParse(sites[businessId]).data;
    if (!site) return failure("configuration");
    const base = apiBase(site.apiBaseUrl);
    const token = env[site.tokenEnv]?.trim();
    if (!base || !token || !/^[!-~]+$/.test(token)) return failure("configuration");

    const url = new URL(`${base}/websites/${site.websiteId}/stats`);
    url.searchParams.set("startAt", String(Date.parse(period.start)));
    url.searchParams.set("endAt", String(Date.parse(period.end)));
    url.searchParams.set("timezone", "UTC");
    let response: Response;
    try {
      response = await fetchStats(url, {
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(6000),
      });
    } catch {
      return failure("unavailable");
    }

    if ([401, 403, 404].includes(response.status)) return failure("access");
    if (!response.ok) return failure("unavailable");
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return failure("invalid_response");
    }
    const metrics = WebsiteTrafficMetrics.safeParse(payload).data;
    if (!metrics) return failure("invalid_response");
    const source = { ...reading(), siteId: site.websiteId };
    return Object.values(metrics).every((count) => count === 0)
      ? { ...source, status: "empty" }
      : { ...source, status: "ready", metrics };
  };
}
