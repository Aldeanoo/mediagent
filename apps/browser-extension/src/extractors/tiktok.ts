import {
  addPost, addPrivatePage, at, firstCount, firstText, isoDate, postFromDom, postMetrics, profileFromDom,
  publicPostMetrics, readAccount, readLinks, recentPostPages, record, records, setProfile, visible,
} from "./reading.ts";
import type { PageContext } from "./types.ts";
import { isPrivatePage, normalizedHandle, parsedUrl, pathParts, postFromUrl } from "./urls.ts";

const tiktok = "https://www.tiktok.com";
const studio = `${tiktok}/tiktokstudio`;

function sameUser(context: PageContext, value: string): boolean {
  return Boolean(value) && normalizedHandle(value) === normalizedHandle(context.profile.handle);
}

function readStudio(context: PageContext): void {
  const { document, roots, item, page } = context;
  const nodes = [...records(roots)];
  const selected = document.querySelector('[data-e2e="studio-user-avatar"], [data-e2e="user-avatar"], [data-e2e="profile-icon"], header [aria-haspopup="menu"]');
  const accountLink = (selected?.closest("a[href]") ?? selected?.querySelector("a[href]")) as HTMLAnchorElement | null | undefined;
  const selectedUrl = parsedUrl(accountLink?.href ?? "");
  const handles = [
    ...roots.flatMap((root) => [root, at(root, "props", "pageProps")]).flatMap((data) => [
      at(data, "currentUser", "uniqueId"), at(data, "creatorInfo", "uniqueId"),
    ]),
    selectedUrl?.hostname === "www.tiktok.com" ? pathParts(selectedUrl)[0] : undefined,
    selected?.getAttribute("data-username"),
    selected?.getAttribute("aria-label")?.match(/@[\p{L}\p{N}_.-]+/u)?.[0],
    selected?.textContent?.trim().match(/^@[\p{L}\p{N}_.-]+$/u)?.[0],
  ].map((value) => firstText(value)).filter(Boolean);
  if (!handles.length || handles.some((handle) => !sameUser(context, handle))) return;
  const root = document.querySelector("main, [role='main']") ?? document;
  if (page.kind === "account") {
    const candidates = nodes.flatMap(({ accountAnalytics, creatorAnalytics, overview }) => [accountAnalytics, creatorAnalytics, overview].filter(Boolean));
    readAccount(context, candidates, root);
    const content = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].find((anchor) => /\/tiktokstudio\/(?:content|posts|analytics\/content)\/?$/.test(anchor.pathname));
    addPrivatePage(context, content?.href ?? `${studio}/content`, "content");
  }
  if (page.kind === "insight" && page.post) {
    const postData = nodes.find(({ itemId, videoId, id, analytics }) => String(itemId ?? videoId ?? id) === page.post?.externalId && analytics);
    const structured = postMetrics(postData?.analytics);
    addPost(item, { ...page.post, ...postFromDom(root), ...Object.fromEntries(Object.entries(structured).filter(([, value]) => value !== undefined)) });
    return;
  }
  readLinks(context, root, (post, anchor) => sameUser(context, pathParts(new URL(post.url))[0] ?? "") && Boolean(anchor.closest("tr, [role='row'], article")));
  for (const anchor of root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (!visible(anchor)) continue;
    const url = parsedUrl(anchor.href);
    if (!url) continue;
    const id = url.pathname.match(/\/(\d{5,24})\/?$/)?.[1] ?? url.searchParams.get("item_id");
    const row = anchor.closest("tr, [role='row'], article");
    if (!id || !row) continue;
    const publicLink = [...row.querySelectorAll<HTMLAnchorElement>("a[href]")].map((link) => postFromUrl("tiktok", link.href))
      .find((post) => post?.externalId === id && sameUser(context, pathParts(new URL(post.url))[0] ?? ""));
    if (!publicLink) continue;
    addPrivatePage(context, anchor.href, "insight", { post: publicLink });
    if (context.next.filter(({ kind }) => kind === "insight").length >= 5) break;
  }
}

export function readTikTok(context: PageContext): void {
  const { document, page, item, roots, profile } = context;
  if (isPrivatePage(page.kind)) return readStudio(context);
  const scopes = roots.map((root) => record(at(root, "__DEFAULT_SCOPE__")));
  const userDetails = scopes.map((scope) => record(scope["webapp.user-detail"]));
  const videoDetails = scopes.map((scope) => record(scope["webapp.video-detail"]));
  const userInfo = userDetails.map(({ userInfo }) => record(userInfo)).find(({ user }) => sameUser(context, firstText(at(user, "uniqueId"))));
  const { stats, statsV2 } = userInfo ?? {};
  const legacyUser = [...records(roots.map((root) => at(root, "UserModule", "users")))].find(({ uniqueId }) => sameUser(context, firstText(uniqueId)));
  const legacyStats = roots.map((root) => at(root, "UserModule", "stats", firstText(legacyUser?.uniqueId))).find(Boolean);
  const data = record(statsV2 ?? stats ?? legacyStats);
  setProfile(item, {
    followers: firstCount(data.followerCount, document.querySelector('[data-e2e="followers-count"]')?.textContent),
    following: firstCount(data.followingCount, document.querySelector('[data-e2e="following-count"]')?.textContent),
    totalLikes: firstCount(data.heartCount, data.heart, document.querySelector('[data-e2e="likes-count"]')?.textContent),
    posts: firstCount(data.videoCount),
  });
  const header = document.querySelector('[data-e2e="user-page"], header');
  if (header) setProfile(item, profileFromDom(header));
  const entries = [
    ...userDetails.flatMap((detail) => [at(detail, "userInfo", "itemList"), detail.itemList]),
    ...videoDetails.map(({ itemInfo }) => at(itemInfo, "itemStruct")),
    ...roots.map((root) => at(root, "ItemModule")),
  ];
  for (const entry of records(entries)) {
    const id = typeof entry.id === "number" && Number.isSafeInteger(entry.id) ? String(entry.id) : firstText(entry.id);
    const author = firstText(at(entry, "author", "uniqueId"), entry.author);
    if (!id || (!sameUser(context, author) && page.post?.externalId !== id)) continue;
    const post = postFromUrl("tiktok", `${tiktok}/@${normalizedHandle(profile.handle)}/${entry.imagePost ? "photo" : "video"}/${id}`);
    if (!post) continue;
    const metrics = postMetrics(entry.statsV2 ?? entry.stats);
    addPost(item, { ...post, ...publicPostMetrics(metrics), publishedAt: isoDate(entry.createTime) });
  }
  if (page.kind === "post" && page.post) {
    const dom = postFromDom(document.querySelector("main, [role='main']") ?? document);
    addPost(item, {
      ...page.post, ...publicPostMetrics(dom),
      views: firstCount(dom.views, document.querySelector('[data-e2e="video-views"]')?.textContent),
      likes: firstCount(dom.likes, document.querySelector('[data-e2e="like-count"]')?.textContent),
      comments: firstCount(dom.comments, document.querySelector('[data-e2e="comment-count"]')?.textContent),
      shares: firstCount(dom.shares, document.querySelector('[data-e2e="share-count"]')?.textContent),
    });
    return;
  }
  const publicRoot = document.querySelector('[data-e2e="user-post-item-list"], main, [role="main"]') ?? document;
  readLinks(context, publicRoot, (post) => sameUser(context, pathParts(new URL(post.url))[0] ?? ""));
  addPrivatePage(context, `${studio}/analytics`, "account");
  recentPostPages(context, (post) => post.likes === undefined || post.comments === undefined);
}
