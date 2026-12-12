import { afterEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { MemoryRepo } from "../src/memory-repo.ts";
import {
  assertSafePublicUrl,
  clearRobotsCache,
  extractStructuredPageData,
  isPathAllowedByRules,
  isPrivateOrReservedIp,
  parseGoogleMapsUrl,
  parseRobotsTxt,
} from "../src/onboarding-extractor.ts";
import {
  buildDemoFondaDeMarioResult,
  OnboardingResearchBody,
  OnboardingResearchResult,
} from "../src/onboarding-research-schema.ts";
import { buildVerifiedProfile, minimaxOnboardingResearch, onboardingResearchPath } from "../src/onboarding-research.ts";
import { parseDuckDuckGoHtml } from "../src/onboarding-search.ts";

const SECRET = "test-minimax-secret-token-for-redaction-only-9876543210-abcdef";

const RESTAURANT_HTML_FIXTURE = `<!doctype html>
<html lang="es-ES">
<head>
  <meta charset="utf-8" />
  <title>Casa Brasa Norte · Restaurante en Bilbao</title>
  <meta name="description" content="Parrilla vasca contemporánea en el corazón de Bilbao." />
  <meta name="theme-color" content="#9e3321" />
  <meta property="og:site_name" content="Casa Brasa Norte" />
  <meta property="og:title" content="Casa Brasa Norte — Parrilla en Bilbao" />
  <meta property="og:description" content="Parrilla de encina y producto de temporada." />
  <style>
    :root {
      --color-primary: #9E3321;
      --brand-accent: #3D5229;
      --neutral-bg: #FFFFFF;
      --neutral-ink: #111111;
    }
  </style>
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "name": "Casa Brasa Norte",
        "url": "https://casabrasanorte.example"
      },
      {
        "@type": "Restaurant",
        "name": "Casa Brasa Norte",
        "description": "Restaurante familiar especializado en carnes y verduras a la brasa de encina.",
        "servesCuisine": ["Cocina vasca", "Brasa"],
        "telephone": "+34 944 123 456",
        "email": "reservas@casabrasanorte.example",
        "url": "https://casabrasanorte.example",
        "priceRange": "€€",
        "address": {
          "@type": "PostalAddress",
          "streetAddress": "Calle Ledesma 18",
          "postalCode": "48001",
          "addressLocality": "Bilbao",
          "addressRegion": "País Vasco",
          "addressCountry": "España"
        },
        "openingHoursSpecification": [
          {
            "@type": "OpeningHoursSpecification",
            "dayOfWeek": ["Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
            "opens": "13:00",
            "closes": "23:30"
          }
        ],
        "hasMenu": {
          "@type": "Menu",
          "hasMenuSection": [
            {
              "@type": "MenuSection",
              "name": "Brasa",
              "hasMenuItem": [
                { "@type": "MenuItem", "name": "Chuletón de vaca vieja" },
                { "@type": "MenuItem", "name": "Puerros confitados a la brasa" }
              ]
            }
          ]
        },
        "sameAs": [
          "https://www.instagram.com/casabrasanorte",
          "https://www.tiktok.com/@casabrasanorte"
        ]
      }
    ]
  }
  </script>
</head>
<body>
  <main>
    <h1>Casa Brasa Norte</h1>
    <p>Fuego lento, producto local y vinos de pequeños viticultores.</p>
    <a href="https://www.facebook.com/casabrasanorte">Facebook</a>
    <a href="https://maps.google.com/?q=Casa+Brasa+Norte+Bilbao">Cómo llegar</a>
  </main>
</body>
</html>`;

const OG_ONLY_HTML_FIXTURE = `<!doctype html>
<html lang="es">
<head>
  <title>Panadería Masa Viva</title>
  <meta property="og:site_name" content="Panadería Masa Viva" />
  <meta property="og:description" content="Pan de masa madre fermentado 48 horas en horno de piedra." />
  <meta property="business:contact_data:street_address" content="Calle del Pan 9" />
  <meta property="business:contact_data:locality" content="Valencia" />
  <meta property="business:contact_data:phone_number" content="+34 960 222 333" />
  <meta name="theme-color" content="#b7791f" />
</head>
<body>
  <address>Calle del Pan 9, Valencia</address>
  <a href="tel:+34960222333">Llamar</a>
  <a href="mailto:hola@masaviva.example">Correo</a>
  <a href="https://instagram.com/masavivavalencia">Instagram</a>
</body>
</html>`;

const DDG_HTML_FIXTURE = `
<div class="result">
  <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fcasabrasanorte.example%2F&amp;rut=abc">Casa Brasa Norte · Web oficial</a>
  <a class="result__snippet">Parrilla de encina en Calle Ledesma 18, Bilbao.</a>
</div>
<div class="result">
  <a class="result__a" href="https://www.tripadvisor.es/Restaurant_Review-Casa_Brasa">Casa Brasa Norte en TripAdvisor</a>
  <div class="result__snippet">Opiniones y horarios de Casa Brasa Norte en Bilbao.</div>
</div>`;

function parseSseEvents(raw: string): Array<{ event: string; data: unknown }> {
  return raw
    .split(/\r?\n\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      let event = "message";
      const dataLines: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      }
      return { event, data: dataLines.length ? JSON.parse(dataLines.join("\n")) : null };
    });
}

afterEach(() => {
  clearRobotsCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("HTML / JSON-LD / OpenGraph / Google Maps / robots.txt extractors", () => {
  test("extracts JSON-LD Restaurant @graph, menu items, opening hours, social links and brand colors", () => {
    const data = extractStructuredPageData(RESTAURANT_HTML_FIXTURE, "https://casabrasanorte.example");
    expect(data.businessName).toBe("Casa Brasa Norte");
    expect(data.sector).toContain("Restaurante");
    expect(data.sector).toContain("Cocina vasca");
    expect(data.description).toContain("carnes y verduras a la brasa");
    expect(data.address).toBe("Calle Ledesma 18, 48001, Bilbao");
    expect(data.city).toBe("Bilbao");
    expect(data.region).toBe("País Vasco");
    expect(data.country).toBe("España");
    expect(data.phone).toBe("+34 944 123 456");
    expect(data.email).toBe("reservas@casabrasanorte.example");
    expect(data.hours).toContain("13:00–23:30");
    expect(data.servicesOrProducts).toEqual(expect.arrayContaining([
      "Chuletón de vaca vieja",
      "Puerros confitados a la brasa",
    ]));
    expect(data.socialLinks.instagram).toBe("https://www.instagram.com/casabrasanorte");
    expect(data.socialLinks.tiktok).toBe("https://www.tiktok.com/@casabrasanorte");
    expect(data.socialLinks.facebook).toBe("https://www.facebook.com/casabrasanorte");
    expect(data.socialLinks.googleBusiness).toBe("https://maps.google.com/?q=Casa+Brasa+Norte+Bilbao");
    // Keeps brand colors and filters pure white/black neutrals
    expect(data.colors).toEqual(["#9E3321", "#3D5229"]);
    expect(data.lang).toBe("es-ES");
  });

  test("extracts OpenGraph, business:contact_data, tel/mailto links and theme-color without JSON-LD", () => {
    const data = extractStructuredPageData(OG_ONLY_HTML_FIXTURE, "https://masaviva.example");
    expect(data.siteName).toBe("Panadería Masa Viva");
    expect(data.description).toContain("masa madre");
    expect(data.address).toBe("Calle del Pan 9");
    expect(data.city).toBe("Valencia");
    expect(data.phone).toBe("+34 960 222 333");
    expect(data.email).toBe("hola@masaviva.example");
    expect(data.socialLinks.instagram).toBe("https://instagram.com/masavivavalencia");
    expect(data.colors).toEqual(["#B7791F"]);
  });

  test("parses Google Maps place name and coordinates from URLs", () => {
    const parsed = parseGoogleMapsUrl("https://www.google.com/maps/place/Restaurante+Bot%C3%ADn/@40.414122,-3.708156,17z/data=!3m1");
    expect(parsed.placeName).toBe("Restaurante Botín");
    expect(parsed.coordinates).toEqual({ lat: 40.414122, lng: -3.708156 });
  });

  test("parses robots.txt rules with bot specificity and longest-match precedence", () => {
    const rules = parseRobotsTxt(`
      User-agent: *
      Disallow: /private
      Allow: /private/public-info

      User-agent: MarketingOSBot
      Disallow: /blocked
    `);
    expect(isPathAllowedByRules("/blocked/page", rules)).toBe(false);
    expect(isPathAllowedByRules("/about", rules)).toBe(true);

    const wildcardRules = parseRobotsTxt(`
      User-agent: *
      Disallow: /private
      Allow: /private/public-info
    `);
    expect(isPathAllowedByRules("/private/secret", wildcardRules)).toBe(false);
    expect(isPathAllowedByRules("/private/public-info", wildcardRules)).toBe(true);
  });

  test("blocks private/loopback IPs and unsafe URL schemes against SSRF", async () => {
    expect(isPrivateOrReservedIp("127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("10.0.0.5")).toBe(true);
    expect(isPrivateOrReservedIp("192.168.1.10")).toBe(true);
    expect(isPrivateOrReservedIp("169.254.169.254")).toBe(true);
    expect(isPrivateOrReservedIp("::1")).toBe(true);
    expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);

    await expect(assertSafePublicUrl("http://localhost:8787/v1/health")).rejects.toThrow();
    await expect(assertSafePublicUrl("http://127.0.0.1:3000")).rejects.toThrow();
    await expect(assertSafePublicUrl("file:///etc/passwd")).rejects.toThrow();
    await expect(assertSafePublicUrl("javascript:alert(1)")).rejects.toThrow();
  });

  test("parses DuckDuckGo HTML results and decodes uddg redirects", () => {
    const hits = parseDuckDuckGoHtml(DDG_HTML_FIXTURE);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({
      title: "Casa Brasa Norte · Web oficial",
      url: "https://casabrasanorte.example/",
      provider: "duckduckgo_html",
    });
    expect(hits[0]?.snippet).toContain("Calle Ledesma 18");
  });
});

describe("Onboarding research schema & verification guardrails", () => {
  test("validates input body and rejects empty or oversized descriptions", () => {
    expect(OnboardingResearchBody.safeParse({}).success).toBe(false);
    expect(OnboardingResearchBody.safeParse({ description: "a" }).success).toBe(false);
    expect(OnboardingResearchBody.safeParse({ description: "a".repeat(4001) }).success).toBe(false);
    expect(OnboardingResearchBody.safeParse({ description: "Restaurante La Fonda de Mario" }).success).toBe(true);
    expect(OnboardingResearchBody.safeParse({ googleBusinessUrl: "https://maps.app.goo.gl/abc" }).success).toBe(true);
    expect(OnboardingResearchBody.safeParse({ demo: true }).success).toBe(true);
  });

  test("validates the demo La Fonda de Mario payload and marks it clearly as an example", () => {
    const demo = OnboardingResearchResult.parse(buildDemoFondaDeMarioResult());
    expect(demo.isExample).toBe(true);
    expect(demo.searchMethod).toBe("demo");
    expect(demo.profile.name.value).toBe("La Fonda de Mario");
    expect(demo.profile.email.value).toBeNull();
  });

  test("strips hallucinated source URLs and merges deterministic JSON-LD fallbacks", () => {
    const page = extractStructuredPageData(RESTAURANT_HTML_FIXTURE, "https://casabrasanorte.example");
    const allowedUrls = new Set(["https://casabrasanorte.example"]);
    const verified = buildVerifiedProfile(
      {
        name: { value: "Casa Brasa Norte", confidence: "high", sourceUrl: "https://invented-source.example/fake", sourceLabel: "Inventado" },
        brandColors: { value: ["#9E3321", "not-a-color"], confidence: "medium", sourceUrl: "https://casabrasanorte.example", sourceLabel: "Web" },
      },
      allowedUrls,
      [page],
      {},
    );
    // Invented URL stripped & confidence downgraded from high -> medium
    expect(verified.name.sourceUrl).toBeNull();
    expect(verified.name.confidence).toBe("medium");
    // Invalid hex color filtered
    expect(verified.brandColors.value).toEqual(["#9E3321"]);
    // Deterministic JSON-LD fallbacks filled missing fields automatically
    expect(verified.phone.value).toBe("+34 944 123 456");
    expect(verified.phone.sourceUrl).toBe("https://casabrasanorte.example");
    expect(verified.address.value).toBe("Calle Ledesma 18, 48001, Bilbao");
  });
});

describe("POST /v1/onboarding/research route", () => {
  test("emits a terminal timeout event and cancels upstream requests at the research deadline", async () => {
    const deadline = new AbortController();
    const nativeTimeout = AbortSignal.timeout;
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) =>
      ms === 110_000 ? deadline.signal : nativeTimeout(ms));
    try {
      const fetchMock = vi.fn<typeof fetch>(async () => {
        // Model a dependency that does not settle even after cancellation.
        return new Promise<Response>(() => {});
      });
      const app = createApp({
        repo: new MemoryRepo(),
        verifyUser: async () => null,
        onboardingResearch: minimaxOnboardingResearch({ apiKey: SECRET, fetchImpl: fetchMock }),
      });

      const response = await app.request(onboardingResearchPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: "Restaurante de brasa en Bilbao" }),
      });
      const body = response.text();
      const upstreamSignal = await vi.waitFor(() => {
        expect(fetchMock).toHaveBeenCalledOnce();
        return fetchMock.mock.calls[0]?.[1]?.signal;
      });
      deadline.abort(new DOMException("Deadline reached", "TimeoutError"));

      expect(upstreamSignal?.aborted).toBe(true);
      expect(parseSseEvents(await body)).toEqual([
        { event: "progress", data: expect.objectContaining({ step: "extracting_intent" }) },
        { event: "error", data: expect.objectContaining({ code: "research_timeout" }) },
      ]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  test("streams progress, uses MiniMax native web_search, fetches official site, and NEVER persists to repo", async () => {
    const repo = new MemoryRepo();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

      // 1. MiniMax chat/completions (intent extraction vs synthesis)
      if (url.endsWith("/v1/chat/completions")) {
        const callIndex = fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/v1/chat/completions")).length;
        if (callIndex === 1) {
          return new Response(JSON.stringify({
            choices: [{
              message: {
                content: JSON.stringify({
                  businessName: "Casa Brasa Norte",
                  sector: "Restaurante",
                  city: "Bilbao",
                  country: "España",
                  searchQuery: "Casa Brasa Norte Bilbao",
                }),
              },
            }],
          }), { headers: { "Content-Type": "application/json" } });
        }
        return new Response(JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                status: "ready",
                querySummary: "Casa Brasa Norte · Bilbao",
                candidates: [],
                profile: {
                  name: { value: "Casa Brasa Norte", confidence: "high", sourceUrl: "https://casabrasanorte.example", sourceLabel: "casabrasanorte.example (JSON-LD)" },
                  sector: { value: "Restaurante de brasa vasca", confidence: "high", sourceUrl: "https://casabrasanorte.example", sourceLabel: "casabrasanorte.example (JSON-LD)" },
                  description: { value: "Restaurante familiar especializado en brasa de encina.", confidence: "high", sourceUrl: "https://casabrasanorte.example", sourceLabel: "casabrasanorte.example (JSON-LD)" },
                  brandTone: { value: "Cercano y gastronómico " + SECRET, confidence: "medium", sourceUrl: "https://casabrasanorte.example", sourceLabel: "Sugerido por IA" },
                },
                warnings: [],
              }),
            },
          }],
        }), { headers: { "Content-Type": "application/json" } });
      }

      // 2. MiniMax native web_search (Anthropic Messages API)
      if (url.endsWith("/anthropic/v1/messages")) {
        return new Response(JSON.stringify({
          content: [
            {
              type: "web_search_tool_result",
              content: [{
                type: "web_search_result",
                title: "Casa Brasa Norte · Web oficial",
                url: "https://casabrasanorte.example",
                content: "Restaurante en Calle Ledesma 18, Bilbao.",
              }],
            },
            { type: "text", text: "Encontré la web oficial de Casa Brasa Norte en Bilbao." },
          ],
        }), { headers: { "Content-Type": "application/json" } });
      }

      // 3. robots.txt + website HTML
      if (url === "https://casabrasanorte.example/robots.txt") {
        return new Response("User-agent: *\nAllow: /\n", { status: 200, headers: { "Content-Type": "text/plain" } });
      }
      if (url === "https://casabrasanorte.example/" || url === "https://casabrasanorte.example") {
        return new Response(RESTAURANT_HTML_FIXTURE, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
      }

      return new Response("Not found", { status: 404 });
    });

    const app = createApp({
      repo,
      verifyUser: async () => null,
      onboardingResearch: minimaxOnboardingResearch({
        apiKey: SECRET,
        baseURL: "https://api.minimax.io/v1",
        fetchImpl: fetchMock,
        allowPrivateHosts: true,
      }),
    });

    const response = await app.request(onboardingResearchPath, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ description: "Tengo un restaurante en Bilbao que se llama Casa Brasa Norte" }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const rawStream = await response.text();
    // Credential MUST NEVER appear in the SSE stream
    expect(rawStream).not.toContain(SECRET);

    const events = parseSseEvents(rawStream);
    expect(events.some((e) => e.event === "progress")).toBe(true);
    expect(events.some((e) => e.event === "source")).toBe(true);
    const resultEvent = events.find((e) => e.event === "result");
    expect(resultEvent).toBeDefined();

    const parsed = OnboardingResearchResult.parse(resultEvent?.data);
    expect(parsed.status).toBe("ready");
    expect(parsed.isExample).toBe(false);
    expect(parsed.searchMethod).toBe("minimax_web_search");
    expect(parsed.profile.name.value).toBe("Casa Brasa Norte");
    expect(parsed.profile.phone.value).toBe("+34 944 123 456");
    expect(parsed.profile.hours.value).toContain("13:00–23:30");
    expect(parsed.profile.brandTone.value).toContain("[redactado]");

    // CRITICAL: Nothing was saved to the database before explicit user confirmation
    const savedBusinesses = await repo.run((tx) => tx.list("business", []));
    expect(savedBusinesses).toEqual([]);
  });

  test("falls back to DuckDuckGo HTML when MiniMax native web_search fails and respects robots.txt", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

      if (url.endsWith("/anthropic/v1/messages")) {
        return new Response("upstream error", { status: 503 });
      }
      if (url.startsWith("https://html.duckduckgo.com/html/")) {
        return new Response(DDG_HTML_FIXTURE, { status: 200, headers: { "Content-Type": "text/html" } });
      }
      if (url === "https://casabrasanorte.example/robots.txt") {
        return new Response("User-agent: *\nDisallow: /\n", { status: 200, headers: { "Content-Type": "text/plain" } });
      }
      if (url === "https://casabrasanorte.example/") {
        throw new Error("Should not fetch URL disallowed by robots.txt");
      }
      if (url.endsWith("/v1/chat/completions")) {
        const callIndex = fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/v1/chat/completions")).length;
        if (callIndex === 1) {
          return new Response(JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ businessName: "Casa Brasa Norte", city: "Bilbao", searchQuery: "Casa Brasa Norte Bilbao" }) } }],
          }));
        }
        return new Response(JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                status: "ready",
                profile: {
                  name: { value: "Casa Brasa Norte", confidence: "medium", sourceUrl: "https://casabrasanorte.example/", sourceLabel: "DuckDuckGo" },
                },
              }),
            },
          }],
        }));
      }
      return new Response("ok", { status: 200, headers: { "Content-Type": "text/html" } });
    });

    const app = createApp({
      repo: new MemoryRepo(),
      verifyUser: async () => null,
      onboardingResearch: minimaxOnboardingResearch({
        apiKey: SECRET,
        fetchImpl: fetchMock,
        allowPrivateHosts: true,
      }),
    });

    const res = await app.request(onboardingResearchPath, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ description: "Casa Brasa Norte en Bilbao" }),
    });
    const events = parseSseEvents(await res.text());
    const result = OnboardingResearchResult.parse(events.find((e) => e.event === "result")?.data);
    expect(result.searchMethod).toBe("duckduckgo_html");
    expect(result.sources).toContainEqual(expect.objectContaining({
      url: "https://casabrasanorte.example/",
      status: "blocked_robots",
    }));
  });

  test("returns needs_disambiguation when multiple homonyms exist and respects rate limits + missing key errors", async () => {
    const repo = new MemoryRepo();
    // 1. Missing API key returns clear 503 for real research, but allows demo mode
    const noKeyApp = createApp({
      repo,
      verifyUser: async () => null,
      onboardingResearch: minimaxOnboardingResearch({ apiKey: "", env: { MOS_CHAT_ANON_PER_HOUR: "2" } }),
    });
    const missingKeyRes = await noKeyApp.request(onboardingResearchPath, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ description: "Restaurante La Fonda de Mario" }),
    });
    expect(missingKeyRes.status).toBe(503);
    expect(await missingKeyRes.json()).toMatchObject({
      error: { code: "minimax_unavailable" },
    });

    // Demo works without API key
    const demoRes = await noKeyApp.request(onboardingResearchPath, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ demo: true }),
    });
    expect(demoRes.status).toBe(200);
    const demoEvents = parseSseEvents(await demoRes.text());
    const demoResult = OnboardingResearchResult.parse(demoEvents.find((e) => e.event === "result")?.data);
    expect(demoResult.isExample).toBe(true);
    expect(demoResult.profile.name.value).toBe("La Fonda de Mario");

    // 3rd request hits anonymous rate limit (2/hour) -> 429 with Retry-After
    const rateLimitedRes = await noKeyApp.request(onboardingResearchPath, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ demo: true }),
    });
    expect(rateLimitedRes.status).toBe(429);
    expect(rateLimitedRes.headers.get("retry-after")).toBeTruthy();

    // 2. Homonym disambiguation
    const fetchDisambig = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/anthropic/v1/messages")) {
        return new Response(JSON.stringify({
          content: [{
            type: "web_search_tool_result",
            content: [
              { type: "web_search_result", title: "La Fonda de Mario Madrid", url: "https://madrid.example", content: "Madrid" },
              { type: "web_search_result", title: "La Fonda de Mario Sevilla", url: "https://sevilla.example", content: "Sevilla" },
            ],
          }],
        }));
      }
      if (url.endsWith("/v1/chat/completions")) {
        const callIndex = fetchDisambig.mock.calls.filter(([u]) => String(u).endsWith("/v1/chat/completions")).length;
        if (callIndex === 1) {
          return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ businessName: "La Fonda de Mario" }) } }] }));
        }
        return new Response(JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                status: "needs_disambiguation",
                querySummary: "Varios restaurantes llamados La Fonda de Mario",
                candidates: [
                  { id: "c1", name: "La Fonda de Mario", city: "Madrid", sector: "Restaurante", url: "https://madrid.example", snippet: "Centro de Madrid" },
                  { id: "c2", name: "La Fonda de Mario", city: "Sevilla", sector: "Restaurante", url: "https://sevilla.example", snippet: "Triana, Sevilla" },
                ],
                profile: {},
              }),
            },
          }],
        }));
      }
      return new Response("<html><title>Test</title></html>", { status: 200, headers: { "Content-Type": "text/html" } });
    });

    const disambigApp = createApp({
      repo,
      verifyUser: async () => null,
      onboardingResearch: minimaxOnboardingResearch({
        apiKey: SECRET,
        fetchImpl: fetchDisambig,
        allowPrivateHosts: true,
      }),
    });
    const disambigRes = await disambigApp.request(onboardingResearchPath, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ description: "Tengo un restaurante llamado La Fonda de Mario" }),
    });
    const disambigResult = OnboardingResearchResult.parse(
      parseSseEvents(await disambigRes.text()).find((e) => e.event === "result")?.data,
    );
    expect(disambigResult.status).toBe("needs_disambiguation");
    expect(disambigResult.candidates).toHaveLength(2);
    expect(disambigResult.candidates.map((c) => c.city)).toEqual(["Madrid", "Sevilla"]);
  });
});
