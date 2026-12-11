import type {
  AnalyticsAccountInsights as AccountInsights,
  AnalyticsIngestItem as AnalyticsItem,
  AnalyticsIngestPost as Post,
  AnalyticsPlatform as Platform,
  AnalyticsProfileMetrics as ProfileMetrics,
} from "@mos/schemas";
import type { InsightMetrics, PageContext, PageRequest, PostMetrics } from "./types.ts";
import { postFromUrl, privatePageUrl } from "./urls.ts";

type JsonRecord = Record<string, unknown>;

export function record(value: unknown): JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

export function at(value: unknown, ...path: string[]): unknown {
  return path.reduce<unknown>((current, key) => record(current)[key], value);
}

export function text(value: unknown): string {
  if (typeof value === "string") return value;
  const { simpleText, content, runs } = record(value);
  if (typeof simpleText === "string") return simpleText;
  if (typeof content === "string") return content;
  if (Array.isArray(runs)) return runs.map((run) => text(at(run, "text"))).join("");
  return "";
}

const magnitude = new Map([
  ["k", 1e3], ["mil", 1e3], ["mille", 1e3], ["mila", 1e3],
  ["m", 1e6], ["mln", 1e6], ["millón", 1e6], ["millones", 1e6], ["million", 1e6], ["millions", 1e6],
  ["b", 1e9], ["mld", 1e9], ["billion", 1e9], ["billions", 1e9], ["mil millones", 1e9],
]);

export function count(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  const input = text(value).trim().replace(/[\u00a0\u202f]/g, " ");
  const match = input.match(/^(\d(?:[\d.,'’ ]*\d)?)(?:\s*([\p{L}]+(?:\s+millones)?))?/iu);
  if (!match?.[1] || input.slice(match[0].length).trimStart().startsWith("%")) return;
  const suffix = match[2]?.toLowerCase() ?? "";
  const multiplier = magnitude.get(suffix) ?? 1;
  let number = match[1].replace(/[ '’]/g, "");
  if (multiplier !== 1) {
    const decimal = Math.max(number.lastIndexOf("."), number.lastIndexOf(","));
    if (decimal !== -1) number = number.slice(0, decimal).replace(/[.,]/g, "") + "." + number.slice(decimal + 1);
  } else {
    if (!/^\d+([.,]\d{3})*$/.test(number)) return;
    number = number.replace(/[.,]/g, "");
  }
  const result = Math.round(Number(number) * multiplier);
  return Number.isSafeInteger(result) ? result : undefined;
}

function decimal(value: string): number | undefined {
  const input = value.trim().replace(",", ".");
  return /^\d+(?:\.\d+)?$/.test(input) ? Number(input) : undefined;
}

export function duration(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : undefined;
  const input = text(value).trim();
  if (/^\d+(?::[0-5]\d){1,2}$/.test(input)) {
    return input.split(":").reduce((seconds, field) => seconds * 60 + Number(field), 0);
  }
  const units = input.match(/^(?:(\d+)\s*h\s*)?(?:(\d+)\s*(?:min|m)\s*)?(?:(\d+(?:[.,]\d+)?)\s*(?:sec|s)\s*)?$/i);
  if (units?.slice(1).some(Boolean)) return Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + (decimal(units[3] ?? "0") ?? 0);
  return decimal(input);
}

export function percent(value: unknown): number | undefined {
  const result = typeof value === "number" ? value : decimal(text(value).replace(/%\s*$/, ""));
  return result !== undefined && result >= 0 && result <= 100 ? result : undefined;
}

export function isoDate(value: unknown): string | undefined {
  let ms: number;
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    ms = value < 100_000_000_000 ? value * 1000 : value;
  } else if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) {
    ms = Date.parse(value);
    if (Number.isFinite(ms) && new Date(Date.parse(value.slice(0, 10))).toISOString().slice(0, 10) !== value.slice(0, 10)) return;
  } else if (typeof value === "string" && /^\d{10}(?:\d{3})?$/.test(value)) {
    return isoDate(Number(value));
  } else {
    return;
  }
  const date = new Date(ms);
  if (Number.isFinite(date.getTime()) && date.getUTCFullYear() >= 2000 && date.getUTCFullYear() <= 2100) return date.toISOString();
}

export function visible(element: Element): boolean {
  if (element.closest('[hidden], [aria-hidden="true"], template')) return false;
  const view = element.ownerDocument.defaultView;
  for (let cursor: Element | null = element; cursor && view; cursor = cursor.parentElement) {
    const style = view.getComputedStyle(cursor);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

export function label(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function meta(document: Document, name: string): string {
  return document.querySelector<HTMLMetaElement>(`meta[property="${name}"], meta[name="${name}"]`)?.content ?? "";
}

function assignedJson(input: string, start: number): unknown {
  const stack: string[] = [];
  let quoted = false;
  let escaped = false;
  for (let index = start; index < input.length; index += 1) {
    const character = input[index] ?? "";
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') quoted = false;
    } else if (character === '"') quoted = true;
    else if (character === "{" || character === "[") stack.push(character);
    else if (character === "}" || character === "]") {
      if (stack.pop() !== (character === "}" ? "{" : "[")) return;
      if (!stack.length) return JSON.parse(input.slice(start, index + 1));
    }
  }
}

export function embeddedJson(document: Document, platform: Platform): unknown[] {
  const inputSelectors = [
    'script[type="application/ld+json"]', 'script[type="application/json"]',
    "script#__UNIVERSAL_DATA_FOR_REHYDRATION__", "script#SIGI_STATE", "script#__NEXT_DATA__",
  ].join(", ");
  const roots: unknown[] = [];
  for (const script of document.querySelectorAll("script:not([src])")) {
    const input = script.textContent ?? "";
    if (!input || input.length > 8_000_000) continue;
    try {
      if (script.matches(inputSelectors)) roots.push(JSON.parse(input));
      else if (platform === "youtube" || platform === "instagram") {
        const keys = platform === "youtube" ? "ytInitialData|ytInitialPlayerResponse" : "_sharedData";
        const assignment = new RegExp(`(?:^|[;\\s.\\["'])(?:${keys})(?:["']\\])?\\s*=\\s*(?=[{\\[])`, "g");
        for (const match of input.matchAll(assignment)) {
          const value = assignedJson(input, (match.index ?? 0) + match[0].length);
          if (value) roots.push(value);
        }
      }
    } catch {
      // Some scripts contain JavaScript or partial data. Only strict JSON is read.
    }
  }
  return roots;
}

const privateKey = /token|cookie|secret|password|credential|csrf|authorization|^auth|^session|^tracking|^logging|^config|^streamingData|^video_versions|url_list/i;

export function* records(roots: unknown[]): Generator<JsonRecord> {
  const stack = [...roots].reverse();
  let inspected = 0;
  while (stack.length && inspected < 65_000) {
    const entry = stack.pop();
    inspected += 1;
    if (Array.isArray(entry)) {
      for (let index = entry.length - 1; index >= 0; index -= 1) {
        if (typeof entry[index] === "object" && entry[index] !== null) stack.push(entry[index]);
      }
    } else if (entry && typeof entry === "object") {
      const object = record(entry);
      yield object;
      for (const key of Object.keys(object).reverse()) {
        if (privateKey.test(key)) continue;
        const value = object[key];
        if (value && typeof value === "object") stack.push(value);
      }
    }
  }
}

export function firstText(...values: unknown[]): string {
  return values.map(text).find(Boolean) ?? "";
}

export function firstCount(...values: unknown[]): number | undefined {
  for (const value of values) {
    const result = count(value);
    if (result !== undefined) return result;
  }
}

export function hasMetrics(value: object): boolean {
  return Object.values(value).some((entry) => typeof entry === "number");
}

function defined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>;
}

export function setProfile(item: AnalyticsItem, metrics: ProfileMetrics): void {
  if (hasMetrics(metrics)) item.profile = { ...defined(metrics), ...item.profile };
}

export function addPost(item: AnalyticsItem, post: Post, overwrite = false): void {
  const index = item.posts.findIndex(({ externalId }) => externalId === post.externalId);
  const current = item.posts[index];
  if (current) {
    const type = overwrite || current.type === "post" ? post.type : current.type;
    item.posts[index] = overwrite ? { ...current, ...defined(post), type } : { ...post, ...defined(current), type };
  } else if (item.posts.length < 100) {
    item.posts.push(defined(post) as Post);
  }
}

function metricPairs(root: ParentNode): Map<string, string> {
  const pairs = new Map<string, string>();
  const put = (key: string, value: string) => {
    const normalized = label(key).replace(/:$/, "");
    if (normalized && value.trim() && !pairs.has(normalized)) pairs.set(normalized, value.trim());
  };
  const candidates = root.querySelectorAll([
    "[aria-label]", "dt", "th", "tr", '[role="row"]', "ytcp-analytics-card", "ytcr-key-metrics-card",
    "[data-e2e]", "[data-metric]", '[role="status"]', "span", "div", "p", "h2", "h3",
  ].join(", "));
  for (const node of Array.from(candidates).slice(0, 1800)) {
    const aria = node.getAttribute("aria-label") ?? "";
    const ariaPair = aria.match(/^([^:]{2,60}):\s*(.+)$/);
    if (ariaPair?.[1] && ariaPair[2] && visible(node)) put(ariaPair[1], ariaPair[2]);
    const name = node.getAttribute("data-metric");
    if (name && visible(node)) put(name, node.textContent ?? "");
    const children = [...node.children];
    if (children.length === 2) {
      const [left, right] = children;
      const key = left?.textContent?.trim() ?? "";
      const value = right?.textContent?.trim() ?? "";
      if (/^[\p{L}][\p{L}\s'’().%/-]{1,60}$/u.test(key) && /^[\d+]/.test(value)
        && value.length < 40 && left && right && visible(left) && visible(right)) put(key, value);
    }
    if (children.length || !node.nextElementSibling) continue;
    const key = (node.textContent ?? "").trim();
    const sibling = node.nextElementSibling;
    const value = (sibling.textContent ?? "").trim();
    if (/^[\p{L}][\p{L}\s'’().%/-]{1,60}$/u.test(key) && /^\+?\d/.test(value)
      && value.length < 40 && visible(node) && visible(sibling)) put(key, value);
  }
  const rows = [...root.querySelectorAll("tr, [role='row']")];
  if ("matches" in root && (root as Element).matches("tr, [role='row']")) rows.unshift(root as Element);
  for (const row of rows) {
    if (!visible(row)) continue;
    const table = row.closest("table, [role='table'], [role='grid']");
    if (!table) continue;
    const headings = [...table.querySelectorAll("thead th, [role='columnheader']")];
    const cells = [...row.querySelectorAll("td, [role='cell'], [role='gridcell']")];
    for (const [index, cell] of cells.entries()) {
      if (visible(cell)) put(headings[index]?.textContent ?? "", cell.textContent ?? "");
    }
  }
  return pairs;
}

const names = {
  followers: ["Followers", "Seguidores", "Follower", "Subscribers", "Suscriptores", "Iscritti"],
  following: ["Following", "Seguidos", "Siguiendo", "Seguiti"],
  posts: ["Posts", "Publicaciones", "Post", "Videos", "Vídeos"],
  totalLikes: ["Likes", "Me gusta", "Mi piace"],
  totalViews: ["Total views", "Visualizaciones totales", "Visualizzazioni totali"],
  reach: ["Reach", "Accounts reached", "Viewers", "Unique viewers", "Alcance", "Cuentas alcanzadas", "Espectadores únicos", "Copertura", "Account raggiunti", "Spettatori unici"],
  impressions: ["Impressions", "Impresiones", "Impression", "Impressioni"],
  views: ["Views", "Post views", "Video views", "Reproducciones", "Visualizaciones", "Vistas", "Visualizzazioni"],
  profileVisits: ["Profile views", "Profile visits", "Page visits", "Visitas al perfil", "Visitas al perfil o a la página", "Visite al profilo", "Visite"],
  newFollowers: ["New followers", "Net followers", "Subscribers", "Nuevos seguidores", "Seguidores netos", "Suscriptores", "Nuovi follower", "Iscritti"],
  interactions: ["Interactions", "Content interactions", "Interacciones", "Interacciones con el contenido", "Interazioni", "Interazioni con i contenuti"],
  likes: ["Likes", "Me gusta", "Mi piace", "Reactions", "Reacciones", "Reazioni"],
  comments: ["Comments", "Comentarios", "Commenti"],
  shares: ["Shares", "Compartidos", "Veces compartido", "Condivisioni"],
  saves: ["Saves", "Saved", "Guardados", "Salvataggi"],
  avgWatchTimeSec: ["Average view duration", "Average watch time", "Avg. watch time", "Duración media de las visualizaciones", "Tiempo medio de visualización", "Durata di visualizzazione media", "Tempo medio di visualizzazione"],
  retentionPct: ["Average percentage viewed", "Audience retention", "Retención de audiencia", "Porcentaje medio visto", "Percentuale media visualizzata", "Fidelizzazione del pubblico"],
} as const;

function metric(pairs: Map<string, string>, name: keyof typeof names): string {
  return names[name].map((alias) => pairs.get(label(alias))).find((value) => value !== undefined) ?? "";
}

function countedMetrics(keys: readonly (keyof typeof names)[], pairs: Map<string, string>): Record<string, number | undefined> {
  return Object.fromEntries(keys.map((name) => [name, count(metric(pairs, name).replace(/^\+/, ""))]));
}

export function profileFromDom(root: ParentNode): ProfileMetrics {
  return countedMetrics(["followers", "following", "posts", "totalLikes", "totalViews"], metricPairs(root));
}

export function postFromDom(root: ParentNode): PostMetrics {
  const pairs = metricPairs(root);
  return {
    ...countedMetrics(["views", "likes", "comments", "shares", "saves", "reach"], pairs),
    avgWatchTimeSec: duration(metric(pairs, "avgWatchTimeSec")),
    retentionPct: percent(metric(pairs, "retentionPct")),
  };
}

export function accountMetrics(value: unknown): InsightMetrics {
  const data = record(value);
  return {
    reach: firstCount(data.reach, data.accounts_reached, data.uniqueViewers, data.unique_viewers, data.page_reach),
    impressions: firstCount(data.impressions, data.page_impressions),
    views: firstCount(data.views, data.videoViews, data.video_views, data.post_views, data.page_views),
    profileVisits: firstCount(data.profileVisits, data.profile_views, data.profile_visits, data.page_visits),
    newFollowers: firstCount(data.newFollowers, data.net_followers, data.new_followers, data.subscribersGained, data.follows),
    interactions: firstCount(data.interactions, data.total_interactions, data.content_interactions),
  };
}

export function postMetrics(value: unknown): PostMetrics {
  const data = record(value);
  return {
    views: firstCount(data.views, data.viewCount, data.playCount, data.play_count, data.video_view_count, data.video_play_count),
    likes: firstCount(data.likes, data.likeCount, data.diggCount, data.like_count, data.reaction_count, at(data.edge_liked_by, "count"), at(data.edge_media_preview_like, "count")),
    comments: firstCount(data.comments, data.commentCount, data.comment_count, data.comments_count, at(data.edge_media_to_comment, "count"), at(data.edge_media_to_parent_comment, "count")),
    shares: firstCount(data.shares, data.shareCount, data.share_count),
    saves: firstCount(data.saves, data.collectCount, data.save_count, data.saved),
    reach: firstCount(data.reach, data.accounts_reached),
    avgWatchTimeSec: duration(data.avgWatchTimeSec ?? data.averageViewDuration ?? data.average_watch_time),
    retentionPct: percent(data.retentionPct ?? data.averageViewPercentage ?? data.retention_pct),
  };
}

function period(start: unknown, end: unknown): Pick<AccountInsights, "periodStart" | "periodEnd"> | undefined {
  const periodStart = isoDate(start)?.slice(0, 10);
  const periodEnd = isoDate(end)?.slice(0, 10);
  if (periodStart && periodEnd && periodStart <= periodEnd) return { periodStart, periodEnd };
}

const monthNames = [
  /^(jan|ene|gen)/, /^feb/, /^mar/, /^(apr|abr)/, /^(may|mag)/, /^(jun|giu)/,
  /^(jul|lug)/, /^(aug|ago)/, /^(sep|set)/, /^(oct|ott)/, /^nov/, /^(dec|dic)/,
];

function dateParts(value: string) {
  const clean = label(value).replace(/[.,]/g, " ").replace(/\b(?:de|del)\b/g, " ");
  const words = clean.match(/[a-z]+/g) ?? [];
  const numbers = clean.match(/\d+/g) ?? [];
  const month = monthNames.findIndex((monthName) => words.some((word) => monthName.test(word))) + 1;
  const year = Number(numbers.find((entry) => /^20\d{2}$/.test(entry))) || undefined;
  const day = Number(numbers.find((entry) => /^\d{1,2}$/.test(entry))) || undefined;
  return { month, year, day };
}

function visiblePeriod(value: string): Pick<AccountInsights, "periodStart" | "periodEnd"> | undefined {
  const dates = value.match(/\d{4}-\d{2}-\d{2}/g);
  if (dates?.length === 2) return period(dates[0], dates[1]);
  const [start, end, extra] = value.trim().split(/\s*(?:[–—]|\s+-\s+|\s+to\s+|\s+a\s+)\s*/i);
  if (!start || !end || extra || !/\d/.test(start) || !/\d/.test(end) || value.length > 100) return;
  const first = dateParts(start);
  const last = dateParts(end);
  if (!first.day || !last.day || (!first.year && !last.year) || (!first.month && !last.month)) return;
  const firstMonth = first.month || last.month;
  const lastMonth = last.month || first.month;
  const sharedYear = last.year ?? first.year;
  if (!sharedYear) return;
  const firstYear = first.year ?? (firstMonth > lastMonth ? sharedYear - 1 : sharedYear);
  const lastYear = last.year ?? (firstMonth > lastMonth ? sharedYear + 1 : sharedYear);
  const format = (year: number, month: number, day: number) => [year, month, day].map((part) => String(part).padStart(2, "0")).join("-");
  return period(format(firstYear, firstMonth, first.day), format(lastYear, lastMonth, last.day));
}

export function readAccount(context: PageContext, candidates: unknown[], root: ParentNode): void {
  const ranges = candidates.map((candidate) => {
    const data = record(candidate);
    const dates = record(data.dateRange ?? data.date_range ?? data.period ?? data);
    return {
      dates: period(dates.startDate ?? dates.start_date ?? dates.start ?? dates.periodStart, dates.endDate ?? dates.end_date ?? dates.end ?? dates.periodEnd),
      metrics: accountMetrics(data.metrics ?? data),
    };
  });
  const structured = ranges.find((entry) => entry.dates && hasMetrics(entry.metrics));
  const dataRange = root.querySelector("[data-start-date][data-end-date]");
  const times = root.querySelectorAll('time[datetime]');
  const dateLabels = root.querySelectorAll("[aria-label], [title], button, [role='button'], ytcp-date-range-picker div, ytcp-date-range-picker span");
  const labeledRange = Array.from(dateLabels).map((element) => {
    if (!visible(element)) return;
    return [element.getAttribute("aria-label"), element.getAttribute("title"), element.textContent]
      .map((source) => source && visiblePeriod(source)).find(Boolean);
  }).find(Boolean);
  const dates = structured?.dates ?? ranges.find((entry) => entry.dates)?.dates
    ?? period(dataRange?.getAttribute("data-start-date"), dataRange?.getAttribute("data-end-date"))
    ?? (labeledRange || undefined)
    ?? (times.length === 2 ? period(times[0]?.getAttribute("datetime"), times[1]?.getAttribute("datetime")) : undefined);
  if (!dates) return;
  const metrics = {
    ...countedMetrics(["reach", "impressions", "views", "profileVisits", "newFollowers", "interactions"], metricPairs(root)),
    ...defined(structured?.metrics ?? {}),
  };
  if (hasMetrics(metrics)) context.item.accountInsights = { ...dates, ...defined(metrics) };
}

export function readLinks(context: PageContext, root: ParentNode, accept: (post: Post, anchor: HTMLAnchorElement) => boolean): void {
  for (const anchor of root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const post = postFromUrl(context.profile.platform, anchor.href);
    if (!post || !accept(post, anchor) || !visible(anchor)) continue;
    const card = anchor.closest("article, [role='article'], tr, [role='row'], ytd-grid-video-renderer, ytd-rich-item-renderer, ytd-reel-item-renderer, yt-lockup-view-model, [data-e2e='user-post-item']");
    const raw = card ? postFromDom(card) : {};
    const info = ["account", "content", "insight"].includes(context.page.kind) ? raw : publicPostMetrics(raw);
    const time = card?.querySelector("time[datetime]")?.getAttribute("datetime");
    addPost(context.item, {
      ...post, ...info,
      publishedAt: isoDate(time),
      views: info.views ?? firstCount(card?.querySelector("[data-e2e='video-views'], #metadata-line span:first-child")?.textContent),
    });
  }
}

export function addPrivatePage(context: PageContext, url: string, kind: PageRequest["kind"], extra: Omit<PageRequest, "url" | "kind"> = {}): void {
  if (!context.profile.isOwn) return;
  const allowed = privatePageUrl(context.profile.platform, url, kind);
  if (allowed) context.next.push({ ...extra, url: allowed, kind });
}

export function recentPostPages(context: PageContext, filter: (post: Post) => boolean): void {
  for (const post of context.item.posts.filter(filter).slice(0, 3)) {
    const { url, externalId, type } = post;
    context.next.push({ kind: "post", url, post: { url, externalId, type } });
  }
}

export function publicPostMetrics(metrics: PostMetrics): PostMetrics {
  const { views, likes, comments, shares } = metrics;
  return { views, likes, comments, shares };
}
