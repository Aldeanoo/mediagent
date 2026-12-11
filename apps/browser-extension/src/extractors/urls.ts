import type { AnalyticsPlatform as Platform } from "@mos/schemas";
import type { PageKind, PageRequest, PostLocator } from "./types.ts";

const publicHosts: Record<Platform, string[]> = {
  youtube: ["www.youtube.com", "youtube.com"],
  tiktok: ["www.tiktok.com", "tiktok.com"],
  instagram: ["www.instagram.com", "instagram.com"],
  facebook: ["www.facebook.com", "facebook.com", "m.facebook.com"],
};

const canonicalHosts: Record<Platform, string> = {
  youtube: "www.youtube.com",
  tiktok: "www.tiktok.com",
  instagram: "www.instagram.com",
  facebook: "www.facebook.com",
};

export const channelIdPattern = /^UC[\w-]{22}$/;
const youtubeVideoId = /^[\w-]{11}$/;
const handlePattern = /^[\p{L}\p{N}_.-]+$/u;
const numericId = /^\d{5,24}$/;

export function parsedUrl(value: string, base?: string): URL | undefined {
  try {
    const url = new URL(value, base);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port) return url;
  } catch {
    return undefined;
  }
}

export function pathParts(url: URL): string[] {
  try {
    return url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return [];
  }
}

export function normalizedHandle(handle: string): string {
  return handle.trim().replace(/^@/, "").toLowerCase();
}

export function profileUrlFor(platform: Platform, value: string): string | undefined {
  const url = parsedUrl(value);
  if (!url || !publicHosts[platform].includes(url.hostname)) return;
  const [first = "", second = "", third = "", extra] = pathParts(url);
  if (extra) return;
  const origin = `https://${canonicalHosts[platform]}`;
  if (platform === "youtube") {
    if (second && !["home", "featured", "videos", "shorts", "streams", "about"].includes(second) && !["channel", "c", "user"].includes(first)) return;
    if (third && !["home", "featured", "videos", "shorts", "streams", "about"].includes(third)) return;
    if (first.startsWith("@") && handlePattern.test(first.slice(1)) && !third) return `${origin}/@${encodeURIComponent(first.slice(1))}`;
    if (first === "channel" && channelIdPattern.test(second)) return `${origin}/channel/${second}`;
    if (["c", "user"].includes(first) && handlePattern.test(second)) return `${origin}/${first}/${encodeURIComponent(second)}`;
    return;
  }
  if (platform === "tiktok" && first.startsWith("@") && handlePattern.test(first.slice(1)) && !second) {
    return `${origin}/@${encodeURIComponent(first.slice(1))}`;
  }
  if (platform === "instagram" && handlePattern.test(first) && (!second || second === "reels") && !third
    && !["accounts", "challenge", "explore", "reel", "reels", "p", "stories", "direct", "professional_dashboard", "insights"].includes(first.toLowerCase())) {
    return `${origin}/${first}/`;
  }
  if (platform === "facebook") {
    const id = url.searchParams.get("id") ?? "";
    if (first === "profile.php" && !second && numericId.test(id)) return `${origin}/profile.php?id=${id}`;
    if (first === "pages" && handlePattern.test(second) && numericId.test(third)) return `${origin}/pages/${second}/${third}`;
    if (handlePattern.test(first) && (!second || ["posts", "videos", "reels", "about"].includes(second)) && !third
      && !["login", "login.php", "checkpoint", "watch", "reel", "share", "story.php", "groups", "marketplace", "help", "settings"].includes(first.toLowerCase())) {
      return `${origin}/${first}`;
    }
  }
}

export function initialPage(platform: Platform, url: string): PageRequest {
  return { kind: "profile", url: platform === "youtube" ? `${url}/videos` : url };
}

export const postFromUrl: PostLocator = (platform, value) => {
  const url = parsedUrl(value, `https://${canonicalHosts[platform]}`);
  if (!url || !publicHosts[platform].includes(url.hostname)) return;
  const [first = "", second = "", third = "", extra] = pathParts(url);
  const origin = `https://${canonicalHosts[platform]}`;
  if (platform === "youtube") {
    const externalId = first === "watch" && !second ? url.searchParams.get("v") ?? "" : second;
    if (!third && youtubeVideoId.test(externalId) && ["watch", "shorts", "live"].includes(first)) {
      const type = first === "shorts" ? "short" : first === "live" ? "live" : "video";
      return { externalId, type, url: `${origin}/${first === "watch" ? `watch?v=${externalId}` : `${first}/${externalId}`}` };
    }
  }
  if (platform === "tiktok" && !extra && first.startsWith("@") && handlePattern.test(first.slice(1))
    && ["video", "photo"].includes(second) && numericId.test(third)) {
    return { externalId: third, type: second === "photo" ? "carousel" : "video", url: `${origin}/@${encodeURIComponent(first.slice(1))}/${second}/${third}` };
  }
  if (platform === "instagram" && !third && ["p", "reel", "tv"].includes(first) && /^[\w-]{3,30}$/.test(second)) {
    return { externalId: second, type: first === "reel" ? "reel" : first === "tv" ? "video" : "post", url: `${origin}/${first}/${second}/` };
  }
  if (platform === "facebook" && !extra) {
    const id = url.searchParams.get("v") ?? "";
    if (first === "watch" && !second && numericId.test(id)) return { externalId: id, type: "video", url: `${origin}/watch/?v=${id}` };
    if (first === "reel" && !third && numericId.test(second)) return { externalId: second, type: "reel", url: `${origin}/reel/${second}/` };
    if (handlePattern.test(first) && second === "videos" && numericId.test(third)) return { externalId: third, type: "video", url: `${origin}/${first}/videos/${third}` };
    if (handlePattern.test(first) && second === "posts" && (numericId.test(third) || /^pfbid[\w]{5,100}$/.test(third))) {
      return { externalId: third, type: "post", url: `${origin}/${first}/posts/${third}` };
    }
    const story = url.searchParams.get("story_fbid") ?? "";
    const owner = url.searchParams.get("id") ?? "";
    if (["story.php", "permalink.php"].includes(first) && !second && numericId.test(story) && numericId.test(owner)) {
      return { externalId: story, type: "post", url: `${origin}/${first}?story_fbid=${story}&id=${owner}` };
    }
  }
};

export const isPrivatePage = (kind: PageKind): boolean => ["account", "content", "insight"].includes(kind);

export function privatePageUrl(platform: Platform, value: string, kind: PageKind): string | undefined {
  const url = parsedUrl(value);
  if (!url) return;
  const path = url.pathname;
  if (platform === "youtube" && url.hostname === "studio.youtube.com") {
    if (kind === "account" && /^\/channel\/UC[\w-]{22}\/analytics(?:\/tab-[\w-]+(?:\/period-[\w-]+)?)?\/?$/.test(path)) return url.origin + path;
    if (kind === "content" && /^\/channel\/UC[\w-]{22}\/videos(?:\/(?:upload|short|live))?\/?$/.test(path)) return url.origin + path;
    if (kind === "insight" && /^\/video\/[\w-]{11}\/analytics(?:\/tab-[\w-]+(?:\/period-[\w-]+)?)?\/?$/.test(path)) return url.origin + path;
  }
  if (platform === "tiktok" && publicHosts.tiktok.includes(url.hostname)) {
    if (kind === "account" && /^\/tiktokstudio\/analytics(?:\/overview)?\/?$/.test(path)) return url.origin + path;
    if (kind === "content" && /^\/tiktokstudio\/(?:content|posts|analytics\/content)\/?$/.test(path)) return url.origin + path;
    if (kind === "insight" && /^\/tiktokstudio\/(?:analytics\/(?:post|video)|content)\/\d{5,24}\/?$/.test(path)) return url.origin + path;
    const id = url.searchParams.get("item_id") ?? "";
    if (kind === "insight" && path === "/tiktokstudio/analytics" && numericId.test(id)) return `${url.origin}${path}?item_id=${id}`;
  }
  if (platform === "instagram" && publicHosts.instagram.includes(url.hostname)) {
    if (kind === "account" && /^\/professional_dashboard(?:\/insights)?\/?$/.test(path)) return url.origin + path;
    if (kind === "content" && /^\/professional_dashboard\/insights\/content\/?$/.test(path)) return url.origin + path;
    if (kind === "insight" && /^\/(?:insights\/media\/\d{5,24}|reel\/[\w-]{3,30}\/insights)\/?$/.test(path)) return url.origin + path;
  }
  if (platform === "facebook" && url.hostname === "business.facebook.com" && kind !== "insight") {
    const asset = url.searchParams.get("asset_id") ?? "";
    if (!numericId.test(asset)) return;
    if (kind === "account" && /^\/latest\/insights(?:\/(?:overview|results))?\/?$/.test(path)
      || kind === "content" && /^\/latest\/(?:insights\/content|posts|content_calendar)\/?$/.test(path)) {
      return `${url.origin}${path}?asset_id=${asset}`;
    }
  }
}

export function redirectStatus(platform: Platform, value: string): "captcha" | "login_wall" | undefined {
  const url = parsedUrl(value);
  if (!url) return;
  const socialHost = url.hostname.endsWith(`.${canonicalHosts[platform].slice(4)}`) || publicHosts[platform].includes(url.hostname);
  if (platform === "youtube" && ["accounts.google.com", "consent.youtube.com", "consent.google.com"].includes(url.hostname)) return "login_wall";
  if (socialHost && /(?:^|\/)(?:captcha|challenge|checkpoint|verify|verification|two_factor|two-step-verification)(?:\/|\.|$)/i.test(url.pathname)) return "captcha";
  if (socialHost && /(?:^|\/)(?:login|signin|sign-in|session-expired)(?:\/|\.|$)/i.test(url.pathname)) return "login_wall";
}

export function isExpectedPage(platform: Platform, page: PageRequest, actual: string): boolean {
  if (isPrivatePage(page.kind)) {
    const planned = privatePageUrl(platform, page.url, page.kind);
    const loaded = privatePageUrl(platform, actual, page.kind);
    if (!planned || !loaded) return false;
    const expectedUrl = new URL(planned);
    const actualUrl = new URL(loaded);
    if (platform === "facebook") return expectedUrl.searchParams.get("asset_id") === actualUrl.searchParams.get("asset_id");
    if (platform === "youtube") return pathParts(expectedUrl)[1] === pathParts(actualUrl)[1];
    if (page.kind !== "insight") return true;
    return expectedUrl.pathname.replace(/\/$/, "") === actualUrl.pathname.replace(/\/$/, "")
      && expectedUrl.search === actualUrl.search;
  }
  if (page.kind === "post") return postFromUrl(platform, actual)?.externalId === page.post?.externalId;
  const expected = profileUrlFor(platform, page.url);
  if (!expected || expected.toLowerCase() !== profileUrlFor(platform, actual)?.toLowerCase()) return false;
  if (platform === "youtube" && page.kind === "listing") {
    const actualUrl = new URL(actual);
    return actualUrl.pathname.replace(/\/$/, "").endsWith("/shorts");
  }
  return true;
}
