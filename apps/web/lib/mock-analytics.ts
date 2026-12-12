import {
  AnalyticsReport,
  ImportCsvResponse,
  IntegrationSummary,
  SaveUmamiConfigBody,
  SaveUmamiConfigResponse,
  SocialAnalyticsResponse,
  UmamiWebsiteConfig,
  WebAnalyticsFilters,
  WebAnalyticsResponse,
  AnalyticsPlatform,
  formatSocialLinkDisplay,
  newId,
  type AnalyticsDailySnapshot,
  type AnalyticsPostSnapshot,
  type Business,
  type ContentItem,
  type ImportCsvBody,
  type LatestWebsiteBuild,
  type WebMetricItem,
  type WebTimeseriesPoint,
} from "@mos/schemas";
import { DEMO_IDS } from "./mock-data.ts";

export interface MockAnalyticsBucket {
  integrations: Record<string, IntegrationSummary>;
  daily: AnalyticsDailySnapshot[];
  posts: AnalyticsPostSnapshot[];
  umami: UmamiWebsiteConfig;
  latestWebsiteBuild: LatestWebsiteBuild;
}

const DEMO_UMAMI_SITE_ID = "11111111-1111-4111-8111-111111111111";

function isoDayOffset(daysAgo: number): string {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function isoOffset(daysAgo: number): string {
  const d = new Date();
  d.setUTCHours(18, 30, 0, 0);
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString();
}

export function createInitialMockAnalytics(business: Business): MockAnalyticsBucket {
  const now = new Date().toISOString();
  const isDemoBiz = business.id === DEMO_IDS.business;
  const links = business.socialLinks ?? {};

  const daily: AnalyticsDailySnapshot[] = [];
  if (isDemoBiz) {
    // 60 days of deterministic example data so 7d / 30d / 90d comparisons show real period deltas
    for (let ago = 59; ago >= 0; ago--) {
      const wave = ((60 - ago) % 7) * 140;
      const trend = ago < 30 ? 1.24 : 1.0;
      const date = isoDayOffset(ago);
      const igViews = Math.round((680 + wave) * trend);
      const igReach = Math.round(igViews * 0.78);
      const igInteractions = Math.round(igViews * 0.082);
      daily.push({
        id: newId("snapshot"),
        businessId: business.id,
        provider: "instagram",
        source: "csv_import",
        date,
        followers: 3820 + (60 - ago) * 6,
        reach: igReach,
        impressions: Math.round(igViews * 1.12),
        views: igViews,
        interactions: igInteractions,
        likes: Math.round(igInteractions * 0.72),
        comments: Math.round(igInteractions * 0.08),
        shares: Math.round(igInteractions * 0.1),
        saves: Math.round(igInteractions * 0.1),
        retentionPct: 48.5,
        capturedAt: now,
      });

      const ttViews = Math.round((920 + wave * 1.2) * trend);
      const ttInteractions = Math.round(ttViews * 0.075);
      daily.push({
        id: newId("snapshot"),
        businessId: business.id,
        provider: "tiktok",
        source: "csv_import",
        date,
        followers: 1940 + (60 - ago) * 4,
        reach: Math.round(ttViews * 0.85),
        views: ttViews,
        interactions: ttInteractions,
        likes: Math.round(ttInteractions * 0.78),
        comments: Math.round(ttInteractions * 0.09),
        shares: Math.round(ttInteractions * 0.13),
        retentionPct: 39.2,
        capturedAt: now,
      });
    }
  }

  const posts: AnalyticsPostSnapshot[] = isDemoBiz
    ? [
        {
          id: newId("snapshot"),
          businessId: business.id,
          contentId: DEMO_IDS.contentOvenReel,
          provider: "instagram",
          source: "csv_import",
          externalId: "ig_demo_forno_01",
          title: "Dal banco al forno",
          url: "https://instagram.com/fuocolento.example",
          publishedAt: isoOffset(3),
          reach: 9840,
          impressions: 12420,
          views: 11850,
          interactions: 1042,
          likes: 760,
          comments: 64,
          shares: 92,
          saves: 126,
          retentionPct: 54.3,
          avgWatchSec: 18.5,
          capturedAt: now,
        },
        {
          id: newId("snapshot"),
          businessId: business.id,
          contentId: DEMO_IDS.contentOvenReel,
          provider: "tiktok",
          source: "csv_import",
          externalId: "tt_demo_forno_01",
          title: "Dal banco al forno · impasto 24h",
          url: "https://tiktok.com/@fuocolento.example",
          publishedAt: isoOffset(4),
          reach: 14120,
          views: 15980,
          interactions: 1188,
          likes: 912,
          comments: 78,
          shares: 198,
          retentionPct: 42.1,
          avgWatchSec: 14.3,
          capturedAt: now,
        },
        {
          id: newId("snapshot"),
          businessId: business.id,
          provider: "instagram",
          source: "csv_import",
          externalId: "ig_demo_focaccia_02",
          title: "Focaccia croccante dal banco alla tavola",
          url: "https://instagram.com/fuocolento.example",
          publishedAt: isoOffset(9),
          reach: 5420,
          impressions: 6790,
          views: 6410,
          interactions: 486,
          likes: 344,
          comments: 29,
          shares: 41,
          saves: 72,
          retentionPct: 46.8,
          avgWatchSec: 12.1,
          capturedAt: now,
        },
      ]
    : [];

  const integrations: Record<string, IntegrationSummary> = {
    instagram: {
      provider: "instagram",
      status: isDemoBiz ? "connected" : "disconnected",
      mode: isDemoBiz ? "csv_import" : "none",
      configuredOnServer: false,
      missingEnv: [],
      accountHandle: isDemoBiz ? "@fuocolento.example" : undefined,
      profileUrl: links.instagram,
      hasCredentials: false,
      lastSyncAt: isDemoBiz ? now : undefined,
    },
    facebook: {
      provider: "facebook",
      status: "disconnected",
      mode: "none",
      configuredOnServer: false,
      missingEnv: [],
      profileUrl: links.facebook,
      hasCredentials: false,
    },
    tiktok: {
      provider: "tiktok",
      status: isDemoBiz ? "connected" : "disconnected",
      mode: isDemoBiz ? "csv_import" : "none",
      configuredOnServer: false,
      missingEnv: [],
      accountHandle: isDemoBiz ? "@fuocolento.example" : undefined,
      profileUrl: links.tiktok,
      hasCredentials: false,
      lastSyncAt: isDemoBiz ? now : undefined,
    },
    youtube: {
      provider: "youtube",
      status: "disconnected",
      mode: "public_api_key",
      configuredOnServer: true,
      missingEnv: [],
      profileUrl: links.youtube,
      hasCredentials: false,
      note: "Puedes probar las estadísticas públicas o importar un CSV de YouTube Studio.",
    },
    google_business: {
      provider: "google_business",
      status: "disconnected",
      mode: "none",
      configuredOnServer: false,
      missingEnv: [],
      profileUrl: links.googleBusiness,
      hasCredentials: false,
      note: "Google Business Profile Performance API requiere solicitud aprobada en Google Cloud.",
    },
    x: {
      provider: "x",
      status: "disconnected",
      mode: "none",
      configuredOnServer: false,
      missingEnv: [],
      profileUrl: links.x,
      hasCredentials: false,
      note: "X no tiene vía gratuita para lectura de analíticas (solo créditos de pago).",
    },
    linkedin: {
      provider: "linkedin",
      status: "disconnected",
      mode: "none",
      configuredOnServer: false,
      missingEnv: [],
      profileUrl: links.linkedin,
      hasCredentials: false,
      note: "LinkedIn Community Management API requiere aprobación comercial para Páginas de Empresa.",
    },
    umami: {
      provider: "umami",
      status: "disconnected",
      mode: "umami_cloud",
      configuredOnServer: true,
      missingEnv: [],
      profileUrl: links.website,
      hasCredentials: false,
      note: "Activa Umami Cloud (plan Hobby gratis) o Umami autoalojado en Website Studio.",
    },
  };

  const umami: UmamiWebsiteConfig = {
    enabled: false,
    mode: "cloud",
    scriptUrl: "https://cloud.umami.is/script.js",
    apiBaseUrl: "https://api.umami.is/v1",
    domain: "fuocolento.example",
  };

  const latestWebsiteBuild: LatestWebsiteBuild = isDemoBiz
    ? {
        jobId: DEMO_IDS.jobWebsite,
        status: "completed",
        progress: 1,
        progressLabel: "Sitio web Astro compilado (ejemplo)",
        result: {
          projectDir: "workspaces/fuoco-lento/website",
          distDir: "workspaces/fuoco-lento/website/dist",
          pages: ["/"],
          sizeBytes: 1_942_000,
          warnings: [
            "«fuoco-lento» está marcado como negocio de ejemplo.",
            "El horario está pendiente de confirmar.",
          ],
          builtAt: isoOffset(1),
          zipSizeBytes: 1_620_000,
          zipLocation: "local",
        },
      }
    : null;

  return { integrations, daily, posts, umami, latestWebsiteBuild };
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseMockCsv(
  businessId: string,
  body: ImportCsvBody,
  contents: ContentItem[],
): { daily: AnalyticsDailySnapshot[]; posts: AnalyticsPostSnapshot[]; matched: number } {
  const lines = body.csv
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error("El archivo CSV debe incluir cabecera y al menos una fila de datos.");
  }
  const delimiter = lines[0]!.includes(";") && !lines[0]!.includes(",") ? ";" : ",";
  const splitLine = (line: string) => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = splitLine(lines[0]!).map(normalizeText);
  const findCol = (aliases: string[]) =>
    headers.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));

  const idxTitle = findCol(["title", "titulo", "description", "descripcion", "caption", "video title"]);
  const idxDate = findCol(["publish time", "hora de publicacion", "post time", "date", "fecha", "video publish time"]);
  const idxViews = findCol(["video views", "visualizaciones", "views", "reproducciones", "plays"]);
  const idxReach = findCol(["reach", "alcance", "cuentas alcanzadas"]);
  const idxImpressions = findCol(["impressions", "impresiones"]);
  const idxLikes = findCol(["likes", "me gusta", "reacciones", "reactions"]);
  const idxComments = findCol(["comments", "comentarios"]);
  const idxShares = findCol(["shares", "compartido", "compartidos"]);
  const idxSaves = findCol(["saves", "guardados", "guardado"]);
  const idxRetention = findCol(["retention", "retencion", "watched full", "percentage viewed", "porcentaje medio visto"]);

  const toInt = (raw: string | undefined) => {
    if (!raw) return undefined;
    const n = Number(raw.replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
  };
  const toPct = (raw: string | undefined) => {
    if (!raw) return undefined;
    const n = Number(raw.replace("%", "").replace(",", ".").trim());
    return Number.isFinite(n) && n >= 0 ? Math.min(100, Math.round(n * 10) / 10) : undefined;
  };

  const now = new Date().toISOString();
  const provider = body.provider === "meta" ? "instagram" : body.provider;
  const posts: AnalyticsPostSnapshot[] = [];
  const daily: AnalyticsDailySnapshot[] = [];
  let matched = 0;

  for (let i = 1; i < lines.length; i++) {
    const cells = splitLine(lines[i]!);
    if (cells[0] && /^total$/i.test(cells[0])) continue;
    const title = (idxTitle >= 0 ? cells[idxTitle] : undefined) || `Publicación importada ${i}`;
    const views = toInt(idxViews >= 0 ? cells[idxViews] : undefined) ?? 0;
    const reach = toInt(idxReach >= 0 ? cells[idxReach] : undefined);
    const impressions = toInt(idxImpressions >= 0 ? cells[idxImpressions] : undefined);
    const likes = toInt(idxLikes >= 0 ? cells[idxLikes] : undefined) ?? 0;
    const comments = toInt(idxComments >= 0 ? cells[idxComments] : undefined) ?? 0;
    const shares = toInt(idxShares >= 0 ? cells[idxShares] : undefined) ?? 0;
    const saves = toInt(idxSaves >= 0 ? cells[idxSaves] : undefined) ?? 0;
    const interactions = likes + comments + shares + saves;
    const retentionPct = toPct(idxRetention >= 0 ? cells[idxRetention] : undefined);

    if (views === 0 && !reach && !impressions && interactions === 0) continue;

    const rawDate = idxDate >= 0 ? cells[idxDate] : undefined;
    const parsedMs = rawDate ? Date.parse(rawDate) : Number.NaN;
    const publishedAt = Number.isNaN(parsedMs) ? now : new Date(parsedMs).toISOString();
    const day = publishedAt.slice(0, 10);

    const normTitle = normalizeText(title);
    const match = contents.find((c) => {
      const t = normalizeText(c.title);
      return t.length >= 4 && (normTitle.includes(t) || t.includes(normTitle));
    });
    if (match) matched++;

    posts.push({
      id: newId("snapshot"),
      businessId,
      contentId: match?.id,
      provider,
      source: "csv_import",
      externalId: `csv_${provider}_${i}_${Date.now()}`,
      title,
      publishedAt,
      reach,
      impressions,
      views: views || reach || impressions || 0,
      interactions,
      likes,
      comments,
      shares,
      saves,
      retentionPct,
      capturedAt: now,
    });

    daily.push({
      id: newId("snapshot"),
      businessId,
      provider,
      source: "csv_import",
      date: day,
      reach: reach ?? 0,
      impressions: impressions ?? 0,
      views: views || reach || impressions || 0,
      interactions,
      likes,
      comments,
      shares,
      saves,
      retentionPct,
      capturedAt: now,
    });
  }

  if (posts.length === 0) {
    throw new Error("No se encontraron columnas de métricas reconocibles en el CSV.");
  }
  return { daily, posts, matched };
}

export function buildMockSocialAnalytics(
  business: Business,
  bucket: MockAnalyticsBucket,
  days: number,
): SocialAnalyticsResponse {
  const now = new Date();
  const endMs = now.getTime();
  const startMs = endMs - days * 86_400_000;
  const prevStartMs = startMs - days * 86_400_000;
  const startDay = new Date(startMs).toISOString().slice(0, 10);
  const endDay = new Date(endMs).toISOString().slice(0, 10);
  const prevStartDay = new Date(prevStartMs).toISOString().slice(0, 10);

  const cur = bucket.daily.filter((d) => d.date >= startDay && d.date <= endDay);
  const prev = bucket.daily.filter((d) => d.date >= prevStartDay && d.date < startDay);
  const hasPrev = prev.length > 0;

  const sum = (rows: AnalyticsDailySnapshot[], fn: (r: AnalyticsDailySnapshot) => number | undefined) =>
    rows.reduce((acc, row) => acc + (fn(row) ?? 0), 0);
  const latestFollowers = (rows: AnalyticsDailySnapshot[]) => {
    const map = new Map<string, { date: string; f: number }>();
    for (const r of rows) {
      if (r.followers === undefined) continue;
      const p = map.get(r.provider);
      if (!p || r.date >= p.date) map.set(r.provider, { date: r.date, f: r.followers });
    }
    return [...map.values()].reduce((acc, v) => acc + v.f, 0);
  };
  const metric = (c: number, p: number | null) => ({
    current: c,
    previous: p,
    deltaPct: p === null ? null : p === 0 ? (c > 0 ? 100 : 0) : Math.round(((c - p) / p) * 1000) / 10,
  });

  const byDate = new Map<string, { views: number; reach: number; impressions: number; interactions: number; followers: number | null }>();
  for (const r of cur) {
    const e = byDate.get(r.date) ?? { views: 0, reach: 0, impressions: 0, interactions: 0, followers: null };
    e.views += r.views ?? 0;
    e.reach += r.reach ?? 0;
    e.impressions += r.impressions ?? 0;
    e.interactions += r.interactions ?? 0;
    if (r.followers !== undefined) e.followers = (e.followers ?? 0) + r.followers;
    byDate.set(r.date, e);
  }

  const providers = new Set(bucket.posts.map((p) => p.provider));
  for (const r of cur) {
    if (r.provider !== "umami" && r.provider !== "meta") providers.add(r.provider);
  }

  const byPlatform = [...providers].map((provider) => {
    const pRows = cur.filter((r) => r.provider === provider);
    const pPosts = bucket.posts.filter((p) => p.provider === provider);
    const lastF = [...bucket.daily].filter((r) => r.provider === provider && r.followers !== undefined).sort((a, b) => b.date.localeCompare(a.date))[0];
    const rets = [...pRows.map((r) => r.retentionPct), ...pPosts.map((p) => p.retentionPct)].filter((v): v is number => v !== undefined);
    return {
      provider,
      followers: lastF?.followers ?? null,
      reach: sum(pRows, (r) => r.reach),
      impressions: sum(pRows, (r) => r.impressions),
      views: sum(pRows, (r) => r.views),
      interactions: sum(pRows, (r) => r.interactions),
      avgRetentionPct: rets.length ? Math.round((rets.reduce((a, b) => a + b, 0) / rets.length) * 10) / 10 : null,
      postsCount: pPosts.length,
      sources: [...new Set([...pRows.map((r) => r.source), ...pPosts.map((p) => p.source)])],
    };
  });

  const allRets = [...cur.map((r) => r.retentionPct), ...bucket.posts.map((p) => p.retentionPct)].filter((v): v is number => v !== undefined);
  const integrations = Object.values(bucket.integrations).map((item) => ({
    ...item,
    status: item.status === "not_configured" ? "disconnected" as const : item.status,
    missingEnv: [],
    note: item.missingEnv.length ? undefined : item.note,
    profileUrl:
      item.provider === "instagram" ? business.socialLinks?.instagram :
      item.provider === "tiktok" ? business.socialLinks?.tiktok :
      item.provider === "youtube" ? business.socialLinks?.youtube :
      item.provider === "facebook" ? business.socialLinks?.facebook :
      item.provider === "x" ? business.socialLinks?.x :
      item.provider === "linkedin" ? business.socialLinks?.linkedin :
      item.provider === "google_business" ? business.socialLinks?.googleBusiness :
      business.socialLinks?.website ?? item.profileUrl,
  }));

  return SocialAnalyticsResponse.parse({
    businessId: business.id,
    generatedAt: now.toISOString(),
    isExample: true,
    period: { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), days },
    socialLinks: business.socialLinks ?? {},
    integrations,
    summary: {
      followers: metric(latestFollowers(cur.length ? cur : bucket.daily), hasPrev ? latestFollowers(prev) : null),
      reach: metric(sum(cur, (r) => r.reach), hasPrev ? sum(prev, (r) => r.reach) : null),
      impressions: metric(sum(cur, (r) => r.impressions), hasPrev ? sum(prev, (r) => r.impressions) : null),
      views: metric(sum(cur, (r) => r.views), hasPrev ? sum(prev, (r) => r.views) : null),
      interactions: metric(sum(cur, (r) => r.interactions), hasPrev ? sum(prev, (r) => r.interactions) : null),
      avgRetentionPct: allRets.length ? Math.round((allRets.reduce((a, b) => a + b, 0) / allRets.length) * 10) / 10 : null,
    },
    daily: [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, vals]) => ({ date, ...vals })),
    byPlatform,
    comparison: [
      { name: business.name, socialLinks: business.socialLinks ?? {}, isOwn: true },
      ...(business.competitors ?? []).map((entry) => ({ ...entry, isOwn: false })),
    ].flatMap(({ name, socialLinks, isOwn }) => AnalyticsPlatform.options.flatMap((platform) => {
      const profileUrl = socialLinks[platform];
      if (!profileUrl) return [];
      const rollup = isOwn ? byPlatform.find((row) => row.provider === platform) : undefined;
      const posts = isOwn ? bucket.posts.filter((post) => post.provider === platform && post.views !== undefined) : [];
      const dates = posts.filter((post) => post.publishedAt && post.publishedAt >= new Date(startMs).toISOString());
      return [{
        name, platform, profileUrl, isOwn, enabled: true,
        handle: formatSocialLinkDisplay(platform, profileUrl) ?? profileUrl,
        followers: rollup?.followers ?? undefined,
        averageViews: posts.length ? posts.reduce((total, post) => total + (post.views ?? 0), 0) / posts.length : undefined,
        postsPerWeek: dates.length ? dates.length * 7 / days : undefined,
        source: rollup?.sources.includes("csv_import") ? "csv" : rollup ? "ytdlp" : undefined,
        collectedAt: posts.map((post) => post.capturedAt).sort().at(-1),
      }];
    })),
    topPosts: [...bucket.posts].sort((a, b) => (b.views ?? b.reach ?? 0) - (a.views ?? a.reach ?? 0)),
  });
}

interface DemoWebSession {
  timestampMs: number;
  path: string;
  referrer: string;
  country: string;
  region: string;
  city: string;
  language: string;
  device: "mobile" | "desktop" | "tablet";
  browser: string;
  os: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  event?: string;
  hostname: string;
  pageviews: number;
  bounced: boolean;
  durationSec: number;
}

const DEMO_GEO = [
  { country: "IT", region: "Campania", city: "Nápoles", language: "it-IT", weight: 42 },
  { country: "IT", region: "Lombardia", city: "Milán", language: "it-IT", weight: 18 },
  { country: "ES", region: "Comunidad Valenciana", city: "Valencia", language: "es-ES", weight: 18 },
  { country: "ES", region: "Comunidad de Madrid", city: "Madrid", language: "es-ES", weight: 8 },
  { country: "FR", region: "Île-de-France", city: "París", language: "fr-FR", weight: 7 },
  { country: "DE", region: "Baviera", city: "Múnich", language: "de-DE", weight: 4 },
  { country: "GB", region: "Londres", city: "Londres", language: "en-GB", weight: 3 },
] as const;

const DEMO_ENV = [
  { device: "mobile" as const, os: "iOS", browser: "Safari", weight: 44 },
  { device: "mobile" as const, os: "Android", browser: "Chrome", weight: 32 },
  { device: "desktop" as const, os: "macOS", browser: "Safari", weight: 7 },
  { device: "desktop" as const, os: "Windows 10", browser: "Chrome", weight: 9 },
  { device: "desktop" as const, os: "Windows 10", browser: "Edge", weight: 3 },
  { device: "desktop" as const, os: "Linux", browser: "Firefox", weight: 2 },
  { device: "tablet" as const, os: "iOS", browser: "Safari", weight: 3 },
] as const;

const DEMO_SOURCES = [
  { referrer: "instagram.com", utmSource: "instagram", utmMedium: "social", utmCampaign: "dal-banco-al-forno", weight: 36 },
  { referrer: "google.com", utmSource: "google", utmMedium: "organic", utmCampaign: "pizza-napoletana", weight: 27 },
  { referrer: "tiktok.com", utmSource: "tiktok", utmMedium: "social", utmCampaign: "impasto-24h", weight: 20 },
  { referrer: "(directo)", utmSource: undefined, utmMedium: undefined, utmCampaign: undefined, weight: 12 },
  { referrer: "facebook.com", utmSource: "facebook", utmMedium: "social", utmCampaign: "menu-invierno", weight: 5 },
] as const;

const DEMO_PAGES = [
  { path: "/", weight: 52 },
  { path: "/#carta", weight: 25 },
  { path: "/#visitanos", weight: 13 },
  { path: "/#galeria", weight: 7 },
  { path: "/reservas", weight: 3 },
] as const;

const DEMO_EVENTS = [
  { event: "ver_carta", weight: 34 },
  { event: "click_reservar", weight: 24 },
  { event: "reproducir_reel", weight: 22 },
  { event: "click_whatsapp", weight: 12 },
  { event: undefined, weight: 8 },
] as const;

function pickWeighted<T extends { weight: number }>(list: readonly T[], seed: number): T {
  const total = list.reduce((sum, item) => sum + item.weight, 0);
  let cursor = ((seed % total) + total) % total;
  for (const item of list) {
    if (cursor < item.weight) return item;
    cursor -= item.weight;
  }
  return list[0]!;
}

function generateDemoWebSessions(startMs: number, endMs: number, primaryHost: string): DemoWebSession[] {
  const spanMs = Math.max(3_600_000, endMs - startMs);
  const spanDays = spanMs / 86_400_000;
  // Deterministic density: ~24 sessions/day, capped cleanly for performance
  const count = Math.max(28, Math.min(900, Math.round(spanDays * 22)));
  const sessions: DemoWebSession[] = [];
  const secondaryHost = primaryHost.startsWith("www.") ? primaryHost.slice(4) : `www.${primaryHost}`;

  for (let i = 0; i < count; i++) {
    const ratio = (i + 0.35) / count;
    const ts = Math.round(startMs + ratio * spanMs);
    const s1 = (i * 37 + 13) % 997;
    const s2 = (i * 53 + 29) % 991;
    const s3 = (i * 71 + 41) % 983;
    const s4 = (i * 89 + 59) % 977;
    const s5 = (i * 101 + 67) % 971;

    const geo = pickWeighted(DEMO_GEO, s1);
    const env = pickWeighted(DEMO_ENV, s2);
    const src = pickWeighted(DEMO_SOURCES, s3);
    const page = pickWeighted(DEMO_PAGES, s4);
    const ev = pickWeighted(DEMO_EVENTS, s5);
    const bounced = (i * 17 + 3) % 100 < 34;
    const pageviews = bounced ? 1 : 2 + (i % 4);
    const durationSec = bounced ? 12 + (i % 18) : 55 + ((i * 23) % 135);

    sessions.push({
      timestampMs: ts,
      path: page.path,
      referrer: src.referrer,
      country: geo.country,
      region: geo.region,
      city: geo.city,
      language: geo.language,
      device: env.device,
      browser: env.browser,
      os: env.os,
      utmSource: src.utmSource,
      utmMedium: src.utmMedium,
      utmCampaign: src.utmCampaign,
      event: ev.event,
      hostname: i % 8 === 0 ? secondaryHost : primaryHost,
      pageviews,
      bounced,
      durationSec,
    });
  }
  return sessions;
}

function matchesTextFilter(value: string | undefined, filter: string | undefined, exact = false): boolean {
  if (!filter) return true;
  if (!value) return false;
  const normVal = value.trim().toLowerCase();
  const normFilter = filter.trim().toLowerCase();
  return exact ? normVal === normFilter : normVal.includes(normFilter);
}

function filterDemoSessions(sessions: DemoWebSession[], query?: WebAnalyticsFilters): DemoWebSession[] {
  if (!query) return sessions;
  return sessions.filter((s) =>
    matchesTextFilter(s.path, query.path) &&
    matchesTextFilter(s.referrer, query.referrer) &&
    matchesTextFilter(s.country, query.country, true) &&
    matchesTextFilter(s.region, query.region) &&
    matchesTextFilter(s.city, query.city) &&
    matchesTextFilter(s.device, query.device, true) &&
    matchesTextFilter(s.browser, query.browser) &&
    matchesTextFilter(s.os, query.os) &&
    matchesTextFilter(s.language, query.language) &&
    matchesTextFilter(s.utmSource, query.utmSource) &&
    matchesTextFilter(s.utmMedium, query.utmMedium) &&
    matchesTextFilter(s.utmCampaign, query.utmCampaign) &&
    matchesTextFilter(s.event, query.event) &&
    matchesTextFilter(s.hostname, query.hostname),
  );
}

function aggregateDemoMetric(sessions: DemoWebSession[], pick: (s: DemoWebSession) => string | undefined, weightFn?: (s: DemoWebSession) => number): WebMetricItem[] {
  const counts = new Map<string, number>();
  for (const s of sessions) {
    const label = pick(s);
    if (!label) continue;
    counts.set(label, (counts.get(label) ?? 0) + (weightFn ? weightFn(s) : 1));
  }
  return [...counts.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);
}

function aggregateDemoTimeseries(sessions: DemoWebSession[], unit: "hour" | "day" | "month"): WebTimeseriesPoint[] {
  const buckets = new Map<string, { pageviews: number; visitors: number }>();
  for (const s of sessions) {
    const iso = new Date(s.timestampMs).toISOString();
    const key =
      unit === "hour"
        ? `${iso.slice(0, 10)} ${iso.slice(11, 13)}:00`
        : unit === "month"
          ? iso.slice(0, 7)
          : iso.slice(0, 10);
    const cur = buckets.get(key) ?? { pageviews: 0, visitors: 0 };
    cur.pageviews += s.pageviews;
    cur.visitors += 1;
    buckets.set(key, cur);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, vals]) => ({ date, pageviews: vals.pageviews, visitors: vals.visitors }));
}

function summarizeDemoSessions(sessions: DemoWebSession[], factor = 1) {
  const visits = Math.round(sessions.length * factor);
  const visitors = Math.max(0, Math.round(visits * 0.79));
  const pageviews = Math.round(sessions.reduce((sum, s) => sum + s.pageviews, 0) * factor);
  const bounces = Math.round(sessions.filter((s) => s.bounced).length * factor);
  const totaltime = Math.round(sessions.reduce((sum, s) => sum + s.durationSec, 0) * factor);
  const bounceRate = visits > 0 ? Math.min(100, Math.round((bounces / visits) * 1000) / 10) : 0;
  const avgDurationSec = visits > 0 ? Math.round((totaltime / visits) * 10) / 10 : 0;
  return { visitors, visits, pageviews, bounces, bounceRate, totaltime, avgDurationSec };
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

function resolveMockWebDateRange(
  input: { days?: number; query?: WebAnalyticsFilters },
  now: Date,
): { startMs: number; endMs: number; unit: "hour" | "day" | "month"; period: { start: string; end: string; days: number } } {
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
    unit,
    period: { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), days },
  };
}

export function buildMockWebAnalytics(
  business: Business,
  bucket: MockAnalyticsBucket,
  daysOrQuery: number | WebAnalyticsFilters,
): WebAnalyticsResponse {
  const now = new Date();
  const query = typeof daysOrQuery === "number" ? undefined : daysOrQuery;
  const daysInput = typeof daysOrQuery === "number" ? daysOrQuery : undefined;
  const { startMs, endMs, unit, period } = resolveMockWebDateRange({ days: daysInput, query }, now);
  const compareEnabled = query?.compare !== "none";

  if (!bucket.umami.enabled || !bucket.umami.websiteId) {
    return WebAnalyticsResponse.parse({
      businessId: business.id,
      generatedAt: now.toISOString(),
      isExample: true,
      source: "Umami",
      period,
      unit,
      compareEnabled,
      appliedFilters: query,
      status: "disconnected",
      mode: bucket.umami.mode,
      siteId: bucket.umami.websiteId,
      scriptUrl: bucket.umami.scriptUrl,
      timeseries: [],
      topPages: [],
      referrers: [],
      countries: [],
      devices: [],
    });
  }

  const host = bucket.umami.domain || "fuocolento.example";
  const allCurrent = generateDemoWebSessions(startMs, endMs, host);
  const currentSessions = filterDemoSessions(allCurrent, query);
  const spanMs = Math.max(3_600_000, endMs - startMs);
  const prevStartMs = startMs - spanMs;
  const prevSessions = compareEnabled ? filterDemoSessions(generateDemoWebSessions(prevStartMs, startMs, host), query) : [];

  const ratio = allCurrent.length > 0 ? currentSessions.length / allCurrent.length : 0;
  const activeVisitors = currentSessions.length === 0 ? 0 : Math.max(1, Math.round(5 * ratio));

  if (currentSessions.length === 0) {
    return WebAnalyticsResponse.parse({
      businessId: business.id,
      generatedAt: now.toISOString(),
      isExample: true,
      source: "Umami",
      period,
      unit,
      compareEnabled,
      activeVisitors: 0,
      appliedFilters: query,
      status: "empty",
      mode: bucket.umami.mode,
      siteId: bucket.umami.websiteId,
      scriptUrl: bucket.umami.scriptUrl,
      metrics: summarizeDemoSessions([]),
      previous: compareEnabled ? summarizeDemoSessions(prevSessions, 0.85) : undefined,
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

  const metrics = summarizeDemoSessions(currentSessions, 1);
  const previous = compareEnabled ? summarizeDemoSessions(prevSessions, 0.86) : undefined;
  const timeseries = aggregateDemoTimeseries(currentSessions, unit);
  const previousTimeseries = compareEnabled
    ? aggregateDemoTimeseries(prevSessions, unit).map((pt) => ({
        ...pt,
        pageviews: Math.round(pt.pageviews * 0.86),
        visitors: Math.round(pt.visitors * 0.86),
      }))
    : undefined;

  return WebAnalyticsResponse.parse({
    businessId: business.id,
    generatedAt: now.toISOString(),
    isExample: true,
    source: "Umami",
    period,
    unit,
    compareEnabled,
    activeVisitors,
    appliedFilters: query,
    status: "ready",
    mode: bucket.umami.mode,
    siteId: bucket.umami.websiteId,
    scriptUrl: bucket.umami.scriptUrl,
    metrics,
    previous,
    timeseries,
    previousTimeseries,
    topPages: aggregateDemoMetric(currentSessions, (s) => s.path, (s) => s.pageviews),
    referrers: aggregateDemoMetric(currentSessions, (s) => s.referrer),
    countries: aggregateDemoMetric(currentSessions, (s) => s.country),
    devices: aggregateDemoMetric(currentSessions, (s) => s.device),
    browsers: aggregateDemoMetric(currentSessions, (s) => s.browser),
    operatingSystems: aggregateDemoMetric(currentSessions, (s) => s.os),
    events: aggregateDemoMetric(currentSessions, (s) => s.event),
    regions: aggregateDemoMetric(currentSessions, (s) => s.region),
    cities: aggregateDemoMetric(currentSessions, (s) => s.city),
    languages: aggregateDemoMetric(currentSessions, (s) => s.language),
    hostnames: aggregateDemoMetric(currentSessions, (s) => s.hostname),
    utmSources: aggregateDemoMetric(currentSessions, (s) => s.utmSource),
    utmMediums: aggregateDemoMetric(currentSessions, (s) => s.utmMedium),
    utmCampaigns: aggregateDemoMetric(currentSessions, (s) => s.utmCampaign),
  });
}

export function buildMockAnalyticsReport(
  business: Business,
  bucket: MockAnalyticsBucket,
  contents: ContentItem[],
  days: number,
): AnalyticsReport {
  const now = new Date();
  const endMs = now.getTime();
  const startMs = endMs - days * 86_400_000;
  const web = buildMockWebAnalytics(business, bucket, days);

  return AnalyticsReport.parse({
    businessId: business.id,
    businessName: business.name,
    generatedAt: now.toISOString(),
    period: { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString() },
    traffic:
      web.status === "ready" && web.siteId && web.metrics
        ? {
            source: "Umami",
            checkedAt: now.toISOString(),
            status: "ready",
            siteId: web.siteId,
            metrics: {
              pageviews: web.metrics.pageviews,
              visitors: web.metrics.visitors,
              visits: web.metrics.visits,
              bounces: web.metrics.bounces,
              totaltime: web.metrics.totaltime,
            },
          }
        : {
            source: "Umami",
            checkedAt: now.toISOString(),
            status: "disconnected",
          },
    operations: {
      source: "Marketing OS",
      pieces: contents.map((c) => ({
        id: c.id,
        campaignId: c.campaignId,
        title: c.title,
        kind: c.kind,
        status: c.status,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      })),
      renders: [],
      jobs: [],
    },
    social: { status: "disabled" },
    manualPreparation: { status: "disabled" },
  });
}

export function mockImportCsv(
  business: Business,
  bucket: MockAnalyticsBucket,
  contents: ContentItem[],
  body: ImportCsvBody,
): ImportCsvResponse {
  const parsed = parseMockCsv(business.id, body, contents);
  bucket.daily.push(...parsed.daily);
  bucket.posts.unshift(...parsed.posts);
  const providerKey = body.provider === "meta" ? "instagram" : body.provider;
  const prev = bucket.integrations[providerKey];
  bucket.integrations[providerKey] = {
    ...(prev ?? {
      provider: providerKey,
      configuredOnServer: false,
      missingEnv: [],
      hasCredentials: false,
    }),
    status: "connected",
    mode: "csv_import",
    lastSyncAt: new Date().toISOString(),
  };
  return ImportCsvResponse.parse({
    provider: body.provider,
    importedDaily: parsed.daily.length,
    importedPosts: parsed.posts.length,
    matchedContentCount: parsed.matched,
    warnings: [],
  });
}

export function mockSaveUmamiConfig(
  business: Business,
  bucket: MockAnalyticsBucket,
  rawBody: unknown,
): SaveUmamiConfigResponse {
  const body = SaveUmamiConfigBody.parse(rawBody);
  const websiteId =
    body.websiteId ??
    bucket.umami.websiteId ??
    (body.enabled && body.createWebsite ? DEMO_UMAMI_SITE_ID : undefined);

  if (body.enabled && !websiteId) {
    throw new Error("Introduce un Website ID (UUID) o activa «Crear sitio automáticamente» para activar Umami.");
  }

  const scriptUrl =
    body.scriptUrl ??
    (body.mode === "self_hosted" && body.apiBaseUrl
      ? `${body.apiBaseUrl.replace(/\/+$/, "").replace(/\/api$/i, "")}/script.js`
      : "https://cloud.umami.is/script.js");

  const umami = UmamiWebsiteConfig.parse({
    enabled: body.enabled,
    mode: body.mode,
    websiteId,
    scriptUrl,
    apiBaseUrl: body.mode === "cloud" ? "https://api.umami.is/v1" : body.apiBaseUrl,
    domain: body.domain ?? bucket.umami.domain ?? "fuocolento.example",
  });
  bucket.umami = umami;

  const now = new Date().toISOString();
  const integration: IntegrationSummary = {
    provider: "umami",
    status: umami.enabled ? "connected" : "disconnected",
    mode: umami.mode === "cloud" ? "umami_cloud" : "umami_self_hosted",
    configuredOnServer: true,
    missingEnv: [],
    websiteId: umami.websiteId,
    scriptUrl: umami.scriptUrl,
    apiBaseUrl: umami.apiBaseUrl,
    domain: umami.domain,
    hasCredentials: Boolean(body.apiKey || body.token || body.username || bucket.integrations.umami?.hasCredentials),
    lastSyncAt: now,
  };
  bucket.integrations.umami = integration;

  const jobId = newId("job");
  if (body.rebuild) {
    bucket.latestWebsiteBuild = {
      jobId,
      status: "completed",
      progress: 1,
      progressLabel: umami.enabled
        ? "Sitio recompilado con script Umami diferido (ejemplo)"
        : "Sitio recompilado sin seguimiento Umami (ejemplo)",
      result: {
        projectDir: `workspaces/${business.slug}/website`,
        distDir: `workspaces/${business.slug}/website/dist`,
        pages: ["/"],
        sizeBytes: 1_942_320,
        warnings: [
          `«${business.slug}» está marcado como negocio de ejemplo.`,
          ...(umami.enabled
            ? [`Script Umami incluido en <head> con defer (ID ${umami.websiteId}).`]
            : ["Seguimiento Umami desactivado en el sitio generado."]),
        ],
        builtAt: now,
        zipSizeBytes: 1_620_400,
        zipLocation: "local",
      },
    };
  }

  return SaveUmamiConfigResponse.parse({
    umami,
    integration,
    buildJob: body.rebuild ? { jobId, status: "completed" } : undefined,
    message: umami.enabled
      ? "Umami activado en modo demostración y sitio web actualizado."
      : "Umami desactivado y script retirado del sitio web.",
  });
}
