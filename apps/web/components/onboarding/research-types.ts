import { z } from "zod";
import { newId, SocialLinks, type StyleRule } from "@mos/schemas";
import { api, type CreateBusinessInput } from "@/lib/api";
import { getApiBaseUrl, isMockMode } from "@/lib/env";
import { deriveChannels, emptySocials, SOCIAL_NETWORKS, type SocialKey, type SocialValues } from "@/lib/channels";
import { PROFILE_DEFERRED_KEYS, PROFILE_GROUPS, QUESTION_PENDING_KEYS, type PendingKey } from "@/lib/profile-requirements";
import { slugify } from "@/lib/utils";
import { CONTENT_LANGUAGE_OPTIONS, NEVER_RULE_MAX_LENGTH, type RuleScope } from "./options";

const CONTENT_LANGUAGE_CODES: readonly string[] = CONTENT_LANGUAGE_OPTIONS.map((option) => option.value);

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

const confidenceSchema = z.enum(["high", "medium", "low"]);

function suggestionSchema<T extends z.ZodType>(value: T) {
  return z.object({
    value: value.nullable().default(null),
    confidence: confidenceSchema.nullable().catch(null).default(null),
    sourceUrl: z.string().nullable().catch(null).default(null),
    sourceLabel: z.string().nullable().catch(null).default(null),
  });
}

const textSuggestion = suggestionSchema(z.string());
const listSuggestion = suggestionSchema(z.array(z.string()));
const emptySuggestion = { value: null, confidence: null, sourceUrl: null, sourceLabel: null };

/**
 * What the web accepts from `POST /v1/onboarding/research`. The stream is parsed JSON of a
 * server we do not own, so the shape is checked here: a result without `profile`, or with a
 * field of the wrong type, is a failed research, not a draft. A field the server leaves out
 * counts as "nothing found".
 */
const researchResultSchema = z.object({
  status: z.enum(["ready", "needs_disambiguation", "not_found"]),
  isExample: z.boolean().default(false),
  model: z.string().default(""),
  searchMethod: z.enum(["minimax_web_search", "duckduckgo_html", "urls_only", "demo", "none"]).catch("none"),
  elapsedMs: z.number().default(0),
  querySummary: z.string().default(""),
  candidates: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        city: z.string().optional(),
        address: z.string().optional(),
        sector: z.string().optional(),
        url: z.string().optional(),
        snippet: z.string().optional(),
      }),
    )
    .default([]),
  profile: z.object({
    name: textSuggestion.default(emptySuggestion),
    sector: textSuggestion.default(emptySuggestion),
    description: textSuggestion.default(emptySuggestion),
    valueProposition: textSuggestion.default(emptySuggestion),
    servicesOrProducts: listSuggestion.default(emptySuggestion),
    audience: textSuggestion.default(emptySuggestion),
    address: textSuggestion.default(emptySuggestion),
    city: textSuggestion.default(emptySuggestion),
    region: textSuggestion.default(emptySuggestion),
    country: textSuggestion.default(emptySuggestion),
    phone: textSuggestion.default(emptySuggestion),
    email: textSuggestion.default(emptySuggestion),
    hours: textSuggestion.default(emptySuggestion),
    website: textSuggestion.default(emptySuggestion),
    googleBusiness: textSuggestion.default(emptySuggestion),
    instagram: textSuggestion.default(emptySuggestion),
    tiktok: textSuggestion.default(emptySuggestion),
    facebook: textSuggestion.default(emptySuggestion),
    youtube: textSuggestion.default(emptySuggestion),
    x: textSuggestion.default(emptySuggestion),
    linkedin: textSuggestion.default(emptySuggestion),
    brandTone: textSuggestion.default(emptySuggestion),
    brandColors: listSuggestion.default(emptySuggestion),
    contentLanguage: textSuggestion.default(emptySuggestion),
    suggestedGoals: listSuggestion.default(emptySuggestion),
  }),
  sources: z
    .array(
      z.object({
        url: z.string(),
        kind: z.enum(["website", "google_business", "social", "search"]).catch("search"),
        status: z.enum(["ok", "blocked_robots", "timeout", "error"]).catch("error"),
        title: z.string().optional(),
        extractedFields: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  warnings: z.array(z.string()).default([]),
  suggestions: z
    .object({
      sectors: z.array(z.string()).optional(),
      audiences: z.array(z.string()).optional(),
      goals: z.array(z.string()).optional(),
      tones: z.array(z.string()).optional(),
    })
    .optional(),
});

/** The research result when it has the expected shape; `null` otherwise. */
export function parseResearchResult(raw: unknown): OnboardingResearchResult | null {
  const parsed = researchResultSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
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
    contentLanguage: profile.contentLanguage.value && CONTENT_LANGUAGE_CODES.includes(profile.contentLanguage.value)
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

/** The request field of a pasted link → the social link it is also saved as. */
export const LINK_REQUEST_SOCIAL = {
  websiteUrl: "website",
  instagramUrl: "instagram",
  tiktokUrl: "tiktok",
  facebookUrl: "facebook",
  googleBusinessUrl: "googleBusiness",
} as const satisfies Record<LinkRequestKey, SocialKey>;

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

/** Draft fields the owner may have changed by hand: a later research never overwrites them. */
export type TouchedFields = ReadonlySet<string>;

/**
 * Turns a research result into the first draft and its chip lists. Everything the AI
 * proposes comes preselected, so the owner confirms or changes it. It only fills what the
 * owner left empty or has not touched: a typed name and city, and every field edited by hand,
 * stay as they are.
 */
export function applyResearch(
  draft: OnboardingFlowDraft,
  result: OnboardingResearchResult,
  touched: TouchedFields = new Set(),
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
  // The AI's value, unless the owner edited the field or the AI found nothing for it.
  const fill = <K extends keyof OnboardingFlowDraft, V extends OnboardingFlowDraft[K]>(key: K, found: V, empty: (value: V) => boolean): V =>
    touched.has(key) || empty(found) ? (draft[key] as V) : found;
  const blank = (value: string) => !value.trim();
  const none = (value: readonly unknown[]) => value.length === 0;

  const foundExtras = foundExtrasOf(result.profile);
  const extras: FlowExtras = touched.has("extras") ? { ...foundExtras, ...draft.extras } : foundExtras;

  const next: OnboardingFlowDraft = {
    ...draft,
    isExample: draft.isExample || result.isExample,
    name: keep(draft.name, p.name),
    city: keep(draft.city, p.city),
    sector: fill("sector", p.sector, blank),
    offering: fill("offering", buildOfferingText(p), blank),
    contentLanguage: touched.has("contentLanguage") ? draft.contentLanguage : p.contentLanguage,
    audience: fill("audience", p.audience ? [p.audience] : [], none),
    goals: fill("goals", p.suggestedGoals.slice(0, 3), none),
    tone: fill("tone", p.brandTone ? [p.brandTone] : [], none),
    socials: Object.fromEntries(SOCIAL_NETWORKS.map(({ key }) => [key, keep(draft.socials[key], p[key])])) as SocialValues,
    extras,
  };
  return { draft: next, suggestions };
}

/** What the owner has already answered: a research must not run over it on its own. */
export function hasAnswers(draft: OnboardingFlowDraft): boolean {
  return Boolean(
    draft.sector.trim() ||
      draft.offering.trim() ||
      draft.audience.length ||
      draft.goals.length ||
      draft.tone.length ||
      draft.never.length ||
      draft.dialogueLed !== null,
  );
}

export const EXTRA_KEYS = ["phone", "email", "hours", "address", "region", "country", "brandColors"] as const;
export type ExtraKey = (typeof EXTRA_KEYS)[number];

export const EXTRA_LABELS: Record<ExtraKey, string> = {
  phone: "Teléfono",
  email: "Correo",
  hours: "Horario",
  address: "Dirección",
  region: "Región",
  country: "País",
  brandColors: "Colores de marca",
};

/** The pending key each extra completes when it is sent; region and country have none. */
export const EXTRA_PENDING_KEY: Partial<Record<ExtraKey, PendingKey>> = {
  phone: "contact.phone",
  email: "contact.email",
  hours: "contact.hours",
  address: "location.address",
  brandColors: "brand.colors",
};

/** One piece of data the research found that no question asks for: shown, editable, sent only when `use`. */
export interface FoundExtra {
  /** Colors are written as `#RRGGBB, #RRGGBB`. */
  value: string;
  confidence: FieldConfidence | null;
  sourceUrl: string | null;
  sourceLabel: string | null;
  use: boolean;
}

export type FlowExtras = Partial<Record<ExtraKey, FoundExtra>>;

function foundExtrasOf(profile: ResearchedProfile): FlowExtras {
  const extras: FlowExtras = {};
  for (const key of EXTRA_KEYS) {
    const found = profile[key];
    const value = Array.isArray(found.value) ? found.value.join(", ") : (found.value ?? "");
    if (!value.trim()) continue;
    extras[key] = { value: value.trim(), confidence: found.confidence, sourceUrl: found.sourceUrl, sourceLabel: found.sourceLabel, use: true };
  }
  return extras;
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
  socials: SocialValues;
  /** null until the owner picks one: the question is mandatory. */
  dialogueLed: boolean | null;
  never: NeverItem[];
  /** Found by the research and shown on the last screen: only the ones the owner leaves marked are sent. */
  extras: FlowExtras;
}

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
    socials: emptySocials(),
    dialogueLed: null,
    never: [],
    extras: {},
  };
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

const PENDING_SOCIAL_KEYS: ReadonlySet<string> = new Set(PROFILE_GROUPS.socials.pendingKeys);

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

  // Found data goes out only when the owner left it marked; the rest stays pending.
  const used = (key: ExtraKey): string => {
    const extra = draft.extras[key];
    return extra?.use ? extra.value.trim() : "";
  };
  const colorTokens = used("brandColors").split(/[\s,;]+/).filter(Boolean).map((color) => color.toUpperCase());
  if (colorTokens.some((color) => !/^#[0-9A-F]{6}$/.test(color))) {
    return { error: "Los colores de marca deben escribirse como #RRGGBB, separados por comas." };
  }
  const colors = [...new Set(colorTokens)];
  const sector = draft.sector.trim();
  const offering = draft.offering.trim();
  const audience = joinChoices(draft.audience);
  const tone = joinChoices(draft.tone);

  // Questions left blank, plus every deferred group the owner did not fill here.
  const answered: Record<(typeof QUESTION_PENDING_KEYS)[number], string> = {
    sector,
    offering,
    audience,
    "brand.tone": tone,
  };
  const sentKeys = new Set<string>(
    EXTRA_KEYS.filter((key) => (key === "brandColors" ? colors.length > 0 : used(key))).flatMap((key) => EXTRA_PENDING_KEY[key] ?? []),
  );
  const hasLinks = Object.values(socialLinks).some(Boolean);
  const pending: string[] = [
    ...QUESTION_PENDING_KEYS.filter((key) => !answered[key]),
    ...PROFILE_DEFERRED_KEYS.filter((key) => !sentKeys.has(key) && !(hasLinks && PENDING_SOCIAL_KEYS.has(key))),
  ];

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
        region: used("region") || undefined,
        country: used("country") || undefined,
        address: used("address") || undefined,
      },
      languages: { ui: "es", content: draft.contentLanguage || "es" },
      goals,
      channels,
      contact: {
        phone: used("phone") || undefined,
        email: used("email") || undefined,
        hours: used("hours") || undefined,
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
  let rawResult = undefined as unknown;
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
        rawResult = parsed;
      } else if (eventName === "error") {
        streamError = parsed as { code: string; message: string };
      }
    } catch {
      // Ignore malformed SSE frame
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let separator = /\r?\n\r?\n/.exec(buffer);
      while (separator) {
        processBlock(buffer.slice(0, separator.index));
        buffer = buffer.slice(separator.index + separator[0].length);
        separator = /\r?\n\r?\n/.exec(buffer);
      }
    }
  } catch (error) {
    if (callbacks.signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
    if (rawResult === undefined && !streamError) {
      throw new OnboardingResearchError(502, "incomplete_stream", "La conexión se interrumpió antes de recibir la ficha. Inténtalo de nuevo.");
    }
  } finally {
    reader.releaseLock();
  }
  buffer += decoder.decode();
  if (buffer.trim()) processBlock(buffer.trim());

  if (streamError) {
    const err = streamError as { code: string; message: string };
    throw new OnboardingResearchError(503, err.code || "research_failed", err.message || "No se pudo completar la investigación.");
  }
  if (rawResult === undefined) {
    throw new OnboardingResearchError(502, "incomplete_stream", "Se cerró la conexión antes de recibir la ficha. Inténtalo de nuevo.");
  }
  const result = parseResearchResult(rawResult);
  if (!result) {
    throw new OnboardingResearchError(
      502,
      "malformed_result",
      "La investigación devolvió datos que no se pueden usar. Reintenta o escribe los datos a mano.",
    );
  }
  return result;
}
