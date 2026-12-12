import { decodeHtmlEntities, readResponseTextBounded } from "./onboarding-extractor.ts";

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
  provider: "minimax_web_search" | "duckduckgo_html";
}

export interface WebSearchResult {
  method: "minimax_web_search" | "duckduckgo_html" | "none";
  hits: WebSearchHit[];
  summaryText?: string;
}

export interface MinimaxSearchConfig {
  apiKey: string;
  baseURL?: string;
  model: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

function resolveAnthropicEndpoint(baseURL?: string): string {
  const raw = (baseURL?.trim() || "https://api.minimax.io/v1").replace(/\/+$/, "");
  if (raw.endsWith("/v1")) {
    return raw.slice(0, -3) + "/anthropic/v1/messages";
  }
  return raw + "/anthropic/v1/messages";
}

interface AnthropicContentBlock {
  type?: string;
  text?: string;
  content?: Array<{
    type?: string;
    title?: string;
    url?: string;
    content?: string;
    snippet?: string;
  }>;
}

/**
 * Uses MiniMax M4 native server-side web_search tool (web_search_20250305)
 * through MiniMax's Anthropic-compatible Messages API.
 */
export async function searchWithMinimaxWebSearch(
  query: string,
  config: MinimaxSearchConfig,
): Promise<{ hits: WebSearchHit[]; summaryText?: string } | null> {
  const fetchImpl = config.fetchImpl ?? fetch;
  const endpoint = resolveAnthropicEndpoint(config.baseURL);
  const timeout = AbortSignal.timeout(30_000);
  const signal = config.signal ? AbortSignal.any([config.signal, timeout]) : timeout;

  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": config.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: 1500,
        tools: [{ type: "web_search_20250305", name: "web_search" }],
        system: [
          "Eres un investigador web. DEBES ejecutar siempre la herramienta web_search antes de responder para obtener resultados actuales y verificables.",
          "Busca la web oficial, ficha de Google Business/Maps, dirección, teléfono, horarios, carta/servicios y redes sociales del negocio indicado.",
          "Nunca inventes datos ni URLs. Si hay varios negocios con el mismo nombre en distintas ciudades o sectores, menciónalos claramente.",
        ].join(" "),
        messages: [{
          role: "user",
          content: `Busca en la web con web_search la web oficial, dirección, teléfono, horarios, carta o servicios y redes sociales de: ${query}`,
        }],
      }),
      signal,
    });
    if (!response.ok) return null;
    const payload = await response.json() as { content?: AnthropicContentBlock[] };
    const blocks = Array.isArray(payload.content) ? payload.content : [];
    const seen = new Set<string>();
    const hits: WebSearchHit[] = [];
    const texts: string[] = [];

    for (const block of blocks) {
      if (block.type === "text" && typeof block.text === "string" && block.text.trim()) {
        texts.push(block.text.trim());
      }
      if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
        for (const item of block.content) {
          const url = item.url?.trim();
          if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
          seen.add(url);
          hits.push({
            title: (item.title ?? url).trim().slice(0, 200),
            url,
            snippet: (item.content ?? item.snippet ?? "").replace(/\s+/g, " ").trim().slice(0, 500),
            provider: "minimax_web_search",
          });
        }
      }
    }

    return { hits: hits.slice(0, 10), summaryText: texts.join("\n").slice(0, 2500) || undefined };
  } catch {
    return null;
  }
}

export function parseDuckDuckGoHtml(html: string): WebSearchHit[] {
  const hits: WebSearchHit[] = [];
  const seen = new Set<string>();
  const linkRe = /<a\b[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRe = /<(?:a|div|span)\b[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/gi;

  const snippets: string[] = [];
  let sMatch: RegExpExecArray | null;
  while ((sMatch = snippetRe.exec(html)) !== null) {
    const clean = decodeHtmlEntities((sMatch[1] ?? "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    snippets.push(clean);
  }

  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = linkRe.exec(html)) !== null && hits.length < 8) {
    let rawHref = decodeHtmlEntities(match[1] ?? "").trim();
    if (rawHref.startsWith("//")) rawHref = "https:" + rawHref;
    let targetUrl = rawHref;
    const parsed = URL.parse(rawHref, "https://html.duckduckgo.com");
    if (parsed) {
      const uddg = parsed.searchParams.get("uddg");
      if (uddg && /^https?:\/\//i.test(uddg)) targetUrl = uddg;
      else targetUrl = parsed.href;
    }
    const title = decodeHtmlEntities((match[2] ?? "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const snippet = snippets[idx] ?? "";
    idx += 1;
    if (!/^https?:\/\//i.test(targetUrl) || targetUrl.includes("duckduckgo.com/y.js") || seen.has(targetUrl)) {
      continue;
    }
    seen.add(targetUrl);
    hits.push({
      title: (title || targetUrl).slice(0, 200),
      url: targetUrl,
      snippet: snippet.slice(0, 400),
      provider: "duckduckgo_html",
    });
  }
  return hits;
}

/**
 * Keyless public fallback search via DuckDuckGo HTML endpoint.
 * Used only when MiniMax native web_search is unavailable or yields no hits.
 */
export async function searchWithDuckDuckGoHtml(
  query: string,
  options: { fetchImpl?: typeof fetch; signal?: AbortSignal } = {},
): Promise<WebSearchHit[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeout = AbortSignal.timeout(8_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  try {
    const url = "https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query);
    const res = await fetchImpl(url, {
      method: "GET",
      headers: {
        "User-Agent": "MarketingOSBot/1.0 (+https://marketing-os.local/onboarding-research)",
        Accept: "text/html",
        "Accept-Language": "es-ES,es;q=0.9",
      },
      signal,
    });
    if (!res.ok) return [];
    const html = await readResponseTextBounded(res, 256 * 1024);
    return parseDuckDuckGoHtml(html);
  } catch {
    return [];
  }
}

const AGGREGATOR_HOSTS = new Set([
  "tripadvisor.es",
  "tripadvisor.com",
  "yelp.es",
  "yelp.com",
  "thefork.es",
  "eltenedor.es",
  "restaurantguru.com",
  "paginasamarillas.es",
  "wikipedia.org",
  "es.wikipedia.org",
  "en.wikipedia.org",
  "instagram.com",
  "facebook.com",
  "tiktok.com",
  "youtube.com",
  "x.com",
  "twitter.com",
  "linkedin.com",
  "google.com",
  "google.es",
]);

/**
 * Picks up to `limit` best URLs to fetch from search hits, prioritizing official
 * business websites over generic directories/aggregators.
 */
export function selectTopUrlsToFetch(hits: WebSearchHit[], alreadyFetched: Set<string>, limit = 2): string[] {
  const scored = hits
    .filter((hit) => !alreadyFetched.has(hit.url))
    .map((hit) => {
      const parsed = URL.parse(hit.url);
      if (!parsed) return { hit, score: -100 };
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      const isAggregator = AGGREGATOR_HOSTS.has(host) || Array.from(AGGREGATOR_HOSTS).some((h) => host.endsWith("." + h));
      let score = isAggregator ? 1 : 10;
      if (parsed.pathname === "/" || parsed.pathname === "") score += 3;
      if (/oficial|web|inicio|carta|menu/i.test(hit.title)) score += 2;
      return { hit, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  const chosen: string[] = [];
  const chosenHosts = new Set<string>();
  for (const { hit } of scored) {
    if (chosen.length >= limit) break;
    const host = URL.parse(hit.url)?.hostname.toLowerCase().replace(/^www\./, "");
    if (!host || chosenHosts.has(host)) continue;
    chosenHosts.add(host);
    chosen.push(hit.url);
  }
  return chosen;
}
