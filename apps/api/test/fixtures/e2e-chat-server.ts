import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { createApp } from "../../src/app.ts";
import { minimaxChat } from "../../src/chat.ts";
import { MemoryRepo } from "../../src/memory-repo.ts";
import { minimaxOnboardingResearch } from "../../src/onboarding-research.ts";

const port = Number(process.env.E2E_CHAT_PORT || 13106);
const base = new URL(`http://127.0.0.1:${port}`);
const mockSiteUrl = new URL("/mock-site/casa-brasa", base).href;
const server = new Hono();

server.get("/robots.txt", (c) => c.text("User-agent: *\nAllow: /\n"));
server.get("/mock-site/casa-brasa", (c) => c.html(`<!doctype html>
<html lang="es-ES">
<head>
  <title>Casa Brasa del Sur · Restaurante en Madrid</title>
  <meta name="description" content="Parrilla de encina y cocina tradicional de temporada en Chamberí." />
  <meta name="theme-color" content="#9e3321" />
  <style>:root { --color-primary: #9E3321; --brand-accent: #3D5229; }</style>
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    "name": "Casa Brasa del Sur",
    "description": "Parrilla de encina y guisos tradicionales en el barrio de Chamberí, Madrid.",
    "servesCuisine": ["Cocina española", "Brasa"],
    "telephone": "+34 910 555 210",
    "url": "${mockSiteUrl}",
    "address": {
      "@type": "PostalAddress",
      "streetAddress": "Calle de Ponzano 42",
      "postalCode": "28003",
      "addressLocality": "Madrid",
      "addressRegion": "Comunidad de Madrid",
      "addressCountry": "España"
    },
    "openingHoursSpecification": [
      { "@type": "OpeningHoursSpecification", "dayOfWeek": ["Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"], "opens": "13:00", "closes": "23:30" }
    ],
    "hasMenu": {
      "@type": "Menu",
      "hasMenuSection": [{
        "@type": "MenuSection",
        "hasMenuItem": [
          { "@type": "MenuItem", "name": "Chuletón a la brasa de encina" },
          { "@type": "MenuItem", "name": "Arroz meloso de boletus" },
          { "@type": "MenuItem", "name": "Tarta cremosa de queso" }
        ]
      }]
    },
    "sameAs": ["https://instagram.com/casabrasadelsur"]
  }
  </script>
</head>
<body><h1>Casa Brasa del Sur</h1><p>Brasa tradicional en Chamberí.</p></body>
</html>`));

server.post("/minimax-mock/anthropic/v1/messages", async (c) => {
  const { messages } = await c.req.json<{ messages: Array<{ content: string }> }>();
  const query = messages[0]?.content ?? "";
  if (/hom[oó]nimo|dos locales/i.test(query)) {
    return c.json({
      content: [{
        type: "web_search_tool_result",
        content: [
          { type: "web_search_result", title: "Casa Brasa del Sur · Madrid", url: mockSiteUrl, content: "Calle de Ponzano 42, Madrid." },
          { type: "web_search_result", title: "Casa Brasa del Sur · Sevilla", url: mockSiteUrl + "?city=sevilla", content: "Barrio de Triana, Sevilla." },
        ],
      }],
    });
  }
  return c.json({
    content: [{
      type: "web_search_tool_result",
      content: [
        { type: "web_search_result", title: "Casa Brasa del Sur · Web oficial", url: mockSiteUrl, content: "Restaurante en Calle de Ponzano 42, Madrid. Teléfono +34 910 555 210." },
      ],
    }, { type: "text", text: "Encontré la web oficial de Casa Brasa del Sur en Madrid." }],
  });
});

server.post("/minimax-mock/chat/completions", async (c) => {
  const body = await c.req.json<{ model: string; stream?: boolean; messages: Array<{ role: string; content: string }> }>();
  const { model, messages, stream: wantStream } = body;
  const user = messages.findLast(({ role }) => role === "user");
  if (!wantStream) {
    const sys = messages[0]?.content ?? "";
    if (sys.includes("intención del usuario")) {
      const parsed = JSON.parse(user?.content ?? "{}") as { description?: string; city?: string };
      return c.json({
        choices: [{
          message: {
            content: JSON.stringify({
              businessName: "Casa Brasa del Sur",
              sector: "Restaurante",
              city: parsed.city || (/hom[oó]nimo/i.test(parsed.description ?? "") ? null : "Madrid"),
              country: "España",
              searchQuery: /hom[oó]nimo/i.test(parsed.description ?? "") ? "Casa Brasa del Sur homónimo" : "Casa Brasa del Sur Madrid",
            }),
          },
        }],
      });
    }
    const evidence = JSON.parse(user?.content ?? "{}") as { userInput?: { description?: string; selectedCandidate?: { city?: string } } };
    if (/hom[oó]nimo/i.test(evidence.userInput?.description ?? "") && !evidence.userInput?.selectedCandidate) {
      return c.json({
        choices: [{
          message: {
            content: JSON.stringify({
              status: "needs_disambiguation",
              querySummary: "Varios restaurantes llamados Casa Brasa del Sur",
              candidates: [
                { id: "cand_madrid", name: "Casa Brasa del Sur", city: "Madrid", address: "Calle de Ponzano 42", sector: "Restaurante", url: mockSiteUrl, snippet: "Parrilla de encina en Chamberí." },
                { id: "cand_sevilla", name: "Casa Brasa del Sur", city: "Sevilla", address: "Calle San Jacinto 15", sector: "Restaurante", url: mockSiteUrl + "?city=sevilla", snippet: "Cocina a la brasa en Triana." },
              ],
              profile: {},
            }),
          },
        }],
      });
    }
    return c.json({
      choices: [{
        message: {
          content: JSON.stringify({
            status: "ready",
            querySummary: "Casa Brasa del Sur · Restaurante en Madrid",
            candidates: [],
            profile: {
              name: { value: "Casa Brasa del Sur", confidence: "high", sourceUrl: mockSiteUrl, sourceLabel: "Web oficial (JSON-LD)" },
              sector: { value: "Restaurante de cocina española y brasa", confidence: "high", sourceUrl: mockSiteUrl, sourceLabel: "Web oficial (JSON-LD)" },
              description: { value: "Parrilla de encina y guisos tradicionales en el barrio de Chamberí, Madrid.", confidence: "high", sourceUrl: mockSiteUrl, sourceLabel: "Web oficial (JSON-LD)" },
              valueProposition: { value: "Producto de temporada cocinado a la brasa de encina en un ambiente cercano de barrio.", confidence: "medium", sourceUrl: mockSiteUrl, sourceLabel: "Sugerido por IA según la web" },
              audience: { value: "Vecinos de Chamberí, grupos de amigos y parejas que buscan buena brasa.", confidence: "medium", sourceUrl: mockSiteUrl, sourceLabel: "Sugerido por IA según la web" },
              brandTone: { value: "Cercano, gastronómico y directo, destacando el fuego y el producto.", confidence: "medium", sourceUrl: mockSiteUrl, sourceLabel: "Sugerido por IA según la web" },
              suggestedGoals: { value: ["Aumentar reservas de cenas entre semana", "Destacar los platos a la brasa en reels"], confidence: "medium", sourceUrl: null, sourceLabel: "Sugerido por IA" },
            },
            warnings: [],
          }),
        },
      }],
    });
  }
  const continuation = messages.some(({ role }) => role === "tool");
  return streamSSE(c, async (stream) => {
    const write = (delta: object, finish_reason: string | null = null) => stream.writeSSE({
      data: JSON.stringify({ id: "mock", object: "chat.completion.chunk", model, created: 1, choices: [{ index: 0, delta, finish_reason }] }),
    });
    if (user?.content.includes("Crea una regla") && !continuation) {
      await write({ role: "assistant", tool_calls: [{ index: 0, id: "proposal_mock", type: "function", function: {
        name: "propose_change", arguments: JSON.stringify({ action: { kind: "add_rule", rule: { text: "Grabar el crujido de la corteza.", scope: "video" } } }),
      } }] });
      await write({}, "tool_calls");
    } else {
      await write({ content: continuation ? "La propuesta está preparada." : "**Dal banco al forno** está listo." });
      await stream.sleep(950);
      await write({ content: continuation ? " Puedes confirmarla desde el chat." : "\n\nLa revisión final pasó QA.\n\n```text\nfinal_ready\n```" }, "stop");
    }
    await stream.writeSSE({ data: "[DONE]" });
  });
});

server.route("/", createApp({
  repo: new MemoryRepo(), verifyUser: async () => null, webOrigin: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3105",
  chat: minimaxChat({ apiKey: "e2e-mock-placeholder", baseURL: new URL("/minimax-mock", base).href,
    env: { MOS_CHAT_ANON_PER_HOUR: "2" } }),
  onboardingResearch: minimaxOnboardingResearch({
    apiKey: "e2e-mock-placeholder",
    baseURL: new URL("/minimax-mock", base).href,
    allowPrivateHosts: true,
    env: { MOS_CHAT_ANON_PER_HOUR: "20" },
  }),
}));

serve({ fetch: server.fetch, hostname: base.hostname, port });
