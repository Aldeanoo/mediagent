import type { AnalyticsIngestPost as Post } from "@mos/schemas";
import {
  addPost, addPrivatePage, at, firstCount, firstText, isoDate, label, meta, postFromDom, postMetrics,
  profileFromDom, publicPostMetrics, readAccount, readLinks, recentPostPages, record, records, setProfile, visible,
} from "./reading.ts";
import type { PageContext } from "./types.ts";
import { isPrivatePage, normalizedHandle, pathParts, postFromUrl, profileUrlFor } from "./urls.ts";

const facebook = "https://www.facebook.com";
const business = "https://business.facebook.com";

function belongsToPage(context: PageContext, value: unknown): boolean {
  const source = firstText(value);
  const target = profileUrlFor("facebook", context.profile.profileUrl);
  const profile = source && profileUrlFor("facebook", source);
  return Boolean(profile && target && profile.toLowerCase() === target.toLowerCase());
}

function identifier(value: unknown): string {
  return typeof value === "number" && Number.isSafeInteger(value) ? String(value) : firstText(value);
}

function readBusinessSuite(context: PageContext): void {
  const { document, roots, page } = context;
  const asset = page.accountId ?? "";
  const root = document.querySelector("main, [role='main']") ?? document;
  if (!/^\d{5,24}$/.test(asset) || new URL(document.URL).searchParams.get("asset_id") !== asset) return;
  const nodes = [...records(roots)];
  const assets = nodes.flatMap(({ selected_asset, selected_page, currentAsset }) => [selected_asset, selected_page, currentAsset].filter(Boolean));
  const selected = document.querySelector("[data-selected-asset-id], [aria-selected='true'][data-asset-id], header [aria-label*='Facebook Page']");
  const selectedAsset = selected?.getAttribute("data-selected-asset-id") ?? selected?.getAttribute("data-asset-id");
  const verified = assets.some((value) => identifier(at(value, "id") ?? at(value, "asset_id")) === asset && /facebook|page/i.test(firstText(at(value, "platform"), at(value, "__typename"), "Page")))
    || selectedAsset === asset && (!selected?.getAttribute("data-platform") || selected.getAttribute("data-platform") === "facebook");
  const selectedName = selected?.querySelector<HTMLAnchorElement>("a[href]")?.href;
  if (!verified && !belongsToPage(context, selectedName)) return;
  if (page.kind === "account") {
    readAccount(context, nodes.flatMap(({ page_insights, pageInsights, results }) => [page_insights, pageInsights, at(results, "page_insights")].filter(Boolean)), root);
    addPrivatePage(context, `${business}/latest/insights/content?asset_id=${asset}`, "content", { accountId: asset });
  }
  if (page.kind !== "content") return;
  for (const row of root.querySelectorAll("tr, [role='row'], article")) {
    if (!visible(row) || /instagram/i.test(row.getAttribute("data-platform") ?? "")) continue;
    const post = [...row.querySelectorAll<HTMLAnchorElement>("a[href]")].map((anchor) => postFromUrl("facebook", anchor.href)).find(Boolean);
    if (post) addPost(context.item, { ...post, ...postFromDom(row) });
  }
  for (const node of nodes) {
    const post = postFromUrl("facebook", firstText(node.permalink_url));
    if (post && identifier(at(node.owner, "id") ?? node.page_id) === asset && node.insights) {
      addPost(context.item, { ...post, ...postMetrics(node.insights), publishedAt: isoDate(node.creation_time) });
    }
  }
}

export function readFacebook(context: PageContext): void {
  const { document, item, roots, page, profile } = context;
  if (isPrivatePage(page.kind)) return readBusinessSuite(context);
  let pageId = new URL(profile.profileUrl).searchParams.get("id") ?? meta(document, "al:android:url").match(/^fb:\/\/page\/(\d{5,24})/)?.[1] ?? "";
  const nodes = [...records(roots)];
  const pageEntries = nodes.filter((entry) => {
    if (entry.__typename !== "Page" && entry.__typename !== "Profile") return false;
    return belongsToPage(context, entry.url ?? entry.profile_url) || Boolean(entry.username && normalizedHandle(firstText(entry.username)) === normalizedHandle(profile.handle));
  });
  if (page.kind === "profile") {
    for (const entry of pageEntries) {
      pageId ||= identifier(entry.id);
      setProfile(item, {
        followers: firstCount(entry.followers_count, entry.follower_count, at(entry, "followers", "count"), at(entry, "profile_social_context", "follower_count")),
        following: firstCount(entry.following_count, at(entry, "following", "count")),
        posts: firstCount(entry.posts_count),
        totalLikes: firstCount(entry.fan_count, entry.page_likers_count),
      });
    }
    const accountRoot = document.querySelector("main header, [role='main'] header, main, [role='main']");
    if (accountRoot) setProfile(item, profileFromDom(accountRoot));
    const description = meta(document, "og:description");
    setProfile(item, {
      followers: firstCount(description.match(/(?:^|[.·,]\s*)([\d.,]+\s*(?:mil|[kmb])?)\s+(?:followers|seguidores|follower)\b/i)?.[1]),
      totalLikes: firstCount(description.match(/(?:^|[.·,]\s*)([\d.,]+\s*(?:mil|[kmb])?)\s+(?:likes|me gusta|mi piace)\b/i)?.[1]),
    });
  }

  const nested = new Set(pageEntries.flatMap((entry) => [...records([entry.timeline, entry.posts, entry.videos, entry.reels])]));
  for (const entry of nodes) {
    const actors = Array.isArray(entry.actors) ? entry.actors : [];
    const owner = record(entry.owner ?? actors[0]);
    const url = firstText(entry.permalink_url, entry.permalink, entry.url);
    const explicit = postFromUrl("facebook", url);
    const videoId = identifier(entry.video_id ?? entry.id);
    const post = explicit ?? (entry.__typename === "Video" && videoId ? postFromUrl("facebook", `${facebook}/watch/?v=${videoId}`) : undefined);
    if (!post) continue;
    const owned = belongsToPage(context, owner.url) || (pageId && identifier(owner.id) === pageId)
      || (post.url.includes("/posts/") && belongsToPage(context, post.url.replace(/\/posts\/[^/]+$/, "")))
      || nested.has(entry);
    if (!owned && page.post?.externalId !== post.externalId) continue;
    const feedback = record(entry.feedback);
    addPost(item, {
      ...post,
      ...publicPostMetrics(postMetrics(entry)),
      views: firstCount(entry.play_count, entry.video_view_count, entry.view_count),
      likes: firstCount(entry.like_count, at(feedback, "reaction_count", "count"), feedback.reaction_count, at(feedback, "likers", "count")),
      comments: firstCount(entry.comment_count, at(feedback, "comments", "count"), at(feedback, "comment_rendering_instance", "comments", "total_count")),
      shares: firstCount(entry.share_count, at(feedback, "share_count", "count"), feedback.share_count),
      publishedAt: isoDate(entry.creation_time ?? entry.publish_time),
    });
  }

  const root = document.querySelector("main, [role='main']") ?? document;
  if (page.kind === "post" && page.post) {
    const article = root.querySelector("article, [role='article']") ?? root;
    addPost(item, { ...page.post, ...publicPostMetrics(postFromDom(article)), publishedAt: isoDate(article.querySelector("time[datetime]")?.getAttribute("datetime")) });
    return;
  }
  readLinks(context, root, (post: Post, anchor) => {
    const article = anchor.closest("article, [role='article']");
    if (!article || /suggested|sugerido|consigliato/.test(label(article.getAttribute("aria-label") ?? ""))) return false;
    return belongsToPage(context, post.url.replace(/\/(?:videos|posts)\/[^/]+$/, ""))
      || [...article.querySelectorAll<HTMLAnchorElement>("header a[href], h2 a[href], h3 a[href], strong a[href]")].some((link) => belongsToPage(context, link.href));
  });
  if (pageId) addPrivatePage(context, `${business}/latest/insights/overview?asset_id=${pageId}`, "account", { accountId: pageId });
  recentPostPages(context, (post) => post.likes === undefined || post.comments === undefined);
}
