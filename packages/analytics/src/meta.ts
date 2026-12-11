import {
  AnalyticsDailySnapshot,
  AnalyticsPostSnapshot,
  newId,
  type Business,
  type ContentItem,
} from "@mos/schemas";
import { matchContentId } from "./match.ts";
import type {
  AnalyticsProvider,
  OAuthSecrets,
  ProviderConfigStatus,
  ProviderConnectResult,
  ProviderSyncOutput,
  StoredIntegration,
} from "./types.ts";

const META_GRAPH_VERSION = "v22.0";
const META_OAUTH_AUTHORIZE_URL = `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`;
const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
const META_SCOPES = [
  "instagram_basic",
  "instagram_manage_insights",
  "pages_show_list",
  "pages_read_engagement",
  "read_insights",
];

export function metaConfigStatus(env: NodeJS.ProcessEnv): ProviderConfigStatus {
  const missing: string[] = [];
  if (!env.META_APP_ID?.trim()) missing.push("META_APP_ID");
  if (!env.META_APP_SECRET?.trim()) missing.push("META_APP_SECRET");
  if (missing.length > 0) {
    return {
      configured: false,
      missingEnv: missing,
      message: "Falta configurar la app de Meta (META_APP_ID y META_APP_SECRET en .env).",
    };
  }
  return {
    configured: true,
    missingEnv: [],
    message: "Conector OAuth de Meta (Instagram profesional y Páginas de Facebook) listo.",
  };
}

export function buildMetaConnectUrl(params: {
  env: NodeJS.ProcessEnv;
  redirectUri: string;
  state: string;
}): ProviderConnectResult {
  const status = metaConfigStatus(params.env);
  if (!status.configured) {
    return {
      status: "not_configured",
      missingEnv: status.missingEnv,
      message: status.message,
    };
  }
  const url = new URL(META_OAUTH_AUTHORIZE_URL);
  url.searchParams.set("client_id", params.env.META_APP_ID!.trim());
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("state", params.state);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", META_SCOPES.join(","));
  return {
    status: "disconnected",
    authUrl: url.href,
    state: params.state,
    missingEnv: [],
    message: "Autoriza tu cuenta profesional de Instagram o Página de Facebook en Meta.",
  };
}

interface MetaTokenResponse {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
}

interface MetaAccountsResponse {
  data?: Array<{
    id?: string;
    name?: string;
    access_token?: string;
    instagram_business_account?: {
      id?: string;
      username?: string;
      name?: string;
    };
  }>;
}

export async function exchangeMetaCode(params: {
  env: NodeJS.ProcessEnv;
  code: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  secrets: OAuthSecrets;
  accountId?: string;
  accountHandle?: string;
  accountName?: string;
}> {
  const status = metaConfigStatus(params.env);
  if (!status.configured) throw new Error(status.message);
  const fetchImpl = params.fetchImpl ?? fetch;

  const tokenUrl = new URL(`${META_GRAPH_BASE}/oauth/access_token`);
  tokenUrl.searchParams.set("client_id", params.env.META_APP_ID!.trim());
  tokenUrl.searchParams.set("client_secret", params.env.META_APP_SECRET!.trim());
  tokenUrl.searchParams.set("redirect_uri", params.redirectUri);
  tokenUrl.searchParams.set("code", params.code);

  const tokenRes = await fetchImpl(tokenUrl, {
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!tokenRes.ok) {
    throw new Error(`Meta OAuth rechazó el intercambio del código (HTTP ${tokenRes.status}).`);
  }
  const tokenJson = (await tokenRes.json()) as MetaTokenResponse;
  if (!tokenJson.access_token) {
    throw new Error("Meta OAuth no devolvió un token de acceso válido.");
  }

  // Exchange for long-lived token (60 days, free) when possible.
  let accessToken = tokenJson.access_token;
  let expiresIn = tokenJson.expires_in;
  try {
    const longUrl = new URL(`${META_GRAPH_BASE}/oauth/access_token`);
    longUrl.searchParams.set("grant_type", "fb_exchange_token");
    longUrl.searchParams.set("client_id", params.env.META_APP_ID!.trim());
    longUrl.searchParams.set("client_secret", params.env.META_APP_SECRET!.trim());
    longUrl.searchParams.set("fb_exchange_token", accessToken);
    const longRes = await fetchImpl(longUrl, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (longRes.ok) {
      const longJson = (await longRes.json()) as MetaTokenResponse;
      if (longJson.access_token) {
        accessToken = longJson.access_token;
        expiresIn = longJson.expires_in ?? expiresIn;
      }
    }
  } catch {
    // Keep short-lived token if long-lived exchange is unavailable.
  }

  // Discover connected Instagram Business account and Facebook Page.
  let accountId: string | undefined;
  let accountHandle: string | undefined;
  let accountName: string | undefined;
  let pageId: string | undefined;
  try {
    const accountsUrl = new URL(`${META_GRAPH_BASE}/me/accounts`);
    accountsUrl.searchParams.set("fields", "id,name,instagram_business_account{id,username,name}");
    accountsUrl.searchParams.set("access_token", accessToken);
    const accRes = await fetchImpl(accountsUrl, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (accRes.ok) {
      const accJson = (await accRes.json()) as MetaAccountsResponse;
      const page = accJson.data?.find((item) => item.instagram_business_account?.id) ?? accJson.data?.[0];
      pageId = page?.id;
      const ig = page?.instagram_business_account;
      accountId = ig?.id ?? page?.id;
      accountHandle = ig?.username ? `@${ig.username}` : undefined;
      accountName = ig?.name ?? page?.name;
    }
  } catch {
    // Metadata lookup is best-effort during callback.
  }

  return {
    secrets: {
      accessToken,
      tokenType: tokenJson.token_type ?? "bearer",
      expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : undefined,
      scope: META_SCOPES.join(","),
      accountId,
      pageId,
    },
    accountId,
    accountHandle,
    accountName,
  };
}

interface MetaMediaResponse {
  data?: Array<{
    id?: string;
    caption?: string;
    media_type?: string;
    permalink?: string;
    timestamp?: string;
    like_count?: number;
    comments_count?: number;
    insights?: {
      data?: Array<{ name?: string; values?: Array<{ value?: number }> }>;
    };
  }>;
}

interface MetaAccountInfoResponse {
  id?: string;
  username?: string;
  name?: string;
  followers_count?: number;
}

export async function syncMetaInsights(params: {
  business: Business;
  integration: StoredIntegration;
  contents?: ContentItem[];
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<ProviderSyncOutput> {
  const accessToken = typeof params.integration.secrets.accessToken === "string"
    ? params.integration.secrets.accessToken
    : undefined;
  const accountId =
    params.integration.accountId ??
    (typeof params.integration.secrets.accountId === "string" ? params.integration.secrets.accountId : undefined);
  if (!accessToken || !accountId) {
    throw new Error("Falta token o identificador de cuenta profesional de Meta. Vuelve a conectar la cuenta.");
  }

  const fetchImpl = params.fetchImpl ?? fetch;
  const now = params.now ?? new Date();
  const capturedAt = now.toISOString();
  const today = capturedAt.slice(0, 10);

  const profileUrl = new URL(`${META_GRAPH_BASE}/${encodeURIComponent(accountId)}`);
  profileUrl.searchParams.set("fields", "id,username,name,followers_count");
  profileUrl.searchParams.set("access_token", accessToken);
  const profileRes = await fetchImpl(profileUrl, {
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!profileRes.ok) {
    throw new Error(`Meta Graph API rechazó la lectura de la cuenta (HTTP ${profileRes.status}).`);
  }
  const profile = (await profileRes.json()) as MetaAccountInfoResponse;

  const mediaUrl = new URL(`${META_GRAPH_BASE}/${encodeURIComponent(accountId)}/media`);
  mediaUrl.searchParams.set(
    "fields",
    "id,caption,media_type,permalink,timestamp,like_count,comments_count,insights.metric(reach,views,saved,shares)",
  );
  mediaUrl.searchParams.set("limit", "25");
  mediaUrl.searchParams.set("access_token", accessToken);

  const mediaRes = await fetchImpl(mediaUrl, {
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  const mediaJson = mediaRes.ok ? ((await mediaRes.json()) as MetaMediaResponse) : { data: [] };

  const posts: AnalyticsPostSnapshot[] = [];
  let totalReach = 0;
  let totalViews = 0;
  let totalLikes = 0;
  let totalComments = 0;
  let totalShares = 0;
  let totalSaves = 0;

  for (const item of mediaJson.data ?? []) {
    if (!item.id) continue;
    const metricMap = new Map<string, number>();
    for (const metric of item.insights?.data ?? []) {
      const value = metric.values?.[0]?.value;
      if (metric.name && typeof value === "number" && Number.isFinite(value) && value >= 0) {
        metricMap.set(metric.name, Math.round(value));
      }
    }
    const reach = metricMap.get("reach");
    const views = metricMap.get("views") ?? metricMap.get("plays") ?? metricMap.get("impressions");
    const saves = metricMap.get("saved") ?? 0;
    const shares = metricMap.get("shares") ?? 0;
    const likes = typeof item.like_count === "number" ? Math.max(0, Math.round(item.like_count)) : 0;
    const comments = typeof item.comments_count === "number" ? Math.max(0, Math.round(item.comments_count)) : 0;
    const interactions = likes + comments + shares + saves;

    totalReach += reach ?? 0;
    totalViews += views ?? 0;
    totalLikes += likes;
    totalComments += comments;
    totalShares += shares;
    totalSaves += saves;

    const firstLine = (item.caption ?? "").split(/\r?\n/)[0]?.trim();
    const title = firstLine && firstLine.length > 0 ? firstLine.slice(0, 120) : `Publicación ${item.id}`;
    const publishedAt = item.timestamp && !Number.isNaN(Date.parse(item.timestamp))
      ? new Date(item.timestamp).toISOString()
      : undefined;

    posts.push(
      AnalyticsPostSnapshot.parse({
        id: newId("snapshot"),
        businessId: params.business.id,
        contentId: matchContentId(item.caption ?? title, params.contents),
        provider: "instagram",
        source: "oauth_api",
        externalId: item.id,
        title,
        url: item.permalink,
        publishedAt,
        reach,
        views,
        likes,
        comments,
        shares,
        saves,
        interactions,
        capturedAt,
      }),
    );
  }

  const daily = [
    AnalyticsDailySnapshot.parse({
      id: newId("snapshot"),
      businessId: params.business.id,
      provider: "instagram",
      source: "oauth_api",
      date: today,
      followers: typeof profile.followers_count === "number" ? Math.max(0, Math.round(profile.followers_count)) : undefined,
      reach: totalReach,
      views: totalViews,
      likes: totalLikes,
      comments: totalComments,
      shares: totalShares,
      saves: totalSaves,
      interactions: totalLikes + totalComments + totalShares + totalSaves,
      capturedAt,
    }),
  ];

  return {
    daily,
    posts,
    accountId: profile.id ?? accountId,
    accountHandle: profile.username ? `@${profile.username}` : params.integration.accountHandle,
    accountName: profile.name ?? params.integration.accountName,
  };
}

export const metaOAuthProvider: AnalyticsProvider = {
  id: "meta",
  label: "Meta (Instagram y Facebook)",
  mode: "oauth",
  configStatus: metaConfigStatus,
  buildConnectUrl: ({ env, redirectUri, state }) => buildMetaConnectUrl({ env, redirectUri, state }),
  exchangeCode: exchangeMetaCode,
  sync: ({ business, integration, contents, fetchImpl, now }) => {
    if (!integration) throw new Error("Conecta primero tu cuenta profesional de Meta.");
    return syncMetaInsights({ business, integration, contents, fetchImpl, now });
  },
};
