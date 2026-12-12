import { SocialLinks, type Business } from "@mos/schemas";
import { api, type CreateBusinessInput } from "@/lib/api";
import { getApiBaseUrl, isMockMode } from "@/lib/env";
import { slugify } from "@/lib/utils";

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

export function buildCreateBusinessFromDraft(
  draft: VerifiedOnboardingDraft,
  mockMode: boolean,
): { payload: CreateBusinessInput } | { error: string } {
  if (draft.name.trim().length < 2) {
    return { error: "El nombre del negocio debe tener al menos 2 caracteres." };
  }

  const parsedSocial = SocialLinks.safeParse({
    instagram: draft.instagram,
    tiktok: draft.tiktok,
    youtube: draft.youtube,
    facebook: draft.facebook,
    x: draft.x,
    linkedin: draft.linkedin,
    googleBusiness: draft.googleBusiness,
    website: draft.website,
  });

  if (!parsedSocial.success) {
    return {
      error:
        parsedSocial.error.issues[0]?.message
        ?? "Revisa los enlaces de redes o sitio web antes de guardar.",
    };
  }

  const channels = new Set<Business["channels"][number]>();
  if (parsedSocial.data.instagram) channels.add("instagram");
  if (parsedSocial.data.tiktok) channels.add("tiktok");
  if (parsedSocial.data.facebook) channels.add("facebook");
  if (parsedSocial.data.youtube) channels.add("youtube");
  if (parsedSocial.data.website) channels.add("website");
  if (parsedSocial.data.googleBusiness) channels.add("google_business");
  if (channels.size === 0) {
    channels.add("instagram");
    channels.add("tiktok");
  }

  const socialRecord: Record<string, string> = {};
  if (parsedSocial.data.instagram) socialRecord.instagram = parsedSocial.data.instagram;
  if (parsedSocial.data.tiktok) socialRecord.tiktok = parsedSocial.data.tiktok;
  if (parsedSocial.data.facebook) socialRecord.facebook = parsedSocial.data.facebook;
  if (parsedSocial.data.youtube) socialRecord.youtube = parsedSocial.data.youtube;
  if (parsedSocial.data.x) socialRecord.x = parsedSocial.data.x;
  if (parsedSocial.data.linkedin) socialRecord.linkedin = parsedSocial.data.linkedin;

  const pending: string[] = ["brand.logoPath"];
  if (!draft.sector.trim()) pending.push("sector");
  const offering = buildOfferingText(draft);
  if (!offering) pending.push("offering");
  if (!draft.audience.trim()) pending.push("audience");
  if (!draft.address.trim()) pending.push("location.address");
  if (!draft.phone.trim()) pending.push("contact.phone");
  if (!draft.email.trim()) pending.push("contact.email");
  if (!draft.hours.trim()) pending.push("contact.hours");
  if (!parsedSocial.data.website) pending.push("contact.website");
  if (!draft.brandTone.trim()) pending.push("brand.tone");
  if (draft.brandColors.length === 0) pending.push("brand.colors");

  const validColors = draft.brandColors
    .map((c) => c.trim().toUpperCase())
    .filter((c) => /^#[0-9A-F]{6}$/.test(c));

  const menuItems = draft.servicesOrProducts
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((itemName, idx) => ({
      name: itemName,
      featured: idx < 4,
    }));

  const payload: CreateBusinessInput = {
    business: {
      slug: slugify(draft.name),
      name: draft.name.trim(),
      isExample: draft.isExample || mockMode,
      sector: draft.sector.trim() || undefined,
      offering: offering || undefined,
      audience: draft.audience.trim() || undefined,
      location: {
        city: draft.city.trim() || undefined,
        region: draft.region.trim() || undefined,
        country: draft.country.trim() || undefined,
        address: draft.address.trim() || undefined,
      },
      languages: {
        ui: "es",
        content: draft.contentLanguage || "es",
      },
      goals: draft.suggestedGoals.filter((g) => g.trim().length > 0),
      channels: Array.from(channels),
      contact: {
        phone: draft.phone.trim() || undefined,
        email: draft.email.trim() || undefined,
        website: parsedSocial.data.website,
        hours: draft.hours.trim() || undefined,
        social: socialRecord,
      },
      socialLinks: parsedSocial.data,
      website:
        menuItems.length > 0 || parsedSocial.data.website
          ? {
              siteUrl: parsedSocial.data.website,
              menu: menuItems,
            }
          : undefined,
      pending,
    },
    brand: {
      tone: draft.brandTone.trim() || undefined,
      colors: validColors,
      fonts: {},
      protagonists: [],
    },
    preferences: {
      editing: {
        previewResolution: "720p",
        finalResolution: "1080p",
        defaultFormat: "9:16",
        fps: 30,
        colorProfile: "warm-natural",
        dialogueLed: true,
        hookSeconds: 3,
        shotChangeSeconds: [2, 3],
        subtitles: {
          enabled: true,
          language: draft.contentLanguage || "es",
          style: "karaoke",
          position: "bottom",
          activeWordColor: validColors[0] ?? "#B83823",
        },
        closingCard: { enabled: false, durationSec: 3 },
        music: { enabled: false, source: "none", duckUnderVoiceDb: -14 },
      },
      photo: { aspect: "4:5", keepNaturalColor: true },
      rules: [],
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
    if (!finalResult && !streamError) {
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
  if (!finalResult) {
    throw new OnboardingResearchError(502, "incomplete_stream", "Se cerró la conexión antes de recibir la ficha. Inténtalo de nuevo.");
  }
  return finalResult;
}
