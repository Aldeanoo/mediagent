import {
  AnalyticsReport,
  ConnectIntegrationResponse,
  ImportCsvResponse,
  IntegrationSummary,
  SaveUmamiConfigBody,
  SaveUmamiConfigResponse,
  SocialAnalyticsResponse,
  SyncAnalyticsResponse,
  UmamiWebsiteConfig,
  WebAnalyticsResponse,
  newId,
  type AnalyticsDailySnapshot,
  type AnalyticsPostSnapshot,
  type AnalyticsProviderId,
  type Business,
  type ContentItem,
  type ImportCsvBody,
  type LatestWebsiteBuild,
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
      status: isDemoBiz ? "connected" : "not_configured",
      mode: isDemoBiz ? "csv_import" : "oauth",
      configuredOnServer: false,
      missingEnv: ["META_APP_ID", "META_APP_SECRET"],
      accountHandle: isDemoBiz ? "@fuocolento.example" : undefined,
      profileUrl: links.instagram,
      hasCredentials: false,
      lastSyncAt: isDemoBiz ? now : undefined,
      note: "Falta configurar META_APP_ID y META_APP_SECRET para OAuth directo. Puedes importar CSV de Meta Business Suite gratis.",
    },
    facebook: {
      provider: "facebook",
      status: "not_configured",
      mode: "oauth",
      configuredOnServer: false,
      missingEnv: ["META_APP_ID", "META_APP_SECRET"],
      profileUrl: links.facebook,
      hasCredentials: false,
      note: "Falta configurar la app de Meta (META_APP_ID y META_APP_SECRET). Admite importación CSV de Meta Business Suite.",
    },
    tiktok: {
      provider: "tiktok",
      status: isDemoBiz ? "connected" : "not_configured",
      mode: isDemoBiz ? "csv_import" : "oauth",
      configuredOnServer: false,
      missingEnv: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
      accountHandle: isDemoBiz ? "@fuocolento.example" : undefined,
      profileUrl: links.tiktok,
      hasCredentials: false,
      lastSyncAt: isDemoBiz ? now : undefined,
      note: "Falta configurar TIKTOK_CLIENT_KEY y TIKTOK_CLIENT_SECRET para Login Kit. Puedes importar CSV de TikTok Studio gratis.",
    },
    youtube: {
      provider: "youtube",
      status: "disconnected",
      mode: "public_api_key",
      configuredOnServer: true,
      missingEnv: [],
      profileUrl: links.youtube,
      hasCredentials: false,
      note: "Estadísticas públicas gratuitas vía YouTube Data API v3 (YOUTUBE_API_KEY) o CSV de YouTube Studio.",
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
    topPosts: [...bucket.posts].sort((a, b) => (b.views ?? b.reach ?? 0) - (a.views ?? a.reach ?? 0)),
  });
}

export function buildMockWebAnalytics(
  business: Business,
  bucket: MockAnalyticsBucket,
  days: number,
): WebAnalyticsResponse {
  const now = new Date();
  const endMs = now.getTime();
  const startMs = endMs - days * 86_400_000;
  const period = { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), days };

  if (!bucket.umami.enabled || !bucket.umami.websiteId) {
    return WebAnalyticsResponse.parse({
      businessId: business.id,
      generatedAt: now.toISOString(),
      isExample: true,
      source: "Umami",
      period,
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

  const scale = days === 7 ? 0.28 : days === 90 ? 2.75 : 1;
  const timeseries = Array.from({ length: Math.min(days, 30) }, (_, idx) => {
    const ago = Math.min(days, 30) - 1 - idx;
    const visitors = Math.round(24 + ((idx * 7) % 19));
    return {
      date: isoDayOffset(ago),
      visitors,
      pageviews: Math.round(visitors * 2.4),
    };
  });

  const visitors = Math.round(642 * scale);
  const visits = Math.round(815 * scale);
  const pageviews = Math.round(1960 * scale);
  const bounces = Math.round(visits * 0.34);
  const totaltime = Math.round(visits * 74);

  return WebAnalyticsResponse.parse({
    businessId: business.id,
    generatedAt: now.toISOString(),
    isExample: true,
    source: "Umami",
    period,
    status: "ready",
    mode: bucket.umami.mode,
    siteId: bucket.umami.websiteId,
    scriptUrl: bucket.umami.scriptUrl,
    metrics: {
      visitors,
      visits,
      pageviews,
      bounces,
      bounceRate: 34.0,
      totaltime,
      avgDurationSec: 74,
    },
    previous: {
      visitors: Math.round(visitors * 0.84),
      visits: Math.round(visits * 0.86),
      pageviews: Math.round(pageviews * 0.82),
      bounces: Math.round(bounces * 0.94),
      bounceRate: 37.2,
      totaltime: Math.round(totaltime * 0.8),
      avgDurationSec: 69,
    },
    timeseries,
    topPages: [
      { label: "/", value: Math.round(1120 * scale) },
      { label: "/#carta", value: Math.round(490 * scale) },
      { label: "/#visitanos", value: Math.round(230 * scale) },
      { label: "/#galeria", value: Math.round(120 * scale) },
    ],
    referrers: [
      { label: "instagram.com", value: Math.round(318 * scale) },
      { label: "google.com", value: Math.round(224 * scale) },
      { label: "tiktok.com", value: Math.round(168 * scale) },
      { label: "(directo)", value: Math.round(105 * scale) },
    ],
    countries: [
      { label: "IT", value: Math.round(432 * scale) },
      { label: "ES", value: Math.round(148 * scale) },
      { label: "FR", value: Math.round(41 * scale) },
      { label: "DE", value: Math.round(21 * scale) },
    ],
    devices: [
      { label: "Móvil", value: Math.round(496 * scale) },
      { label: "Ordenador", value: Math.round(128 * scale) },
      { label: "Tablet", value: Math.round(18 * scale) },
    ],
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

export function mockConnectIntegration(
  business: Business,
  bucket: MockAnalyticsBucket,
  provider: AnalyticsProviderId,
): ConnectIntegrationResponse {
  const now = new Date().toISOString();
  if (provider === "youtube") {
    const handle = business.socialLinks?.youtube ? "@fuocolento.example" : "@canal-demo";
    const summary: IntegrationSummary = {
      provider: "youtube",
      status: "public_only",
      mode: "public_api_key",
      configuredOnServer: true,
      missingEnv: [],
      accountId: "UC_DEMO_FUOCO_LENTO_01",
      accountHandle: handle,
      accountName: business.name,
      profileUrl: business.socialLinks?.youtube,
      hasCredentials: false,
      lastSyncAt: now,
      note: "Estadísticas públicas (ejemplo) sincronizadas mediante YouTube Data API v3.",
    };
    bucket.integrations.youtube = summary;
    bucket.daily.push({
      id: newId("snapshot"),
      businessId: business.id,
      provider: "youtube",
      source: "public_api",
      date: isoDayOffset(0),
      followers: 1280,
      views: 4860,
      likes: 342,
      comments: 29,
      interactions: 371,
      capturedAt: now,
    });
    if (!bucket.posts.some((p) => p.externalId === "yt_demo_forno_01")) {
      bucket.posts.push({
        id: newId("snapshot"),
        businessId: business.id,
        contentId: DEMO_IDS.contentOvenReel,
        provider: "youtube",
        source: "public_api",
        externalId: "yt_demo_forno_01",
        title: "Dal banco al forno (Short)",
        url: "https://youtube.com/@fuocolento.example",
        publishedAt: isoOffset(2),
        views: 4860,
        likes: 342,
        comments: 29,
        interactions: 371,
        capturedAt: now,
      });
    }
    return ConnectIntegrationResponse.parse({
      provider: "youtube",
      status: "public_only",
      missingEnv: [],
      message: `Canal ${handle} conectado en modo demostración (solo estadísticas públicas).`,
      integration: summary,
    });
  }

  if (provider === "meta" || provider === "instagram" || provider === "facebook") {
    return ConnectIntegrationResponse.parse({
      provider,
      status: "not_configured",
      missingEnv: ["META_APP_ID", "META_APP_SECRET"],
      message: "Falta configurar la app de Meta (META_APP_ID y META_APP_SECRET en .env). Mientras tanto, puedes importar el CSV de Meta Business Suite.",
    });
  }

  if (provider === "tiktok") {
    return ConnectIntegrationResponse.parse({
      provider: "tiktok",
      status: "not_configured",
      missingEnv: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
      message: "Falta configurar la app de TikTok (TIKTOK_CLIENT_KEY y TIKTOK_CLIENT_SECRET en .env). Mientras tanto, puedes importar el CSV de TikTok Studio.",
    });
  }

  return ConnectIntegrationResponse.parse({
    provider,
    status: "disconnected",
    missingEnv: [],
    message: "Esta plataforma no dispone de conexión OAuth gratuita inmediata.",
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

export function mockSyncAnalytics(
  business: Business,
  bucket: MockAnalyticsBucket,
): SyncAnalyticsResponse {
  const now = new Date().toISOString();
  const results: SyncAnalyticsResponse["results"] = [];
  if (bucket.integrations.youtube?.status === "public_only") {
    bucket.integrations.youtube.lastSyncAt = now;
    results.push({ provider: "youtube", status: "public_only", importedDaily: 1, importedPosts: 1 });
  }
  return SyncAnalyticsResponse.parse({ syncedAt: now, results });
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
