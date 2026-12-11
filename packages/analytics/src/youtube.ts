import {
  AnalyticsDailySnapshot,
  AnalyticsPostSnapshot,
  newId,
  type Business,
  type ContentItem,
} from "@mos/schemas";
import { matchContentId } from "./match.ts";
import type { AnalyticsProvider, ProviderConfigStatus, ProviderSyncOutput } from "./types.ts";

const YT_API_BASE = "https://www.googleapis.com/youtube/v3";

export interface YouTubeChannelTarget {
  kind: "id" | "handle" | "username";
  value: string;
}

/**
 * Extracts a YouTube channel ID (`UC...`), `@handle`, or legacy username from a URL or handle.
 */
export function parseYouTubeTarget(raw: string | undefined): YouTubeChannelTarget | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;

  if (/^UC[a-zA-Z0-9_-]{20,}$/.test(trimmed)) {
    return { kind: "id", value: trimmed };
  }
  if (trimmed.startsWith("@") && /^@[a-zA-Z0-9._-]{2,100}$/.test(trimmed)) {
    return { kind: "handle", value: trimmed.slice(1) };
  }

  const parsed = URL.parse(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  if (!parsed) {
    if (/^[a-zA-Z0-9._-]{2,100}$/.test(trimmed)) return { kind: "handle", value: trimmed };
    return undefined;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host !== "youtube.com" && host !== "m.youtube.com") return undefined;

  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length === 0) return undefined;
  if (segments[0]!.startsWith("@")) {
    return { kind: "handle", value: segments[0]!.slice(1) };
  }
  if (segments[0] === "channel" && segments[1]) {
    return { kind: "id", value: segments[1] };
  }
  if ((segments[0] === "user" || segments[0] === "c") && segments[1]) {
    return { kind: "username", value: segments[1] };
  }
  return { kind: "handle", value: segments[0]! };
}

function toNonNegInt(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return undefined;
  return Math.round(num);
}

interface YouTubeChannelsResponse {
  items?: Array<{
    id?: string;
    snippet?: { title?: string; customUrl?: string };
    statistics?: { viewCount?: string; subscriberCount?: string; videoCount?: string };
    contentDetails?: { relatedPlaylists?: { uploads?: string } };
  }>;
}

interface YouTubePlaylistItemsResponse {
  items?: Array<{
    contentDetails?: { videoId?: string; videoPublishedAt?: string };
    snippet?: { title?: string; publishedAt?: string };
  }>;
}

interface YouTubeVideosResponse {
  items?: Array<{
    id?: string;
    snippet?: { title?: string; publishedAt?: string };
    statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  }>;
}

async function fetchJson<T>(url: URL, fetchImpl: typeof fetch): Promise<T> {
  const response = await fetchImpl(url, {
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error(`YouTube Data API v3 devolvió HTTP ${response.status}.`);
  }
  return (await response.json()) as T;
}

export function youtubeConfigStatus(env: NodeJS.ProcessEnv): ProviderConfigStatus {
  const key = env.YOUTUBE_API_KEY?.trim();
  if (!key) {
    return {
      configured: false,
      missingEnv: ["YOUTUBE_API_KEY"],
      message: "Falta configurar YOUTUBE_API_KEY en el servidor (gratuita en Google Cloud, 10.000 unidades/día).",
    };
  }
  return {
    configured: true,
    missingEnv: [],
    message: "YouTube Data API v3 disponible para estadísticas públicas.",
  };
}

export async function syncYouTubePublic(params: {
  env: NodeJS.ProcessEnv;
  business: Business;
  channelRef?: string;
  contents?: ContentItem[];
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<ProviderSyncOutput> {
  const status = youtubeConfigStatus(params.env);
  if (!status.configured) throw new Error(status.message);
  const apiKey = params.env.YOUTUBE_API_KEY!.trim();
  const fetchImpl = params.fetchImpl ?? fetch;
  const now = params.now ?? new Date();
  const capturedAt = now.toISOString();
  const today = capturedAt.slice(0, 10);

  const rawRef =
    params.channelRef ??
    params.business.socialLinks?.youtube ??
    params.business.contact.social?.youtube;
  const target = parseYouTubeTarget(rawRef);
  if (!target) {
    throw new Error("Añade el canal de YouTube del negocio (@canal o URL) para consultar estadísticas públicas.");
  }

  // 1 quota unit: resolve channel snippet, statistics, and uploads playlist.
  const channelsUrl = new URL(`${YT_API_BASE}/channels`);
  channelsUrl.searchParams.set("part", "snippet,statistics,contentDetails");
  if (target.kind === "id") channelsUrl.searchParams.set("id", target.value);
  else if (target.kind === "handle") channelsUrl.searchParams.set("forHandle", target.value);
  else channelsUrl.searchParams.set("forUsername", target.value);
  channelsUrl.searchParams.set("key", apiKey);

  const channelData = await fetchJson<YouTubeChannelsResponse>(channelsUrl, fetchImpl);
  const channel = channelData.items?.[0];
  if (!channel?.id) {
    throw new Error("No se encontró el canal público de YouTube indicado.");
  }

  const followers = toNonNegInt(channel.statistics?.subscriberCount);
  const totalViews = toNonNegInt(channel.statistics?.viewCount);
  const uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads;
  const accountHandle = channel.snippet?.customUrl ?? (target.kind === "handle" ? `@${target.value}` : undefined);
  const accountName = channel.snippet?.title;

  const posts: AnalyticsPostSnapshot[] = [];
  let sumPostViews = 0;
  let sumPostLikes = 0;
  let sumPostComments = 0;

  if (uploadsPlaylistId) {
    // 1 quota unit: latest 25 uploaded videos.
    const playlistUrl = new URL(`${YT_API_BASE}/playlistItems`);
    playlistUrl.searchParams.set("part", "snippet,contentDetails");
    playlistUrl.searchParams.set("playlistId", uploadsPlaylistId);
    playlistUrl.searchParams.set("maxResults", "25");
    playlistUrl.searchParams.set("key", apiKey);

    const playlistData = await fetchJson<YouTubePlaylistItemsResponse>(playlistUrl, fetchImpl);
    const videoIds = (playlistData.items ?? [])
      .map((item) => item.contentDetails?.videoId)
      .filter((id): id is string => Boolean(id));

    if (videoIds.length > 0) {
      // 1 quota unit: batch video statistics.
      const videosUrl = new URL(`${YT_API_BASE}/videos`);
      videosUrl.searchParams.set("part", "snippet,statistics");
      videosUrl.searchParams.set("id", videoIds.slice(0, 50).join(","));
      videosUrl.searchParams.set("key", apiKey);

      const videosData = await fetchJson<YouTubeVideosResponse>(videosUrl, fetchImpl);
      for (const video of videosData.items ?? []) {
        if (!video.id) continue;
        const title = video.snippet?.title?.trim() || `Vídeo ${video.id}`;
        const views = toNonNegInt(video.statistics?.viewCount) ?? 0;
        const likes = toNonNegInt(video.statistics?.likeCount) ?? 0;
        const comments = toNonNegInt(video.statistics?.commentCount) ?? 0;
        const interactions = likes + comments;
        sumPostViews += views;
        sumPostLikes += likes;
        sumPostComments += comments;

        const publishedRaw = video.snippet?.publishedAt;
        const publishedAt = publishedRaw && !Number.isNaN(Date.parse(publishedRaw))
          ? new Date(publishedRaw).toISOString()
          : undefined;

        posts.push(
          AnalyticsPostSnapshot.parse({
            id: newId("snapshot"),
            businessId: params.business.id,
            contentId: matchContentId(title, params.contents),
            provider: "youtube",
            source: "public_api",
            externalId: video.id,
            title,
            url: `https://www.youtube.com/watch?v=${video.id}`,
            publishedAt,
            views,
            likes,
            comments,
            interactions,
            capturedAt,
          }),
        );
      }
    }
  }

  const daily = [
    AnalyticsDailySnapshot.parse({
      id: newId("snapshot"),
      businessId: params.business.id,
      provider: "youtube",
      source: "public_api",
      date: today,
      followers,
      views: totalViews ?? sumPostViews,
      likes: sumPostLikes,
      comments: sumPostComments,
      interactions: sumPostLikes + sumPostComments,
      capturedAt,
    }),
  ];

  return {
    daily,
    posts,
    accountId: channel.id,
    accountHandle,
    accountName,
    warnings: [
      "YouTube Data API v3 solo expone métricas públicas (suscriptores, vistas, me gusta y comentarios). Para retención o CTR importa el CSV de YouTube Studio.",
    ],
  };
}

export const youtubePublicProvider: AnalyticsProvider = {
  id: "youtube",
  label: "YouTube (estadísticas públicas)",
  mode: "public_api_key",
  configStatus: youtubeConfigStatus,
  sync: ({ env, business, integration, contents, fetchImpl, now }) =>
    syncYouTubePublic({
      env,
      business,
      channelRef: integration?.accountId ?? integration?.accountHandle,
      contents,
      fetchImpl,
      now,
    }),
};
