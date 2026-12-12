import { newId, SocialLinks, type Business, type StyleRule } from "@mos/schemas";
import { api, type CreateBusinessInput } from "@/lib/api";
import { getApiBaseUrl, isMockMode } from "@/lib/env";
import { PROFILE_GROUPS } from "@/lib/profile-requirements";
import { slugify } from "@/lib/utils";
import { NEVER_RULE_MAX_LENGTH, type RuleScope } from "./options";

export type FieldConfidence = "high" | "medium" | "low";

export interface FieldSuggestion<T> {
  value: T | null;
  confidence: FieldConfidence | null;
  sourceUrl: string | null;
  sourceLabel: string | null;
}

export interface ResearchedProfile {
  name: FieldSuggestion<string>;
  sector: FieldSuggestion<string>;
  description: FieldSuggestion<string>;
  valueProposition: FieldSuggestion<string>;
  servicesOrProducts: FieldSuggestion<string[]>;
  audience: FieldSuggestion<string>;
  address: FieldSuggestion<string>;
  city: FieldSuggestion<string>;
  region: FieldSuggestion<string>;
  country: FieldSuggestion<string>;
  phone: FieldSuggestion<string>;
  email: FieldSuggestion<string>;
  hours: FieldSuggestion<string>;
  website: FieldSuggestion<string>;
  googleBusiness: FieldSuggestion<string>;
  instagram: FieldSuggestion<string>;
  tiktok: FieldSuggestion<string>;
  facebook: FieldSuggestion<string>;
  youtube: FieldSuggestion<string>;
  x: FieldSuggestion<string>;
  linkedin: FieldSuggestion<string>;
  brandTone: FieldSuggestion<string>;
  brandColors: FieldSuggestion<string[]>;
  contentLanguage: FieldSuggestion<string>;
  suggestedGoals: FieldSuggestion<string[]>;
}

export interface ResearchCandidate {
  id: string;
  name: string;
  city?: string;
  address?: string;
  sector?: string;
  url?: string;
  snippet?: string;
}

export interface ResearchSource {
  url: string;
  kind: "website" | "google_business" | "social" | "search";
  status: "ok" | "blocked_robots" | "timeout" | "error";
  title?: string;
  extractedFields: string[];
}

export interface OnboardingResearchResult {
  status: "ready" | "needs_disambiguation" | "not_found";
  isExample: boolean;
  model: string;
  searchMethod: "minimax_web_search" | "duckduckgo_html" | "urls_only" | "demo" | "none";
  elapsedMs: number;
  querySummary: string;
  candidates: ResearchCandidate[];
  profile: ResearchedProfile;
  sources: ResearchSource[];
  warnings: string[];
  /** Optional lists of chips (requested in docs/requests/backend.md); older servers omit it. */
  suggestions?: {
    sectors?: string[];
    audiences?: string[];
    goals?: string[];
    tones?: string[];
  };
}

export interface OnboardingProgressEvent {
  step:
    | "extracting_intent"
    | "fetching_urls"
    | "searching_web"
    | "fetching_sources"
    | "synthesizing"
    | "verifying";
  label: string;
  detail?: string;
  progress: number;
}

export interface OnboardingResearchRequest {
  description?: string;
  city?: string;
  googleBusinessUrl?: string;
  websiteUrl?: string;
  instagramUrl?: string;
  tiktokUrl?: string;
  facebookUrl?: string;
  selectedCandidate?: {
    name: string;
    city?: string;
    address?: string;
    sector?: string;
    url?: string;
    snippet?: string;
  };
  skipDisambiguation?: boolean;
  demo?: boolean;
}

export interface VerifiedOnboardingDraft {
  isExample: boolean;
  name: string;
  sector: string;
  description: string;
  valueProposition: string;
  servicesOrProducts: string[];
  audience: string;
  address: string;
  city: string;
  region: string;
  country: string;
  phone: string;
  email: string;
  hours: string;
  website: string;
  googleBusiness: string;
  instagram: string;
  tiktok: string;
  facebook: string;
  youtube: string;
  x: string;
  linkedin: string;
  brandTone: string;
  brandColors: string[];
  contentLanguage: string;
  suggestedGoals: string[];
}

export class OnboardingResearchError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "OnboardingResearchError";
    this.status = status;
    this.code = code;
  }
}

export function profileToDraft(profile: ResearchedProfile, isExample: boolean): VerifiedOnboardingDraft {
  return {
    isExample,
    name: profile.name.value ?? "",
    sector: profile.sector.value ?? "",
    description: profile.description.value ?? "",
    valueProposition: profile.valueProposition.value ?? "",
    servicesOrProducts: profile.servicesOrProducts.value ?? [],
    audience: profile.audience.value ?? "",
    address: profile.address.value ?? "",
    city: profile.city.value ?? "",
    region: profile.region.value ?? "",
    country: profile.country.value ?? "",
    phone: profile.phone.value ?? "",
    email: profile.email.value ?? "",
    hours: profile.hours.value ?? "",
    website: profile.website.value ?? "",
    googleBusiness: profile.googleBusiness.value ?? "",
    instagram: profile.instagram.value ?? "",
    tiktok: profile.tiktok.value ?? "",
    facebook: profile.facebook.value ?? "",
    youtube: profile.youtube.value ?? "",
    x: profile.x.value ?? "",
    linkedin: profile.linkedin.value ?? "",
    brandTone: profile.brandTone.value ?? "",
    brandColors: profile.brandColors.value ?? [],
    contentLanguage: profile.contentLanguage.value && ["es", "it", "en", "fr", "pt", "ca"].includes(profile.contentLanguage.value)
      ? profile.contentLanguage.value
      : "es",
    suggestedGoals: profile.suggestedGoals.value ?? [],
  };
}

export function buildOfferingText(draft: Pick<VerifiedOnboardingDraft, "description" | "valueProposition" | "servicesOrProducts">): string {
  const parts: string[] = [];
  if (draft.description.trim()) parts.push(draft.description.trim());
  if (draft.valueProposition.trim() && draft.valueProposition.trim() !== draft.description.trim()) {
    parts.push(draft.valueProposition.trim());
  }
  if (!parts.length && draft.servicesOrProducts.length > 0) {
    parts.push(draft.servicesOrProducts.join(", "));
  }
  return parts.join(" ");
}

export type LinkRequestKey = "websiteUrl" | "instagramUrl" | "tiktokUrl" | "facebookUrl" | "googleBusinessUrl";

const LINK_HOSTS: ReadonlyArray<{ key: LinkRequestKey; test: (host: string, path: string) => boolean }> = [
  { key: "instagramUrl", test: (host) => host === "instagram.com" || host.endsWith(".instagram.com") },
  { key: "tiktokUrl", test: (host) => host === "tiktok.com" || host.endsWith(".tiktok.com") },
  { key: "facebookUrl", test: (host) => host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.com" },
  {
    key: "googleBusinessUrl",
    test: (host, path) =>
      host === "g.page" || host === "maps.app.goo.gl" || (host.includes("google.") && path.startsWith("/maps")),
  },
];

/**
 * One pasted link ("tu web o Instagram") → the research field it belongs to, by domain.
 * A bare `@user` is an Instagram handle; anything that is not a known network is the website.
 */
export function classifyLink(raw: string): { key: LinkRequestKey; url: string } | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^@[\w.]{1,30}$/.test(text)) return { key: "instagramUrl", url: `https://instagram.com/${text.slice(1)}` };
  const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  if (!parsed.hostname.includes(".")) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const match = LINK_HOSTS.find((entry) => entry.test(host, parsed.pathname));
  return { key: match?.key ?? "websiteUrl", url: parsed.toString() };
}

/** Where each chip list comes from: the AI profile today, `suggestions` of the endpoint when it ships. */
export interface FlowSuggestions {
  sectors: string[];
  audiences: string[];
  goals: string[];
  tones: string[];
  provenance: Partial<Record<"sector" | "audience" | "goals" | "tone", FieldSuggestion<unknown>>>;
}

export const NO_SUGGESTIONS: FlowSuggestions = { sectors: [], audiences: [], goals: [], tones: [], provenance: {} };

const CONTENT_LANGUAGES = ["es", "it", "en", "fr", "pt", "ca"];

/**
 * Turns a research result into the first draft and its chip lists. Everything the AI
 * proposes comes preselected, so the owner confirms or changes it; typed name and city win.
 */
export function applyResearch(
  draft: OnboardingFlowDraft,
  result: OnboardingResearchResult,
): { draft: OnboardingFlowDraft; suggestions: FlowSuggestions } {
  const p = profileToDraft(result.profile, result.isExample);
  const extra = result.suggestions;
  const unique = (...lists: Array<ReadonlyArray<string | undefined>>) =>
    [...new Set(lists.flat().map((item) => item?.trim()).filter((item): item is string => Boolean(item)))];
  const suggestions: FlowSuggestions = {
    sectors: unique([p.sector], extra?.sectors ?? []),
    audiences: unique([p.audience], extra?.audiences ?? []),
    goals: unique(p.suggestedGoals, extra?.goals ?? []),
    tones: unique([p.brandTone], extra?.tones ?? []),
    provenance: {
      sector: result.profile.sector,
      audience: result.profile.audience,
      goals: result.profile.suggestedGoals,
      tone: result.profile.brandTone,
    },
  };
  const keep = (typed: string, found: string) => typed.trim() || found;
  const next: OnboardingFlowDraft = {
    ...draft,
    isExample: draft.isExample || result.isExample,
    name: keep(draft.name, p.name),
    city: keep(draft.city, p.city),
    sector: p.sector,
    offering: buildOfferingText(p),
    contentLanguage: CONTENT_LANGUAGES.includes(p.contentLanguage) ? p.contentLanguage : "es",
    audience: p.audience ? [p.audience] : [],
    goals: p.suggestedGoals.slice(0, 3),
    tone: p.brandTone ? [p.brandTone] : [],
    socials: {
      instagram: keep(draft.socials.instagram, p.instagram),
      tiktok: keep(draft.socials.tiktok, p.tiktok),
      youtube: keep(draft.socials.youtube, p.youtube),
      facebook: keep(draft.socials.facebook, p.facebook),
      website: keep(draft.socials.website, p.website),
      x: keep(draft.socials.x, p.x),
      linkedin: keep(draft.socials.linkedin, p.linkedin),
      googleBusiness: keep(draft.socials.googleBusiness, p.googleBusiness),
    },
    extras: {
      region: p.region,
      country: p.country,
      address: p.address,
      phone: p.phone,
      email: p.email,
      hours: p.hours,
      brandColors: p.brandColors,
    },
  };
  return { draft: next, suggestions };
}

export interface NeverItem {
  text: string;
  /** null for text the owner typed: it can apply anywhere. */
  scope: RuleScope | null;
}

/** What the four onboarding screens collect, plus data the research brought that is not asked. */
export interface OnboardingFlowDraft {
  isExample: boolean;
  name: string;
  city: string;
  sector: string;
  offering: string;
  contentLanguage: string;
  audience: string[];
  goals: string[];
  tone: string[];
  socials: {
    instagram: string;
    tiktok: string;
    youtube: string;
    facebook: string;
    website: string;
    x: string;
    linkedin: string;
    googleBusiness: string;
  };
  /** null until the owner picks one: the question is mandatory. */
  dialogueLed: boolean | null;
  never: NeverItem[];
  /** Brought by the research: sent when present, never asked in the flow. */
  extras: {
    region: string;
    country: string;
    address: string;
    phone: string;
    email: string;
    hours: string;
    brandColors: string[];
  };
}

export const EMPTY_FLOW_SOCIALS: OnboardingFlowDraft["socials"] = {
  instagram: "",
  tiktok: "",
  youtube: "",
  facebook: "",
  website: "",
  x: "",
  linkedin: "",
  googleBusiness: "",
};

export const EMPTY_FLOW_EXTRAS: OnboardingFlowDraft["extras"] = {
  region: "",
  country: "",
  address: "",
  phone: "",
  email: "",
  hours: "",
  brandColors: [],
};

export function emptyFlowDraft(): OnboardingFlowDraft {
  return {
    isExample: false,
    name: "",
    city: "",
    sector: "",
    offering: "",
    contentLanguage: "es",
    audience: [],
    goals: [],
    tone: [],
    socials: { ...EMPTY_FLOW_SOCIALS },
    dialogueLed: null,
    never: [],
    extras: { ...EMPTY_FLOW_EXTRAS, brandColors: [] },
  };
}

type Channel = Business["channels"][number];

/** Social link → channel. The channels are derived from the links, never asked. */
function deriveChannels(links: SocialLinks): Channel[] {
  const channels: Channel[] = [];
  if (links.instagram) channels.push("instagram");
  if (links.tiktok) channels.push("tiktok");
  if (links.facebook) channels.push("facebook");
  if (links.youtube) channels.push("youtube");
  if (links.website) channels.push("website");
  if (links.googleBusiness) channels.push("google_business");
  return channels;
}

function joinChoices(values: readonly string[]): string {
  return values.map((value) => value.trim()).filter(Boolean).join(", ");
}

/** One rule from the "never" answers; the scope is shared by every pick or falls back to "all". */
function buildNeverRule(items: readonly NeverItem[]): { rule: StyleRule } | { error: string } | null {
  const clean = items.map((item) => ({ ...item, text: item.text.trim() })).filter((item) => item.text);
  if (clean.length === 0) return null;
  const text = `No quiero ver nunca: ${clean.map((item) => item.text).join("; ")}.`;
  if (text.length > NEVER_RULE_MAX_LENGTH) {
    return { error: `Lo que no quieres ver ocupa ${text.length} caracteres; el máximo es ${NEVER_RULE_MAX_LENGTH}.` };
  }
  const scopes = new Set(clean.map((item) => item.scope));
  const only = scopes.size === 1 ? [...scopes][0] : null;
  return {
    rule: {
      id: newId("rule"),
      text,
      scope: only ?? "all",
      source: { kind: "onboarding" },
      attachments: [],
      active: true,
      createdAt: new Date().toISOString(),
    },
  };
}

/** The one owner of the `POST /v1/businesses` payload the onboarding sends. */
export function buildCreateBusinessFromFlow(
  draft: OnboardingFlowDraft,
  mockMode: boolean,
): { payload: CreateBusinessInput } | { error: string } {
  const name = draft.name.trim();
  if (name.length < 2) return { error: "El nombre del negocio debe tener al menos 2 caracteres." };

  const goals = draft.goals.map((goal) => goal.trim()).filter(Boolean);
  if (goals.length < 1 || goals.length > 3) return { error: "Elige entre 1 y 3 objetivos." };
  if (draft.dialogueLed === null) return { error: "Indica si alguien habla a cámara en tus vídeos." };

  const parsedSocial = SocialLinks.safeParse(draft.socials);
  if (!parsedSocial.success) {
    return { error: parsedSocial.error.issues[0]?.message ?? "Revisa los enlaces de redes o sitio web antes de guardar." };
  }
  const socialLinks = parsedSocial.data;
  const channels = deriveChannels(socialLinks);

  const neverRule = buildNeverRule(draft.never);
  if (neverRule && "error" in neverRule) return { error: neverRule.error };

  const { extras } = draft;
  const colors = extras.brandColors.map((color) => color.trim().toUpperCase()).filter((color) => /^#[0-9A-F]{6}$/.test(color));
  const sector = draft.sector.trim();
  const offering = draft.offering.trim();
  const audience = joinChoices(draft.audience);
  const tone = joinChoices(draft.tone);

  // Questions left blank, plus every deferred group the research did not already fill.
  const pending: string[] = [];
  if (!sector) pending.push("sector");
  if (!offering) pending.push("offering");
  if (!audience) pending.push("audience");
  if (!tone) pending.push("brand.tone");
  if (!extras.phone.trim()) pending.push("contact.phone");
  if (!extras.email.trim()) pending.push("contact.email");
  if (!extras.hours.trim()) pending.push("contact.hours");
  if (!extras.address.trim()) pending.push("location.address");
  if (colors.length === 0) pending.push("brand.colors");
  pending.push("brand.fonts", "brand.logoPath");
  pending.push(...PROFILE_GROUPS.protagonists.pendingKeys);
  pending.push(...PROFILE_GROUPS.subtitles.pendingKeys);
  pending.push(...PROFILE_GROUPS["closing-card"].pendingKeys);
  pending.push(...PROFILE_GROUPS.music.pendingKeys);
  pending.push(...PROFILE_GROUPS["color-profile"].pendingKeys);
  if (channels.length === 0 && !socialLinks.x && !socialLinks.linkedin) pending.push(...PROFILE_GROUPS.socials.pendingKeys);

  const payload: CreateBusinessInput = {
    business: {
      slug: slugify(name),
      name,
      isExample: draft.isExample || mockMode,
      sector: sector || undefined,
      offering: offering || undefined,
      audience: audience || undefined,
      location: {
        city: draft.city.trim() || undefined,
        region: extras.region.trim() || undefined,
        country: extras.country.trim() || undefined,
        address: extras.address.trim() || undefined,
      },
      languages: { ui: "es", content: draft.contentLanguage || "es" },
      goals,
      channels,
      contact: {
        phone: extras.phone.trim() || undefined,
        email: extras.email.trim() || undefined,
        hours: extras.hours.trim() || undefined,
        social: {},
      },
      socialLinks,
      pending,
    },
    brand: { tone: tone || undefined, ...(colors.length > 0 ? { colors } : {}) },
    preferences: {
      editing: { dialogueLed: draft.dialogueLed },
      rules: neverRule ? [neverRule.rule] : [],
    },
  };
  return { payload };
}

export function buildLocalDemoResult(): OnboardingResearchResult {
  const demoSite = "https://lafondademario.example";
  const demoMaps = "https://maps.google.com/?q=La+Fonda+de+Mario+Madrid";
  const empty = { value: null, confidence: null, sourceUrl: null, sourceLabel: null } as const;

  return {
    status: "ready",
    isExample: true,
    model: "MiniMax-M4 (ejemplo local)",
    searchMethod: "demo",
    elapsedMs: 360,
    querySummary: "La Fonda de Mario · Restaurante en Madrid (ejemplo ficticio)",
    candidates: [],
    profile: {
      name: { value: "La Fonda de Mario", confidence: "high", sourceUrl: demoSite, sourceLabel: "Ejemplo ficticio · Web (JSON-LD)" },
      sector: { value: "Restaurante de cocina tradicional a la brasa", confidence: "high", sourceUrl: demoSite, sourceLabel: "Ejemplo ficticio · Web (JSON-LD)" },
      description: { value: "Casa de comidas familiar con parrilla de encina, guisos diarios de temporada y bodega de pequeños productores.", confidence: "high", sourceUrl: demoSite, sourceLabel: "Ejemplo ficticio · Web (JSON-LD)" },
      valueProposition: { value: "Cocina castellana de fuego lento con producto de mercado, pensada para comidas largas y cenas sin prisas.", confidence: "medium", sourceUrl: demoSite, sourceLabel: "Ejemplo ficticio · Sugerido por IA" },
      servicesOrProducts: {
        value: ["Menú diario de cuchara", "Carnes y verduras a la brasa de encina", "Arroz meloso de temporada", "Postres caseros del día", "Reservas para grupos"],
        confidence: "high",
        sourceUrl: demoSite,
        sourceLabel: "Ejemplo ficticio · Web (JSON-LD)",
      },
      audience: { value: "Vecinos del barrio, parejas entre semana y familias los fines de semana.", confidence: "medium", sourceUrl: demoSite, sourceLabel: "Ejemplo ficticio · Sugerido por IA" },
      address: { value: "Calle de las Acacias 24, 28005 Madrid", confidence: "high", sourceUrl: demoMaps, sourceLabel: "Ejemplo ficticio · Google Business" },
      city: { value: "Madrid", confidence: "high", sourceUrl: demoMaps, sourceLabel: "Ejemplo ficticio · Google Business" },
      region: { value: "Comunidad de Madrid", confidence: "high", sourceUrl: demoMaps, sourceLabel: "Ejemplo ficticio · Google Business" },
      country: { value: "España", confidence: "high", sourceUrl: demoMaps, sourceLabel: "Ejemplo ficticio · Google Business" },
      phone: { value: "+34 910 000 123", confidence: "high", sourceUrl: demoMaps, sourceLabel: "Ejemplo ficticio · Google Business" },
      email: { ...empty },
      hours: { value: "Mar–Dom 13:00–16:30 y 20:00–23:30 · Lunes cerrado", confidence: "high", sourceUrl: demoMaps, sourceLabel: "Ejemplo ficticio · Google Business" },
      website: { value: demoSite, confidence: "high", sourceUrl: demoSite, sourceLabel: "Ejemplo ficticio · Web (JSON-LD)" },
      googleBusiness: { value: demoMaps, confidence: "high", sourceUrl: demoMaps, sourceLabel: "Ejemplo ficticio · Google Business" },
      instagram: { value: "https://instagram.com/lafondademario", confidence: "medium", sourceUrl: demoSite, sourceLabel: "Ejemplo ficticio · Web (JSON-LD)" },
      tiktok: { ...empty },
      facebook: { ...empty },
      youtube: { ...empty },
      x: { ...empty },
      linkedin: { ...empty },
      brandTone: { value: "Cercano, cálido y honesto; lenguaje directo de taberna moderna sin artificios.", confidence: "medium", sourceUrl: demoSite, sourceLabel: "Ejemplo ficticio · Sugerido por IA" },
      brandColors: { value: ["#9E3321", "#3D5229"], confidence: "medium", sourceUrl: demoSite, sourceLabel: "Ejemplo ficticio · CSS / theme-color" },
      contentLanguage: { value: "es", confidence: "high", sourceUrl: demoSite, sourceLabel: "Ejemplo ficticio · Web (JSON-LD)" },
      suggestedGoals: { value: ["Llenar cenas de martes a jueves", "Mostrar el plato del día en reels cortos"], confidence: "medium", sourceUrl: null, sourceLabel: "Ejemplo ficticio · Sugerido por IA" },
    },
    sources: [
      { url: demoSite, kind: "website", status: "ok", title: "La Fonda de Mario · Ejemplo ficticio", extractedFields: ["name", "sector", "description", "servicesOrProducts", "instagram", "brandColors"] },
      { url: demoMaps, kind: "google_business", status: "ok", title: "Google Business · La Fonda de Mario (ejemplo)", extractedFields: ["address", "city", "phone", "hours"] },
    ],
    warnings: [
      "Este es un negocio ficticio de ejemplo («La Fonda de Mario») para probar el flujo sin guardar datos reales.",
    ],
  };
}

export async function streamOnboardingResearch(
  request: OnboardingResearchRequest,
  callbacks: {
    onProgress: (event: OnboardingProgressEvent) => void;
    onSource: (source: ResearchSource) => void;
    signal?: AbortSignal;
    fetchImpl?: typeof fetch;
  },
): Promise<OnboardingResearchResult> {
  const fetchImpl = callbacks.fetchImpl ?? fetch;
  const baseUrl = getApiBaseUrl().replace(/\/+$/, "");
  const authHeaders = typeof api.getAuthHeaders === "function" ? await api.getAuthHeaders() : {};

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/v1/onboarding/research`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream, application/json",
        ...authHeaders,
      },
      body: JSON.stringify(request),
      signal: callbacks.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw err;
    if (request.demo && isMockMode()) {
      callbacks.onProgress({ step: "extracting_intent", label: "Preparando ejemplo ficticio…", detail: "La Fonda de Mario · Madrid", progress: 40 });
      callbacks.onProgress({ step: "verifying", label: "Verificando ficha de ejemplo…", progress: 95 });
      return buildLocalDemoResult();
    }
    throw new OnboardingResearchError(
      0,
      "network_error",
      "No se pudo conectar con la API de investigación. Comprueba que el servidor esté en marcha o prueba el ejemplo «La Fonda de Mario».",
    );
  }

  if (!response.ok) {
    let code = "http_error";
    let message = `Error ${response.status} al investigar el negocio.`;
    try {
      const json = await response.json() as { error?: { code?: string; message?: string } };
      if (json.error?.code) code = json.error.code;
      if (json.error?.message) message = json.error.message;
    } catch {
      // Non-JSON error body
    }
    throw new OnboardingResearchError(response.status, code, message);
  }

  if (!response.body) {
    throw new OnboardingResearchError(502, "empty_stream", "La API no devolvió datos de investigación.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: OnboardingResearchResult | null = null;
  let streamError: { code: string; message: string } | null = null;

  const processBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    }
    if (!dataLines.length) return;
    const rawData = dataLines.join("\n");
    try {
      const parsed = JSON.parse(rawData) as unknown;
      if (eventName === "progress") {
        callbacks.onProgress(parsed as OnboardingProgressEvent);
      } else if (eventName === "source") {
        callbacks.onSource(parsed as ResearchSource);
      } else if (eventName === "result") {
        finalResult = parsed as OnboardingResearchResult;
      } else if (eventName === "error") {
        streamError = parsed as { code: string; message: string };
      }
    } catch {
      // Ignore malformed SSE frame
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let separatorIndex = buffer.indexOf("\n\n");
    while (separatorIndex !== -1) {
      const block = buffer.slice(0, separatorIndex).trim();
      buffer = buffer.slice(separatorIndex + 2);
      if (block) processBlock(block);
      separatorIndex = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) processBlock(buffer.trim());

  if (streamError) {
    const err = streamError as { code: string; message: string };
    throw new OnboardingResearchError(503, err.code || "research_failed", err.message || "No se pudo completar la investigación.");
  }
  if (!finalResult) {
    throw new OnboardingResearchError(502, "incomplete_stream", "La investigación terminó sin resultados. Inténtalo de nuevo.");
  }
  return finalResult;
}
