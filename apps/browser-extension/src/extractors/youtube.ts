import type { AnalyticsIngestPost as Post } from "@mos/schemas";
import {
  addPost, addPrivatePage, at, firstCount, firstText, isoDate, meta, postFromDom,
  postMetrics, profileFromDom, publicPostMetrics, readAccount, readLinks, recentPostPages,
  record, records, setProfile, text,
} from "./reading.ts";
import type { PageContext } from "./types.ts";
import { channelIdPattern, isPrivatePage, parsedUrl, pathParts, postFromUrl, privatePageUrl, profileUrlFor } from "./urls.ts";

const studio = "https://studio.youtube.com";
const youtube = "https://www.youtube.com";

function readStudio(context: PageContext): void {
  const { document, page, item, roots } = context;
  const root = document.querySelector("ytcp-app, main, [role='main']") ?? document;
  const accountId = page.accountId ?? "";
  const path = pathParts(new URL(document.URL));
  if (!channelIdPattern.test(accountId)) return;
  if (page.kind !== "insight" && path[1] !== accountId) return;
  const selected = at(roots[0], "channelId");
  if (typeof selected === "string" && channelIdPattern.test(selected) && selected !== accountId) return;
  if (page.kind === "account") {
    const candidates = Array.from(records(roots)).flatMap((node) => [node.channelAnalytics, node.analyticsOverview].filter(Boolean));
    readAccount(context, candidates, root);
    addPrivatePage(context, `${studio}/channel/${accountId}/videos/upload`, "content", { accountId });
  }
  if (page.kind === "insight" && page.post) {
    const matching = Array.from(records(roots)).find((node) => node.videoId === page.post?.externalId && (node.analytics || node.engagement));
    const structured = postMetrics(matching?.analytics ?? matching?.engagement);
    const dom = postFromDom(root);
    addPost(item, { ...page.post, ...dom, ...Object.fromEntries(Object.entries(structured).filter(([, value]) => value !== undefined)) });
    return;
  }
  for (const anchor of root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const url = parsedUrl(anchor.href);
    if (url && page.kind === "content" && page.url !== privatePageUrl("youtube", url.href, "content")
      && new RegExp(`^/channel/${accountId}/videos/(?:short|live)/?$`).test(url.pathname)) {
      addPrivatePage(context, url.href, "content", { accountId });
    }
    const match = url?.pathname.match(/^\/video\/([\w-]{11})\/(?:edit|analytics)(?:\/|$)/);
    if (url?.origin !== studio || !match?.[1]) continue;
    const route = path[3] === "short" ? "shorts/" : path[3] === "live" ? "live/" : "watch?v=";
    const post = postFromUrl("youtube", `${youtube}/${route}${match[1]}`);
    if (!post) continue;
    const row = anchor.closest("ytcp-video-row, tr, [role='row']");
    if (!row) continue;
    addPost(item, { ...post, ...postFromDom(row) });
    addPrivatePage(context, `${studio}/video/${post.externalId}/analytics/tab-engagement/period-default`, "insight", { accountId, post });
    if (context.next.filter(({ kind }) => kind === "insight").length >= 5) break;
  }
}

export function readYouTube(context: PageContext): void {
  const { document, page, item, roots } = context;
  if (isPrivatePage(page.kind)) return readStudio(context);
  const nodes = [...records(roots)];
  if (page.kind === "post" && page.post) {
    const player = nodes.map(({ videoDetails }) => record(videoDetails)).find(({ videoId }) => videoId === page.post?.externalId);
    const microformat = nodes.map(({ playerMicroformatRenderer }) => record(playerMicroformatRenderer)).find(({ publishDate }) => publishDate);
    const details = nodes.find(({ videoPrimaryInfoRenderer }) => videoPrimaryInfoRenderer);
    const actions = document.querySelector("ytd-watch-metadata, #above-the-fold, main") ?? document;
    const dom = postFromDom(actions);
    addPost(item, {
      ...page.post,
      ...publicPostMetrics(dom),
      publishedAt: isoDate(microformat?.publishDate ?? meta(document, "uploadDate")),
      views: firstCount(player?.viewCount, at(details, "videoPrimaryInfoRenderer", "viewCount", "videoViewCountRenderer", "viewCount"), dom.views),
      likes: firstCount(player?.likeCount, dom.likes),
      comments: firstCount(player?.commentCount, dom.comments),
    });
    return;
  }

  const metadata = record(nodes.find(({ channelMetadataRenderer }) => channelMetadataRenderer)?.channelMetadataRenderer);
  const legacy = record(nodes.find(({ c4TabbedHeaderRenderer }) => c4TabbedHeaderRenderer)?.c4TabbedHeaderRenderer);
  const about = record(nodes.find(({ aboutChannelViewModel }) => aboutChannelViewModel)?.aboutChannelViewModel);
  const header = record(nodes.find(({ pageHeaderRenderer }) => pageHeaderRenderer)?.pageHeaderRenderer);
  const headerParts = [...records([header.content])].map(({ content }) => text(content));
  const subscriber = headerParts.find((value) => /subs?crib|suscriptor|iscritt|abonn|inscrit/i.test(value));
  const videos = headerParts.find((value) => /(?:videos|vídeos|video)\b/i.test(value));
  setProfile(item, {
    followers: firstCount(legacy.subscriberCountText, about.subscriberCountText, subscriber),
    posts: firstCount(legacy.videosCountText, about.videoCountText, videos),
    totalViews: firstCount(about.viewCountText),
  });
  const profileHeader = document.querySelector("ytd-page-header-renderer, ytd-c4-tabbed-header-renderer, header");
  if (profileHeader) {
    setProfile(item, { followers: firstCount(profileHeader.querySelector("#subscriber-count")?.textContent) });
    setProfile(item, profileFromDom(profileHeader));
  }
  for (const node of nodes) {
    const entry = record(node.videoRenderer ?? node.gridVideoRenderer ?? node.reelItemRenderer ?? node.shortsLockupViewModel);
    const id = firstText(entry.videoId, at(entry, "navigationEndpoint", "reelWatchEndpoint", "videoId"),
      at(entry, "onTap", "innertubeCommand", "reelWatchEndpoint", "videoId"));
    if (!id) continue;
    const route = node.reelItemRenderer || node.shortsLockupViewModel || page.kind === "listing" ? "shorts/" : "watch?v=";
    const post = postFromUrl("youtube", `${youtube}/${route}${id}`);
    if (post) addPost(item, {
      ...post,
      ...publicPostMetrics(postMetrics(entry)),
      views: firstCount(entry.viewCountText, entry.shortViewCountText, at(entry, "overlayMetadata", "secondaryText"), entry.viewCount),
      publishedAt: isoDate(entry.publishDate),
    });
  }
  const publicRoot = document.querySelector("ytd-browse, main, [role='main']");
  if (publicRoot) readLinks(context, publicRoot, (_post, anchor) => Boolean(anchor.closest(
    "ytd-grid-video-renderer, ytd-rich-item-renderer, ytd-reel-item-renderer, yt-lockup-view-model, article",
  )));
  if (page.kind === "profile") {
    const canonical = profileUrlFor("youtube", page.url);
    const shorts = document.querySelector<HTMLAnchorElement>('a[href$="/shorts"], a[href$="/shorts/"]');
    if (canonical && shorts && profileUrlFor("youtube", shorts.href) === canonical) context.next.push({ kind: "listing", url: `${canonical}/shorts` });
    const channelId = firstText(metadata.externalId, legacy.channelId, meta(document, "channelId"), document.querySelector('meta[itemprop="channelId"]')?.getAttribute("content"), page.url.match(/\/channel\/(UC[\w-]{22})/)?.[1]);
    if (channelIdPattern.test(channelId)) {
      addPrivatePage(context, `${studio}/channel/${channelId}/analytics/tab-overview/period-default`, "account", { accountId: channelId });
    }
  }
  recentPostPages(context, (post) => post.likes === undefined || post.comments === undefined);
}
