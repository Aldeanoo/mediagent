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

const TIKTOK_AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";
const TIKTOK_API_BASE = "https://open.tiktokapis.com/v2";
const TIKTOK_SCOPES = ["user.info.basic", "user.info.stats", "video.list"];

export function tiktokConfigStatus(env: NodeJS.ProcessEnv): ProviderConfigStatus {
  const missing: string[] = [];
  if (!env.TIKTOK_CLIENT_KEY?.trim()) missing.push("TIKTOK_CLIENT_KEY");
  if (!env.TIKTOK_CLIENT_SECRET?.trim()) missing.push("TIKTOK_CLIENT_SECRET");
  if (missing.length > 0) {
    return {
      configured: false,
      missingEnv: missing,
      message: "Falta configurar la app de TikTok (TIKTOK_CLIENT_KEY y TIKTOK_CLIENT_SECRET en .env).",
    };
  }
  return {
    configured: true,
    missingEnv: [],
    message: "Conector OAuth de TikTok (Login Kit + Display API v2) listo.",
  };
}

export function buildTikTokConnectUrl(params: {
  env: NodeJS.ProcessEnv;
  redirectUri: string;
  state: string;
}): ProviderConnectResult {
  const status = tiktokConfigStatus(params.env);
  if (!status.configured) {
    return {
      status: "not_configured",
      missingEnv: status.missingEnv,
      message: status.message,
    };
  }
  const url = new URL(TIKTOK_AUTHORIZE_URL);
  url.searchParams.set("client_key", params.env.TIKTOK_CLIENT_KEY!.trim());
  url.searchParams.set("scope", TIKTOK_SCOPES.join(","));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("state", params.state);
  return {
    status: "disconnected",
    authUrl: url.href,
    state: params.state,
    missingEnv: [],
    message: "Autoriza tu cuenta de TikTok mediante Login Kit para sincronizar métricas.",
  };
}

interface TikTokTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
  scope?: string;
  open_id?: string;
}

interface TikTokUserInfoResponse {
  data?: {
    user?: {
      open_id?: string;
      display_name?: string;
      username?: string;
      follower_count?: number;
      likes_count?: number;
      video_count?: number;
    };
  };
}

interface TikTokVideoListResponse {
  data?: {
    videos?: Array<{
      id?: string;
      title?: string;
      video_description?: string;
      create_time?: number;
      share_url?: string;
      view_count?: number;
      like_count?: number;
      comment_count?: number;
      share_count?: number;
      duration?: number;
    }>;
  };
}

export async function exchangeTikTokCode(params: {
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
  const status = tiktokConfigStatus(params.env);
  if (!status.configured) throw new Error(status.message);
  const fetchImpl = params.fetchImpl ?? fetch;

  const form = new URLSearchParams({
    client_key: params.env.TIKTOK_CLIENT_KEY!.trim(),
    client_secret: params.env.TIKTOK_CLIENT_SECRET!.trim(),
    code: params.code,
    grant_type: "authorization_code",
    redirect_uri: params.redirectUri,
  });

  const tokenRes = await fetchImpl(`${TIKTOK_API_BASE}/oauth/token/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: form.toString(),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!tokenRes.ok) {
    throw new Error(`TikTok OAuth rechazó el intercambio del código (HTTP ${tokenRes.status}).`);
  }
  const tokenJson = (await tokenRes.json()) as TikTokTokenResponse;
  if (!tokenJson.access_token) {
    throw new Error("TikTok OAuth no devolvió un token de acceso válido.");
  }

  let accountHandle: string | undefined;
  let accountName: string | undefined;
  let accountId = tokenJson.open_id;

  try {
    const infoUrl = new URL(`${TIKTOK_API_BASE}/user/info/`);
    infoUrl.searchParams.set("fields", "open_id,display_name,username");
    const infoRes = await fetchImpl(infoUrl, {
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (infoRes.ok) {
      const infoJson = (await infoRes.json()) as TikTokUserInfoResponse;
      const user = infoJson.data?.user;
      accountId = user?.open_id ?? accountId;
      accountName = user?.display_name;
      accountHandle = user?.username ? `@${user.username}` : undefined;
    }
  } catch {
    // Best effort profile lookup.
  }

  return {
    secrets: {
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token,
      expiresAt: tokenJson.expires_in
        ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
        : undefined,
      tokenType: tokenJson.token_type ?? "Bearer",
      scope: tokenJson.scope ?? TIKTOK_SCOPES.join(","),
      accountId,
    },
    accountId,
    accountHandle,
    accountName,
  };
}

export async function syncTikTokDisplay(params: {
  business: Business;
  integration: StoredIntegration;
  contents?: ContentItem[];
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<ProviderSyncOutput> {
  const accessToken = typeof params.integration.secrets.accessToken === "string"
    ? params.integration.secrets.accessToken
    : undefined;
  if (!accessToken) {
    throw new Error("Falta el token OAuth de TikTok. Vuelve a conectar la cuenta.");
  }

  const fetchImpl = params.fetchImpl ?? fetch;
  const now = params.now ?? new Date();
  const capturedAt = now.toISOString();
  const today = capturedAt.slice(0, 10);

  const infoUrl = new URL(`${TIKTOK_API_BASE}/user/info/`);
  infoUrl.searchParams.set("fields", "open_id,display_name,username,follower_count,likes_count,video_count");
  const infoRes = await fetchImpl(infoUrl, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!infoRes.ok) {
    throw new Error(`TikTok Display API rechazó la lectura del perfil (HTTP ${infoRes.status}).`);
  }
  const infoJson = (await infoRes.json()) as TikTokUserInfoResponse;
  const user = infoJson.data?.user;

  const listUrl = new URL(`${TIKTOK_API_BASE}/video/list/`);
  listUrl.searchParams.set(
    "fields",
    "id,title,video_description,create_time,share_url,view_count,like_count,comment_count,share_count,duration",
  );
  const listRes = await fetchImpl(listUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ max_count: 20 }),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  const listJson = listRes.ok ? ((await listRes.json()) as TikTokVideoListResponse) : { data: { videos: [] } };

  const posts: AnalyticsPostSnapshot[] = [];
  let totalViews = 0;
  let totalLikes = 0;
  let totalComments = 0;
  let totalShares = 0;

  for (const video of listJson.data?.videos ?? []) {
    if (!video.id) continue;
    const title = (video.title || video.video_description || `Vídeo ${video.id}`).trim().slice(0, 120);
    const views = Math.max(0, Math.round(video.view_count ?? 0));
    const likes = Math.max(0, Math.round(video.like_count ?? 0));
    const comments = Math.max(0, Math.round(video.comment_count ?? 0));
    const shares = Math.max(0, Math.round(video.share_count ?? 0));
    const interactions = likes + comments + shares;

    totalViews += views;
    totalLikes += likes;
    totalComments += comments;
    totalShares += shares;

    const publishedAt = typeof video.create_time === "number" && video.create_time > 0
      ? new Date(video.create_time * 1000).toISOString()
      : undefined;

    posts.push(
      AnalyticsPostSnapshot.parse({
        id: newId("snapshot"),
        businessId: params.business.id,
        contentId: matchContentId(video.video_description ?? title, params.contents),
        provider: "tiktok",
        source: "oauth_api",
        externalId: video.id,
        title,
        url: video.share_url,
        publishedAt,
        views,
        likes,
        comments,
        shares,
        interactions,
        capturedAt,
      }),
    );
  }

  const daily = [
    AnalyticsDailySnapshot.parse({
      id: newId("snapshot"),
      businessId: params.business.id,
      provider: "tiktok",
      source: "oauth_api",
      date: today,
      followers: typeof user?.follower_count === "number" ? Math.max(0, Math.round(user.follower_count)) : undefined,
      views: totalViews,
      likes: totalLikes,
      comments: totalComments,
      shares: totalShares,
      interactions: totalLikes + totalComments + totalShares,
      capturedAt,
    }),
  ];

  return {
    daily,
    posts,
    accountId: user?.open_id ?? params.integration.accountId,
    accountHandle: user?.username ? `@${user.username}` : params.integration.accountHandle,
    accountName: user?.display_name ?? params.integration.accountName,
  };
}

export const tiktokOAuthProvider: AnalyticsProvider = {
  id: "tiktok",
  label: "TikTok (Display API)",
  mode: "oauth",
  configStatus: tiktokConfigStatus,
  buildConnectUrl: ({ env, redirectUri, state }) => buildTikTokConnectUrl({ env, redirectUri, state }),
  exchangeCode: exchangeTikTokCode,
  sync: ({ business, integration, contents, fetchImpl, now }) => {
    if (!integration) throw new Error("Conecta primero tu cuenta de TikTok.");
    return syncTikTokDisplay({ business, integration, contents, fetchImpl, now });
  },
};
