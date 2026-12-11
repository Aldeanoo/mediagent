import type { AnalyticsIngestPost as Post } from "@mos/schemas";
import {
  addPost, addPrivatePage, at, firstCount, firstText, isoDate, meta, postFromDom, postMetrics, profileFromDom,
  publicPostMetrics, readAccount, readLinks, recentPostPages, record, records, setProfile, visible,
} from "./reading.ts";
import type { PageContext } from "./types.ts";
import { isPrivatePage, normalizedHandle, pathParts, postFromUrl, privatePageUrl, profileUrlFor } from "./urls.ts";

const instagram = "https://www.instagram.com";

function matchesHandle(context: PageContext, value: unknown): boolean {
  return Boolean(firstText(value)) && normalizedHandle(firstText(value)) === normalizedHandle(context.profile.handle);
}

function mediaPost(media: Record<string, unknown>, context: PageContext): Post | undefined {
  const code = firstText(media.shortcode, media.code);
  if (!code) return;
  const type = media.product_type === "clips" || context.page.post?.type === "reel" ? "reel"
    : media.__typename === "GraphSidecar" || media.media_type === 8 ? "carousel"
    : media.__typename === "GraphVideo" || media.media_type === 2 ? "video" : "post";
  const post = postFromUrl("instagram", `${instagram}/${type === "reel" ? "reel" : "p"}/${code}/`);
  if (post) return {
    ...post, type, ...publicPostMetrics(postMetrics(media)),
    publishedAt: isoDate(media.taken_at ?? media.taken_at_timestamp ?? media.timestamp),
  };
}

function addReelInsight(context: PageContext, post: Post, links: Iterable<HTMLAnchorElement>, mediaId = ""): void {
  if (post.type !== "reel") return;
  for (const link of links) {
    const url = privatePageUrl("instagram", link.href, "insight");
    if (!url || !visible(link)) continue;
    const [section, reelCode, id] = pathParts(new URL(url));
    if (section === "reel" && reelCode !== post.externalId) continue;
    if (section === "insights" && mediaId && mediaId !== id) continue;
    addPrivatePage(context, url, "insight", { post });
  }
}

function readProfessional(context: PageContext): void {
  const { document, page, item, roots } = context;
  const root = document.querySelector("main, [role='main']") ?? document;
  const nodes = [...records(roots)];
  if (page.kind === "insight" && page.post) {
    // The link was discovered on the matching reel or in a verified account's content row.
    const insight = nodes.find(({ shortcode, code, insights }) => (shortcode ?? code) === page.post?.externalId && insights);
    addPost(item, {
      ...page.post, ...postFromDom(root),
      ...Object.fromEntries(Object.entries(postMetrics(insight?.insights)).filter(([, value]) => value !== undefined)),
    });
    return;
  }
  const structuredUser = roots.flatMap((data) => [at(data, "data", "viewer"), at(data, "viewer"), at(data, "data", "professional_dashboard", "account")]);
  const nameFromPage = [...document.querySelectorAll<HTMLAnchorElement>("header a[href], main h1 a[href], main [aria-current='page'] a[href], a[href][aria-label='Profile'], a[href][aria-label='Perfil']")]
    .filter((anchor) => visible(anchor) && profileUrlFor("instagram", anchor.href))
    .map((anchor) => pathParts(new URL(anchor.href))[0]);
  const named = [
    ...structuredUser.map((value) => at(value, "username")),
    ...nameFromPage,
    root.querySelector("h1")?.textContent?.trim().match(/^@[\w.]+$/)?.[0],
  ].filter(Boolean);
  if (!named.length || named.some((value) => !matchesHandle(context, value))) return;
  if (page.kind === "account") {
    const candidates = nodes.flatMap(({ account_insights, professional_dashboard, insights }) =>
      [account_insights, at(professional_dashboard, "account_insights"), at(insights, "account")].filter(Boolean));
    readAccount(context, candidates, root);
    const links = [...root.querySelectorAll<HTMLAnchorElement>("a[href]")];
    for (const link of links) {
      if (visible(link)) addPrivatePage(context, link.href, "content");
    }
  }
  for (const row of root.querySelectorAll("article, tr, [role='row']")) {
    const links = Array.from(row.querySelectorAll<HTMLAnchorElement>("a[href]"));
    const post = links.map((anchor) => postFromUrl("instagram", anchor.href)).find((candidate) => candidate?.type === "reel");
    if (!post) continue;
    addPost(item, { ...post, ...postFromDom(row) });
    addReelInsight(context, post, links);
  }
}

export function readInstagram(context: PageContext): void {
  const { document, item, roots, page, profile } = context;
  if (isPrivatePage(page.kind)) return readProfessional(context);
  const nodes = [...records(roots)];
  if (page.kind === "post" && page.post) {
    const detail = nodes.find((node) => (node.shortcode ?? node.code) === page.post?.externalId && (
      node.media_type || node.__typename || node.like_count !== undefined || node.edge_media_preview_like
    ));
    if (detail) {
      const post = mediaPost(detail, context);
      if (post) addPost(item, post);
    }
    const root = document.querySelector("main article, article, main, [role='main']") ?? document;
    addPost(item, {
      ...page.post, ...publicPostMetrics(postFromDom(root)),
      publishedAt: isoDate(root.querySelector("time[datetime]")?.getAttribute("datetime")),
    });
    const mediaId = firstText(detail?.pk, detail?.id).split("_")[0];
    if (profile.isOwn) addReelInsight(context, page.post, root.querySelectorAll<HTMLAnchorElement>("a[href]"), mediaId);
    return;
  }
  const matching = nodes.filter(({ username, edge_followed_by, follower_count, edge_owner_to_timeline_media, following_count }) =>
    matchesHandle(context, username) && (edge_followed_by || follower_count !== undefined || edge_owner_to_timeline_media || following_count !== undefined));
  for (const account of matching) {
    setProfile(item, {
      followers: firstCount(account.follower_count, at(account.edge_followed_by, "count")),
      following: firstCount(account.following_count, at(account.edge_follow, "count")),
      posts: firstCount(account.media_count, at(account.edge_owner_to_timeline_media, "count")),
    });
    for (const media of records([account.edge_owner_to_timeline_media, account.polaris_ordered_timeline_connection])) {
      const post = mediaPost(media, context);
      if (post) addPost(item, post);
    }
  }
  for (const media of nodes) {
    if (!matchesHandle(context, at(media.user, "username") ?? at(media.owner, "username"))) continue;
    const post = mediaPost(media, context);
    if (post) addPost(item, post);
  }
  const description = meta(document, "og:description");
  const descriptionCount = (labels: string) => firstCount(description.match(new RegExp(`(?:^|[,;]\\s*)([\\d.,\\s]+(?:[kmb]|mil|mila|millones)?)\\s+(?:${labels})\\b`, "i"))?.[1]);
  setProfile(item, {
    followers: descriptionCount("Followers|Seguidores|Follower"),
    following: descriptionCount("Following|Seguidos|Siguiendo|Seguiti"),
    posts: descriptionCount("Posts|Publicaciones|Post"),
  });
  const header = document.querySelector("main header, header");
  if (header) setProfile(item, profileFromDom(header));
  const root = document.querySelector("main, [role='main']");
  if (root) readLinks(context, root, (_post, anchor) => !anchor.closest("nav, aside, footer"));
  if (profile.isOwn) {
    const dashboard = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")]
      .find((anchor) => visible(anchor) && privatePageUrl("instagram", anchor.href, "account"));
    addPrivatePage(context, dashboard?.href ?? `${instagram}/professional_dashboard/`, "account");
  }
  recentPostPages(context, (post) => (profile.isOwn && post.type === "reel") || post.likes === undefined || post.comments === undefined);
}
