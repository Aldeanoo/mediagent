import { normalizeSocialLink, type SocialLinkKey } from "@mos/schemas";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { readBody, type AppContext } from "./app.ts";
import type { Actor } from "./auth.ts";
import { abusiveInput, chatLimits, clientIp, createChatLimiter } from "./chat-limits.ts";
import { ApiFailure, invalid } from "./errors.ts";
import {
  extractStructuredPageData,
  fetchPublicPage,
  isGoogleBusinessUrl,
  parseGoogleMapsUrl,
  type ExtractedPageData,
} from "./onboarding-extractor.ts";
import {
  buildDemoFondaDeMarioResult,
  createEmptyProfile,
  emptyField,
  FieldConfidence,
  OnboardingResearchBody,
  onboardingResearchPath,
  OnboardingResearchResult,
  type FieldSuggestion,
  type OnboardingProgressEvent,
  type ResearchCandidate,
  type ResearchedProfile,
  type ResearchSource,
} from "./onboarding-research-schema.ts";
import {
  searchWithDuckDuckGoHtml,
  searchWithMinimaxWebSearch,
  selectTopUrlsToFetch,
  type WebSearchHit,
} from "./onboarding-search.ts";

export { onboardingResearchPath };

const DEFAULT_MODEL = "MiniMax-M4";
// Leave time for the terminal SSE event before Vercel's 120-second limit.
const RESEARCH_TIMEOUT_MS = 110_000;
const DEFAULT_BASE_URL = "https://api.minimax.io/v1";

const IntentExtractionSchema = z.object({
  businessName: z.string().trim().max(180).nullable().optional(),
  sector: z.string().trim().max(160).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  country: z.string().trim().max(120).nullable().optional(),
  searchQuery: z.string().trim().max(220).nullable().optional(),
  userFacts: z.unknown().optional(),
});

const RawFieldSuggestion = z.object({
  value: z.unknown().optional(),
  confidence: z.string().nullable().optional(),
  sourceUrl: z.string().nullable().optional(),
  sourceLabel: z.string().nullable().optional(),
}).nullable().optional();

const RawSynthesisSchema = z.object({
  status: z.enum(["ready", "needs_disambiguation", "not_found"]).default("ready"),
  querySummary: z.string().max(300).optional(),
  candidates: z.array(z.object({
    id: z.string().optional(),
    name: z.string().min(1).max(180),
    city: z.string().max(120).nullable().optional(),
    address: z.string().max(240).nullable().optional(),
    sector: z.string().max(120).nullable().optional(),
    url: z.string().nullable().optional(),
    snippet: z.string().max(400).nullable().optional(),
  })).max(8).optional(),
  profile: z.record(z.string(), RawFieldSuggestion).optional(),
  warnings: z.array(z.string().max(300)).max(10).optional(),
});

export interface OnboardingResearchConfig {
  apiKey?: string;
  baseURL?: string;
  model?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  allowPrivateHosts?: boolean;
  now?: () => number;
}

function stripJsonFences(raw: string): string {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = withoutThink.indexOf("{");
  const lastBrace = withoutThink.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return withoutThink.slice(firstBrace, lastBrace + 1);
  }
  return withoutThink;
}

function redactSecret(text: string, secret?: string): string {
  return secret ? text.replaceAll(secret, "[redactado]") : text;
}

async function callMinimaxJson<T>(params: {
  apiKey: string;
  baseURL: string;
  model: string;
  system: string;
  userPrompt: string;
  maxTokens: number;
  schema: z.ZodType<T>;
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
}): Promise<T> {
  const url = params.baseURL.replace(/\/+$/, "") + "/chat/completions";
  const timeout = AbortSignal.timeout(35_000);
  const signal = params.signal ? AbortSignal.any([params.signal, timeout]) : timeout;
  const response = await params.fetchImpl(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify({
      model: params.model,
      max_completion_tokens: Math.max(params.maxTokens, 1024),
      temperature: 0.1,
      reasoning_effort: "low",
      reasoning_split: true,
      messages: [
        { role: "system", content: params.system },
        { role: "user", content: params.userPrompt },
      ],
    }),
    signal,
  });

  if (!response.ok) {
    throw new ApiFailure(503, "minimax_error", "MiniMax no pudo completar la investigación. Inténtalo de nuevo.");
  }

  const data = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content || typeof content !== "string") {
    throw new ApiFailure(503, "minimax_empty", "MiniMax devolvió una respuesta vacía.");
  }
  const cleaned = stripJsonFences(content);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new ApiFailure(503, "minimax_invalid_json", "MiniMax devolvió una respuesta con formato no válido.");
  }
  return params.schema.parse(parsed);
}

function normalizeConfidence(raw: unknown): "high" | "medium" | "low" {
  if (typeof raw === "string") {
    const lower = raw.trim().toLowerCase();
    if (lower === "high" || lower === "alta") return "high";
    if (lower === "medium" || lower === "media") return "medium";
    if (lower === "low" || lower === "baja") return "low";
  }
  return "medium";
}

function resolveVerifiedSourceUrl(raw: unknown, allowedUrls: Set<string>): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (allowedUrls.has(trimmed)) return trimmed;
  const parsed = URL.parse(trimmed);
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) return null;
  // Allow exact origin+path match against collected evidence URLs
  for (const allowed of allowedUrls) {
    const allowedParsed = URL.parse(allowed);
    if (allowedParsed && allowedParsed.origin === parsed.origin && allowedParsed.pathname === parsed.pathname) {
      return allowed;
    }
  }
  return null;
}

function sanitizeStringField(
  raw: z.output<typeof RawFieldSuggestion>,
  allowedUrls: Set<string>,
  maxLen: number,
): FieldSuggestion<string> {
  if (!raw || typeof raw.value !== "string") return emptyField();
  const value = raw.value.trim().slice(0, maxLen);
  if (!value) return emptyField();
  const sourceUrl = resolveVerifiedSourceUrl(raw.sourceUrl, allowedUrls);
  let confidence = normalizeConfidence(raw.confidence);
  // Downgrade high confidence if a URL was claimed but not in evidence
  if (raw.sourceUrl && !sourceUrl && confidence === "high") confidence = "medium";
  const sourceLabel = typeof raw.sourceLabel === "string" && raw.sourceLabel.trim()
    ? raw.sourceLabel.trim().slice(0, 160)
    : sourceUrl
      ? URL.parse(sourceUrl)?.hostname.replace(/^www\./, "") ?? "Fuente pública"
      : "Tu descripción";
  return { value, confidence, sourceUrl, sourceLabel };
}

function sanitizeStringListField(
  raw: z.output<typeof RawFieldSuggestion>,
  allowedUrls: Set<string>,
  maxItems = 20,
): FieldSuggestion<string[]> {
  if (!raw) return emptyField();
  const arr = Array.isArray(raw.value)
    ? raw.value.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean)
    : typeof raw.value === "string" && raw.value.trim()
      ? raw.value.split(/[,;\n]+/).map((v) => v.trim()).filter(Boolean)
      : [];
  const unique = Array.from(new Set(arr)).slice(0, maxItems).map((s) => s.slice(0, 200));
  if (!unique.length) return emptyField();
  const sourceUrl = resolveVerifiedSourceUrl(raw.sourceUrl, allowedUrls);
  const confidence = normalizeConfidence(raw.confidence);
  const sourceLabel = typeof raw.sourceLabel === "string" && raw.sourceLabel.trim()
    ? raw.sourceLabel.trim().slice(0, 160)
    : sourceUrl
      ? URL.parse(sourceUrl)?.hostname.replace(/^www\./, "") ?? "Fuente pública"
      : "Tu descripción";
  return { value: unique, confidence, sourceUrl, sourceLabel };
}

function sanitizeSocialField(
  network: SocialLinkKey,
  raw: z.output<typeof RawFieldSuggestion>,
  allowedUrls: Set<string>,
): FieldSuggestion<string> {
  const base = sanitizeStringField(raw, allowedUrls, 300);
  if (!base.value) return emptyField();
  const normalized = normalizeSocialLink(network, base.value);
  if (!normalized) return emptyField();
  return { ...base, value: normalized };
}

function sanitizeColorListField(
  raw: z.output<typeof RawFieldSuggestion>,
  allowedUrls: Set<string>,
): FieldSuggestion<string[]> {
  const base = sanitizeStringListField(raw, allowedUrls, 6);
  if (!base.value) return emptyField();
  const valid = base.value
    .map((c) => c.trim().toUpperCase())
    .filter((c) => /^#[0-9A-F]{6}$/.test(c));
  if (!valid.length) return emptyField();
  return { ...base, value: Array.from(new Set(valid)) };
}

function mergeDeterministicFallbacks(
  profile: ResearchedProfile,
  pages: ExtractedPageData[],
  userUrls: Partial<Record<SocialLinkKey, string>>,
): ResearchedProfile {
  const next: ResearchedProfile = { ...profile };

  const fillText = (
    key: "name" | "sector" | "description" | "address" | "city" | "region" | "country" | "phone" | "email" | "hours" | "website",
    value: string | undefined,
    sourceUrl: string,
    sourceLabel: string,
    confidence: "high" | "medium" = "high",
  ) => {
    if (next[key].value || !value?.trim()) return;
    next[key] = { value: value.trim(), confidence, sourceUrl, sourceLabel };
  };

  for (const page of pages) {
    const host = URL.parse(page.finalUrl)?.hostname.replace(/^www\./, "") ?? page.finalUrl;
    const hasJsonLd = page.jsonLdTypes.length > 0;
    const label = page.isGoogleBusiness
      ? "Perfil de Google Business"
      : hasJsonLd
        ? `${host} (JSON-LD)`
        : `${host} (metadatos)`;
    const conf: "high" | "medium" = hasJsonLd || page.isGoogleBusiness ? "high" : "medium";

    fillText("name", page.businessName ?? page.siteName, page.finalUrl, label, conf);
    fillText("sector", page.sector, page.finalUrl, label, conf);
    fillText("description", page.description, page.finalUrl, label, conf);
    fillText("address", page.address, page.finalUrl, label, conf);
    fillText("city", page.city, page.finalUrl, label, conf);
    fillText("region", page.region, page.finalUrl, label, conf);
    fillText("country", page.country, page.finalUrl, label, conf);
    fillText("phone", page.phone, page.finalUrl, label, conf);
    fillText("email", page.email, page.finalUrl, label, conf);
    fillText("hours", page.hours, page.finalUrl, label, conf);
    if (page.website) {
      const normalized = normalizeSocialLink("website", page.website);
      if (normalized) fillText("website", normalized, page.finalUrl, label, conf);
    }

    if (!next.servicesOrProducts.value && page.servicesOrProducts.length > 0) {
      next.servicesOrProducts = {
        value: page.servicesOrProducts.slice(0, 15),
        confidence: conf,
        sourceUrl: page.finalUrl,
        sourceLabel: label,
      };
    }

    const isOwnPage = page.isGoogleBusiness
      || Object.values(userUrls).some((u) => {
        const a = URL.parse(u ?? "");
        const b = URL.parse(page.finalUrl);
        return Boolean(a && b && a.hostname.replace(/^www\./, "") === b.hostname.replace(/^www\./, ""));
      })
      || (next.website.value
        ? URL.parse(next.website.value)?.hostname.replace(/^www\./, "") === host
        : pages.length === 1);

    if (isOwnPage && !next.brandColors.value && page.colors.length > 0) {
      next.brandColors = {
        value: page.colors.slice(0, 5),
        confidence: "medium",
        sourceUrl: page.finalUrl,
        sourceLabel: `${host} (CSS / theme-color)`,
      };
    }

    if (!next.contentLanguage.value && page.lang) {
      const langCode = page.lang.slice(0, 2).toLowerCase();
      if (["es", "en", "it", "fr", "pt", "ca"].includes(langCode)) {
        next.contentLanguage = {
          value: langCode,
          confidence: "medium",
          sourceUrl: page.finalUrl,
          sourceLabel: label,
        };
      }
    }

    if (isOwnPage) {
      const socialKeys: SocialLinkKey[] = ["googleBusiness", "instagram", "tiktok", "facebook", "youtube", "x", "linkedin"];
      for (const sk of socialKeys) {
        const found = page.socialLinks[sk];
        if (!next[sk].value && found) {
          next[sk] = { value: found, confidence: conf, sourceUrl: page.finalUrl, sourceLabel: label };
        }
      }
    }
  }

  // Always preserve user-pasted normalized URLs if not already filled
  const userSocialKeys: SocialLinkKey[] = ["website", "googleBusiness", "instagram", "tiktok", "facebook"];
  for (const sk of userSocialKeys) {
    const pasted = userUrls[sk];
    if (!next[sk].value && pasted) {
      next[sk] = {
        value: pasted,
        confidence: "high",
        sourceUrl: pasted,
        sourceLabel: "Enlace indicado por ti",
      };
    }
  }

  return next;
}

export function buildVerifiedProfile(
  rawProfile: Record<string, z.output<typeof RawFieldSuggestion>> | undefined,
  allowedUrls: Set<string>,
  pages: ExtractedPageData[],
  userUrls: Partial<Record<SocialLinkKey, string>>,
): ResearchedProfile {
  const empty = createEmptyProfile();
  if (!rawProfile) return mergeDeterministicFallbacks(empty, pages, userUrls);

  const profile: ResearchedProfile = {
    name: sanitizeStringField(rawProfile.name, allowedUrls, 300),
    sector: sanitizeStringField(rawProfile.sector, allowedUrls, 300),
    description: sanitizeStringField(rawProfile.description, allowedUrls, 1500),
    valueProposition: sanitizeStringField(rawProfile.valueProposition, allowedUrls, 1500),
    servicesOrProducts: sanitizeStringListField(rawProfile.servicesOrProducts, allowedUrls, 20),
    audience: sanitizeStringField(rawProfile.audience, allowedUrls, 1500),
    address: sanitizeStringField(rawProfile.address, allowedUrls, 300),
    city: sanitizeStringField(rawProfile.city, allowedUrls, 300),
    region: sanitizeStringField(rawProfile.region, allowedUrls, 300),
    country: sanitizeStringField(rawProfile.country, allowedUrls, 300),
    phone: sanitizeStringField(rawProfile.phone, allowedUrls, 300),
    email: sanitizeStringField(rawProfile.email, allowedUrls, 300),
    hours: sanitizeStringField(rawProfile.hours, allowedUrls, 1500),
    website: sanitizeSocialField("website", rawProfile.website, allowedUrls),
    googleBusiness: sanitizeSocialField("googleBusiness", rawProfile.googleBusiness, allowedUrls),
    instagram: sanitizeSocialField("instagram", rawProfile.instagram, allowedUrls),
    tiktok: sanitizeSocialField("tiktok", rawProfile.tiktok, allowedUrls),
    facebook: sanitizeSocialField("facebook", rawProfile.facebook, allowedUrls),
    youtube: sanitizeSocialField("youtube", rawProfile.youtube, allowedUrls),
    x: sanitizeSocialField("x", rawProfile.x, allowedUrls),
    linkedin: sanitizeSocialField("linkedin", rawProfile.linkedin, allowedUrls),
    brandTone: sanitizeStringField(rawProfile.brandTone, allowedUrls, 1500),
    brandColors: sanitizeColorListField(rawProfile.brandColors, allowedUrls),
    contentLanguage: sanitizeStringField(rawProfile.contentLanguage, allowedUrls, 16),
    suggestedGoals: sanitizeStringListField(rawProfile.suggestedGoals, allowedUrls, 8),
  };

  return mergeDeterministicFallbacks(profile, pages, userUrls);
}

function summarizePageForPrompt(page: ExtractedPageData) {
  return {
    url: page.finalUrl,
    isGoogleBusiness: page.isGoogleBusiness,
    title: page.title,
    lang: page.lang,
    jsonLdTypes: page.jsonLdTypes,
    businessName: page.businessName,
    siteName: page.siteName,
    sector: page.sector,
    description: page.description,
    address: page.address,
    city: page.city,
    region: page.region,
    country: page.country,
    phone: page.phone,
    email: page.email,
    hours: page.hours,
    website: page.website,
    priceRange: page.priceRange,
    cuisine: page.cuisine,
    servicesOrProducts: page.servicesOrProducts,
    socialLinks: page.socialLinks,
    colors: page.colors,
    plainTextExcerpt: page.plainTextExcerpt.slice(0, 3_500),
  };
}

export function minimaxOnboardingResearch(config: OnboardingResearchConfig = {}) {
  const env = config.env ?? process.env;
  const limits = chatLimits(env);
  const allow = createChatLimiter(limits, config.now);
  const secret = config.apiKey?.trim();
  const baseURL = config.baseURL?.trim() || DEFAULT_BASE_URL;
  const model = config.model?.trim() || DEFAULT_MODEL;
  const fetchImpl = config.fetchImpl ?? fetch;
  const allowPrivateHosts = config.allowPrivateHosts ?? false;

  return async (c: AppContext) => {
    const body = await readBody(c, OnboardingResearchBody);

    // Input size & abuse checks
    const allText = [
      body.description ?? "",
      body.city ?? "",
      body.googleBusinessUrl ?? "",
      body.websiteUrl ?? "",
      body.instagramUrl ?? "",
      body.tiktokUrl ?? "",
      body.facebookUrl ?? "",
      body.selectedCandidate?.name ?? "",
    ].join("\n");

    if (allText.length > limits.input + 2000) {
      throw invalid("El texto o los enlaces enviados superan el tamaño permitido.");
    }
    if (abusiveInput(allText) || (secret && allText.includes(secret))) {
      throw invalid("La solicitud contiene texto repetitivo o no permitido.");
    }

    // Respect assistant open-trial & account rate limits
    const actor: Actor | undefined = c.get("actor");
    const principal = actor?.kind === "user" ? actor.userId : actor?.deviceId;
    const retry = allow(clientIp(c, limits.trustedHeader), principal);
    if (retry) {
      const minutes = Math.ceil(retry / 60);
      return c.json({
        error: {
          code: "onboarding_rate_limited",
          message: `Has alcanzado el límite temporal de investigaciones con IA. Inténtalo de nuevo en ${minutes} min.`,
        },
      }, 429, { "Retry-After": String(retry) });
    }

    // Explicit demo mode: clearly marked fictional example, never requires MINIMAX_API_KEY
    if (body.demo) {
      return streamSSE(c, async (stream) => {
        const sendProgress = (event: OnboardingProgressEvent) =>
          stream.writeSSE({ event: "progress", data: JSON.stringify(event) });
        await sendProgress({ step: "extracting_intent", label: "Preparando ejemplo ficticio…", detail: "La Fonda de Mario · Madrid", progress: 25 });
        await sendProgress({ step: "searching_web", label: "Simulando fuentes de demostración…", detail: "Sin llamadas externas ni guardado", progress: 65 });
        await sendProgress({ step: "verifying", label: "Verificando ficha de ejemplo…", progress: 95 });
        const demoResult = buildDemoFondaDeMarioResult();
        await stream.writeSSE({ event: "result", data: JSON.stringify(demoResult) });
      });
    }

    if (!secret) {
      throw new ApiFailure(
        503,
        "minimax_unavailable",
        "La clave MINIMAX_API_KEY no está configurada en el servidor. Puedes probar el ejemplo «La Fonda de Mario» o rellenar el formulario manualmente.",
      );
    }

    const startedAt = Date.now();
    c.header("Cache-Control", "no-store");
    c.header("X-Accel-Buffering", "no");

    return streamSSE(c, async (stream) => {
      const deadline = AbortSignal.timeout(RESEARCH_TIMEOUT_MS);
      const disconnected = new AbortController();
      stream.onAbort(() => disconnected.abort());
      const signal = AbortSignal.any([deadline, disconnected.signal, c.req.raw.signal]);
      const sendProgress = (event: OnboardingProgressEvent) => {
        signal.throwIfAborted();
        return stream.writeSSE({ event: "progress", data: JSON.stringify(event) });
      };
      const sendSource = (source: ResearchSource) => {
        signal.throwIfAborted();
        return stream.writeSSE({ event: "source", data: JSON.stringify(source) });
      };

      const investigate = async () => {
        const warnings: string[] = [];
        const sources: ResearchSource[] = [];
        const fetchedPages: ExtractedPageData[] = [];
        const fetchedUrls = new Set<string>();
        const allowedUrls = new Set<string>();

        // Normalize optional user-provided URLs
        const userUrls: Partial<Record<SocialLinkKey, string>> = {};
        const urlInputs: Array<[SocialLinkKey, string | undefined, ResearchSource["kind"]]> = [
          ["googleBusiness", body.googleBusinessUrl, "google_business"],
          ["website", body.websiteUrl, "website"],
          ["instagram", body.instagramUrl, "social"],
          ["tiktok", body.tiktokUrl, "social"],
          ["facebook", body.facebookUrl, "social"],
        ];
        const urlsToFetch: Array<{ url: string; kind: ResearchSource["kind"] }> = [];

        for (const [network, raw, kind] of urlInputs) {
          if (!raw?.trim()) continue;
          const normalized = normalizeSocialLink(network, raw);
          if (!normalized) {
            warnings.push(`El enlace de ${network} no tenía un formato válido y se omitió.`);
            continue;
          }
          userUrls[network] = normalized;
          allowedUrls.add(normalized);
          urlsToFetch.push({ url: normalized, kind });
        }

        if (body.selectedCandidate?.url) {
          const normalized = normalizeSocialLink("website", body.selectedCandidate.url);
          if (normalized) {
            allowedUrls.add(normalized);
            if (!urlsToFetch.some((u) => u.url === normalized)) {
              urlsToFetch.push({ url: normalized, kind: isGoogleBusinessUrl(normalized) ? "google_business" : "website" });
            }
          }
        }

        // STEP 1: Extract intent with MiniMax-M4
        await sendProgress({
          step: "extracting_intent",
          label: "Analizando tu descripción con MiniMax M4…",
          detail: body.selectedCandidate ? `Candidato elegido: ${body.selectedCandidate.name}` : undefined,
          progress: 12,
        });

        const googleUrlHint = userUrls.googleBusiness ? parseGoogleMapsUrl(userUrls.googleBusiness) : {};
        let intent: z.output<typeof IntentExtractionSchema> = {
          businessName: body.selectedCandidate?.name ?? googleUrlHint.placeName ?? null,
          sector: body.selectedCandidate?.sector ?? null,
          city: body.selectedCandidate?.city ?? body.city ?? null,
          country: null,
          searchQuery: null,
        };

        if (body.description && body.description.length >= 3) {
          try {
            const extracted = await callMinimaxJson({
              apiKey: secret,
              baseURL,
              model,
              maxTokens: 512,
              fetchImpl,
              signal,
              schema: IntentExtractionSchema,
              system: [
                "Extrae en JSON estricto la intención del usuario para investigar su negocio.",
                "Devuelve SOLO un JSON con: businessName (string|null), sector (string|null), city (string|null), country (string|null), searchQuery (string|null, consulta concisa para buscar el negocio), userFacts (objeto plano con hechos que el propio usuario haya dado explícitamente).",
                "Nunca inventes datos que el usuario no haya mencionado.",
              ].join(" "),
              userPrompt: JSON.stringify({
                description: body.description,
                city: body.city ?? null,
                selectedCandidate: body.selectedCandidate ?? null,
                googleMapsPlaceHint: googleUrlHint.placeName ?? null,
                urlsProvided: userUrls,
              }),
            });
            intent = {
              businessName: body.selectedCandidate?.name ?? extracted.businessName ?? intent.businessName,
              sector: body.selectedCandidate?.sector ?? extracted.sector ?? intent.sector,
              city: body.selectedCandidate?.city ?? body.city ?? extracted.city ?? intent.city,
              country: extracted.country ?? null,
              searchQuery: extracted.searchQuery ?? null,
              userFacts: extracted.userFacts,
            };
          } catch {
            // Non-fatal: continue with direct heuristic query from description + city
            warnings.push("No se pudo extraer la intención previa; se continuó con búsqueda directa.");
          }
        }

        // STEP 2: Fetch & parse user-provided URLs (respecting robots.txt + timeout)
        if (urlsToFetch.length > 0) {
          await sendProgress({
            step: "fetching_urls",
            label: "Leyendo los enlaces que nos diste…",
            detail: `${urlsToFetch.length} enlace${urlsToFetch.length === 1 ? "" : "s"} público${urlsToFetch.length === 1 ? "" : "s"}`,
            progress: 28,
          });

          for (const target of urlsToFetch.slice(0, 4)) {
            if (fetchedUrls.has(target.url)) continue;
            fetchedUrls.add(target.url);

            const fetched = await fetchPublicPage(target.url, { fetchImpl, allowPrivateHosts, signal });
            allowedUrls.add(fetched.finalUrl);
            fetchedUrls.add(fetched.finalUrl);

            if (fetched.status === "ok" && fetched.html) {
              const extracted = extractStructuredPageData(fetched.html, target.url, fetched.finalUrl);
              fetchedPages.push(extracted);

              // If Google Maps short URL resolved to a place name, update intent!
              if (extracted.isGoogleBusiness && extracted.businessName && !intent.businessName) {
                intent.businessName = extracted.businessName;
              }
              if (extracted.city && !intent.city) intent.city = extracted.city;

              const src: ResearchSource = {
                url: fetched.finalUrl,
                kind: target.kind,
                status: "ok",
                title: extracted.businessName ?? extracted.title,
                extractedFields: extracted.extractedFields,
              };
              sources.push(src);
              await sendSource(src);
            } else {
              // Still extract place name from final Google Maps redirect URL even if page errored
              if (target.kind === "google_business") {
                const resolvedHint = parseGoogleMapsUrl(fetched.finalUrl);
                if (resolvedHint.placeName && !intent.businessName) intent.businessName = resolvedHint.placeName;
              }
              const src: ResearchSource = {
                url: fetched.finalUrl,
                kind: target.kind,
                status: fetched.status,
                extractedFields: [],
              };
              sources.push(src);
              await sendSource(src);
              if (fetched.status === "blocked_robots") {
                warnings.push(`robots.txt bloqueó la lectura directa de ${URL.parse(target.url)?.hostname ?? target.url}.`);
              } else if (fetched.status === "timeout") {
                warnings.push(`Tiempo de espera agotado al leer ${URL.parse(target.url)?.hostname ?? target.url}.`);
              }
            }
          }
        }

        // STEP 3: Public web search (MiniMax native web_search -> DuckDuckGo HTML fallback)
        const queryParts = [
          intent.searchQuery
            || [intent.businessName, intent.sector, intent.city, intent.country].filter(Boolean).join(" ")
            || body.description?.slice(0, 120),
        ].filter(Boolean);
        const searchQuery = queryParts.join(" ").trim();
        const hasGoogleBusiness = Boolean(userUrls.googleBusiness);
        const alreadyHasRichWebsite = fetchedPages.some(
          (p) => !p.isGoogleBusiness && p.extractedFields.length >= 5,
        );
        const shouldSearchWeb = Boolean(
          searchQuery && (!alreadyHasRichWebsite || hasGoogleBusiness || !userUrls.website),
        );

        let searchMethod: OnboardingResearchResult["searchMethod"] = urlsToFetch.length > 0 ? "urls_only" : "none";
        let searchHits: WebSearchHit[] = [];
        let minimaxSearchSummary: string | undefined;

        if (shouldSearchWeb) {
          await sendProgress({
            step: "searching_web",
            label: "Buscando información pública del negocio…",
            detail: searchQuery.slice(0, 90),
            progress: 48,
          });

          const enrichedQuery = hasGoogleBusiness
            ? `${searchQuery} horario teléfono dirección web oficial carta servicios redes sociales`
            : `${searchQuery} web oficial dirección teléfono horario`;

          const nativeSearch = await searchWithMinimaxWebSearch(enrichedQuery, {
            apiKey: secret,
            baseURL,
            model,
            fetchImpl,
            signal,
          });
          signal.throwIfAborted();

          if (nativeSearch && nativeSearch.hits.length > 0) {
            searchMethod = "minimax_web_search";
            searchHits = nativeSearch.hits;
            minimaxSearchSummary = nativeSearch.summaryText;
          } else {
            const ddgHits = await searchWithDuckDuckGoHtml(searchQuery, { fetchImpl, signal });
            if (ddgHits.length > 0) {
              searchMethod = "duckduckgo_html";
              searchHits = ddgHits;
            } else if (nativeSearch?.summaryText) {
              searchMethod = "minimax_web_search";
              minimaxSearchSummary = nativeSearch.summaryText;
            }
          }

          for (const hit of searchHits) {
            allowedUrls.add(hit.url);
          }

          // STEP 4: Fetch top discovered official URLs (respecting robots.txt + timeout)
          const discoveredWebsiteUrls: string[] = [];
          for (const page of fetchedPages) {
            if (page.isGoogleBusiness && page.website && !fetchedUrls.has(page.website)) {
              discoveredWebsiteUrls.push(page.website);
            }
          }
          const topFromSearch = selectTopUrlsToFetch(searchHits, fetchedUrls, 2);
          const extraUrls = Array.from(new Set([...discoveredWebsiteUrls, ...topFromSearch])).slice(0, 2);

          if (extraUrls.length > 0) {
            await sendProgress({
              step: "fetching_sources",
              label: "Extrayendo datos estructurados de fuentes públicas…",
              detail: extraUrls.map((u) => URL.parse(u)?.hostname?.replace(/^www\./, "") ?? u).join(" · "),
              progress: 68,
            });

            for (const url of extraUrls) {
              if (fetchedUrls.has(url)) continue;
              fetchedUrls.add(url);
              const fetched = await fetchPublicPage(url, { fetchImpl, allowPrivateHosts, signal });
              allowedUrls.add(fetched.finalUrl);
              fetchedUrls.add(fetched.finalUrl);

              if (fetched.status === "ok" && fetched.html) {
                const extracted = extractStructuredPageData(fetched.html, url, fetched.finalUrl);
                fetchedPages.push(extracted);
                const src: ResearchSource = {
                  url: fetched.finalUrl,
                  kind: "search",
                  status: "ok",
                  title: extracted.businessName ?? extracted.title,
                  extractedFields: extracted.extractedFields,
                };
                sources.push(src);
                await sendSource(src);
              } else {
                const src: ResearchSource = {
                  url: fetched.finalUrl,
                  kind: "search",
                  status: fetched.status,
                  extractedFields: [],
                };
                sources.push(src);
                await sendSource(src);
              }
            }
          }
        }

        // STEP 5: Synthesize profile with MiniMax-M4 (anti-hallucination + disambiguation)
        await sendProgress({
          step: "synthesizing",
          label: "MiniMax M4 está verificando y completando la ficha…",
          detail: `${fetchedPages.length} página${fetchedPages.length === 1 ? "" : "s"} analizada${fetchedPages.length === 1 ? "" : "s"} · ${searchHits.length} resultado${searchHits.length === 1 ? "" : "s"} web`,
          progress: 84,
        });

        const canDisambiguate = !body.selectedCandidate
          && !body.skipDisambiguation
          && !userUrls.website
          && !userUrls.googleBusiness;

        const synthesisSystem = [
          "Eres el motor de investigación de onboarding de Marketing OS. Responde en español y devuelve ÚNICAMENTE un objeto JSON válido.",
          "REGLAS ESTRICTAS CONTRA INVENCIONES:",
          "1. Usa SOLO información presente en las evidencias proporcionadas (páginas descargadas, resultados de búsqueda web y texto del usuario). NUNCA inventes teléfonos, direcciones, correos, horarios, redes ni precios.",
          "2. Si un campo no aparece con evidencia suficiente, pon value: null, confidence: null, sourceUrl: null, sourceLabel: null.",
          "3. Para campos editoriales sugeridos (brandTone, audience, valueProposition, suggestedGoals) puedes proponer un borrador basado en las evidencias reales del negocio marcando confidence: 'medium' o 'low' y sourceLabel indicando 'Sugerido por IA según la web' o 'Sugerido según tu descripción'.",
          "4. Cada campo con valor debe tener: { value, confidence: 'high'|'medium'|'low', sourceUrl: string|null (DEBE ser una URL exacta de las evidencias, nunca inventada), sourceLabel: string }.",
          "   - confidence 'high': dato explícito en JSON-LD, web oficial, Google Business o texto del usuario.",
          "   - confidence 'medium': dato de metadatos OG, directorio/búsqueda web o sugerencia editorial bien fundamentada.",
          "   - confidence 'low': dato parcial o inferido que necesita revisión.",
          canDisambiguate
            ? "5. HOMÓNIMOS: Si en los resultados aparecen CLARAMENTE 2 o más negocios distintos con el mismo nombre (por ejemplo en distintas ciudades o sectores) y no queda claro cuál es el del usuario, devuelve status: 'needs_disambiguation' y rellena candidates con entre 2 y 5 opciones ({ id, name, city, address, sector, url, snippet }). Si solo hay un negocio claro o el usuario dio ciudad/sector suficiente, devuelve status: 'ready'."
            : "5. El negocio ya está identificado (el usuario dio un enlace o eligió candidato). Devuelve status: 'ready' (o 'not_found' solo si no hay ningún dato útil).",
          "6. Si el usuario dio un enlace de Google Business/Maps, extrae absolutamente todos los campos públicos disponibles (nombre, sector, descripción, dirección, ciudad, región, país, teléfono, correo, horarios, web, redes, carta/servicios, tono, público, propuesta de valor, colores).",
          "Esquema JSON exacto:",
          JSON.stringify({
            status: "ready | needs_disambiguation | not_found",
            querySummary: "Resumen corto de qué negocio se investigó",
            candidates: [{ id: "cand_1", name: "...", city: "...", address: "...", sector: "...", url: "https://...", snippet: "..." }],
            profile: {
              name: { value: "string|null", confidence: "high|medium|low|null", sourceUrl: "url|null", sourceLabel: "string|null" },
              sector: "...",
              description: "...",
              valueProposition: "...",
              servicesOrProducts: { value: ["string"], confidence: "...", sourceUrl: "...", sourceLabel: "..." },
              audience: "...",
              address: "...",
              city: "...",
              region: "...",
              country: "...",
              phone: "...",
              email: "...",
              hours: "...",
              website: "...",
              googleBusiness: "...",
              instagram: "...",
              tiktok: "...",
              facebook: "...",
              youtube: "...",
              x: "...",
              linkedin: "...",
              brandTone: "...",
              brandColors: { value: ["#RRGGBB"], confidence: "...", sourceUrl: "...", sourceLabel: "..." },
              contentLanguage: { value: "es|en|it|fr|pt|ca", confidence: "...", sourceUrl: "...", sourceLabel: "..." },
              suggestedGoals: { value: ["string"], confidence: "...", sourceUrl: "...", sourceLabel: "..." },
            },
            warnings: ["Aviso breve si faltó algún dato relevante"],
          }),
        ].join("\n");

        const evidencePayload = {
          userInput: {
            description: body.description ?? null,
            city: body.city ?? null,
            urls: userUrls,
            selectedCandidate: body.selectedCandidate ?? null,
          },
          extractedIntent: intent,
          fetchedPages: fetchedPages.map(summarizePageForPrompt),
          webSearchHits: searchHits.slice(0, 8),
          minimaxWebSearchSummary: minimaxSearchSummary ?? null,
        };

        const rawSynthesis = await callMinimaxJson({
          apiKey: secret,
          baseURL,
          model,
          maxTokens: Math.min(limits.output, 3072),
          fetchImpl,
          signal,
          schema: RawSynthesisSchema,
          system: synthesisSystem,
          userPrompt: JSON.stringify(evidencePayload),
        });

        // STEP 6: Deterministic verification & normalization
        await sendProgress({
          step: "verifying",
          label: "Verificando fuentes, enlaces y niveles de confianza…",
          progress: 96,
        });

        const verifiedProfile = buildVerifiedProfile(rawSynthesis.profile, allowedUrls, fetchedPages, userUrls);
        const verifiedCandidates: ResearchCandidate[] = (rawSynthesis.candidates ?? []).map((cand, index) => {
          const validUrl = cand.url ? resolveVerifiedSourceUrl(cand.url, allowedUrls) ?? undefined : undefined;
          return {
            id: cand.id?.trim() || `cand_${index + 1}`,
            name: cand.name.trim(),
            city: cand.city?.trim() || undefined,
            address: cand.address?.trim() || undefined,
            sector: cand.sector?.trim() || undefined,
            url: validUrl,
            snippet: cand.snippet?.trim() || undefined,
          };
        });

        let finalStatus = rawSynthesis.status;
        if (finalStatus === "needs_disambiguation" && (!canDisambiguate || verifiedCandidates.length < 2)) {
          finalStatus = "ready";
        }
        if (finalStatus === "ready" && !verifiedProfile.name.value && !verifiedProfile.description.value && !verifiedProfile.website.value) {
          finalStatus = "not_found";
        }

        const mergedWarnings = Array.from(new Set([...warnings, ...(rawSynthesis.warnings ?? [])])).slice(0, 10);
        const querySummary = rawSynthesis.querySummary?.trim()
          || [verifiedProfile.name.value ?? intent.businessName, verifiedProfile.city.value ?? intent.city].filter(Boolean).join(" · ")
          || searchQuery.slice(0, 160)
          || "Investigación de negocio";

        // Add search hit URLs as sources if not already listed (dedup ignoring trailing slash)
        const normalizeSourceKey = (u: string) => u.replace(/\/+$/, "").toLowerCase();
        const seenSourceKeys = new Set(sources.map((s) => normalizeSourceKey(s.url)));
        for (const hit of searchHits.slice(0, 6)) {
          const key = normalizeSourceKey(hit.url);
          if (!seenSourceKeys.has(key)) {
            seenSourceKeys.add(key);
            sources.push({
              url: hit.url,
              kind: "search",
              status: "ok",
              title: hit.title,
              extractedFields: [],
            });
          }
        }

        return OnboardingResearchResult.parse({
          status: finalStatus,
          isExample: false,
          model,
          searchMethod,
          elapsedMs: Math.max(0, Date.now() - startedAt),
          querySummary,
          candidates: finalStatus === "needs_disambiguation" ? verifiedCandidates : [],
          profile: verifiedProfile,
          sources: sources.slice(0, 16),
          warnings: mergedWarnings,
        });
      };

      let onAbort: (() => void) | undefined;
      try {
        signal.throwIfAborted();
        const cancellation = new Promise<never>((_, reject) => {
          onAbort = () => reject(signal.reason);
          signal.addEventListener("abort", onAbort, { once: true });
        });
        const result = await Promise.race([investigate(), cancellation]);
        const safeJson = redactSecret(JSON.stringify(result), secret);
        await stream.writeSSE({ event: "result", data: safeJson });
      } catch (err) {
        if (disconnected.signal.aborted || c.req.raw.signal.aborted) return;
        const failure = deadline.aborted || (err instanceof Error && err.name === "TimeoutError")
          ? new ApiFailure(503, "research_timeout", "La investigación tardó demasiado. Inténtalo otra vez o rellena el formulario manualmente.")
          : err;
        const message = failure instanceof ApiFailure
          ? failure.message
          : "No se pudo completar la investigación con IA. Puedes intentarlo otra vez o rellenar el formulario manualmente.";
        const code = failure instanceof ApiFailure ? failure.code : "research_failed";
        await stream.writeSSE({
          event: "error",
          data: redactSecret(JSON.stringify({ code, message }), secret),
        });
      } finally {
        if (onAbort) signal.removeEventListener("abort", onAbort);
      }
    });
  };
}

export { FieldConfidence };
