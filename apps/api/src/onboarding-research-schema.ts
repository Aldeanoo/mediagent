import { z } from "zod";

export const onboardingResearchPath = "/v1/onboarding/research";

export const FieldConfidence = z.enum(["high", "medium", "low"]);
export type FieldConfidence = z.infer<typeof FieldConfidence>;

export function fieldSuggestionSchema<T extends z.ZodType>(valueSchema: T) {
  return z.object({
    value: valueSchema.nullable().default(null),
    confidence: FieldConfidence.nullable().default(null),
    sourceUrl: z.string().url().nullable().default(null),
    sourceLabel: z.string().max(160).nullable().default(null),
  });
}

export type FieldSuggestion<T> = {
  value: T | null;
  confidence: FieldConfidence | null;
  sourceUrl: string | null;
  sourceLabel: string | null;
};

const StringField = fieldSuggestionSchema(z.string().trim().min(1).max(1500));
const ShortStringField = fieldSuggestionSchema(z.string().trim().min(1).max(300));
const StringListField = fieldSuggestionSchema(z.array(z.string().trim().min(1).max(200)).max(24));
const HexColorListField = fieldSuggestionSchema(
  z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).max(8),
);

export const ResearchedProfile = z.object({
  name: ShortStringField,
  sector: ShortStringField,
  description: StringField,
  valueProposition: StringField,
  servicesOrProducts: StringListField,
  audience: StringField,
  address: ShortStringField,
  city: ShortStringField,
  region: ShortStringField,
  country: ShortStringField,
  phone: ShortStringField,
  email: ShortStringField,
  hours: StringField,
  website: ShortStringField,
  googleBusiness: ShortStringField,
  instagram: ShortStringField,
  tiktok: ShortStringField,
  facebook: ShortStringField,
  youtube: ShortStringField,
  x: ShortStringField,
  linkedin: ShortStringField,
  brandTone: StringField,
  brandColors: HexColorListField,
  contentLanguage: ShortStringField,
  suggestedGoals: StringListField,
});
export type ResearchedProfile = z.infer<typeof ResearchedProfile>;

export const ResearchCandidate = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(180),
  city: z.string().max(120).optional(),
  address: z.string().max(240).optional(),
  sector: z.string().max(120).optional(),
  url: z.string().url().optional(),
  snippet: z.string().max(400).optional(),
});
export type ResearchCandidate = z.infer<typeof ResearchCandidate>;

export const ResearchSource = z.object({
  url: z.string().url(),
  kind: z.enum(["website", "google_business", "social", "search"]),
  status: z.enum(["ok", "blocked_robots", "timeout", "error"]),
  title: z.string().max(200).optional(),
  extractedFields: z.array(z.string().max(60)).max(30).default([]),
});
export type ResearchSource = z.infer<typeof ResearchSource>;

export const OnboardingResearchResult = z.object({
  status: z.enum(["ready", "needs_disambiguation", "not_found"]),
  isExample: z.boolean().default(false),
  model: z.string().max(80),
  searchMethod: z.enum(["minimax_web_search", "duckduckgo_html", "urls_only", "demo", "none"]),
  elapsedMs: z.number().int().nonnegative(),
  querySummary: z.string().max(300),
  candidates: z.array(ResearchCandidate).max(8).default([]),
  profile: ResearchedProfile,
  sources: z.array(ResearchSource).max(20).default([]),
  warnings: z.array(z.string().max(300)).max(10).default([]),
});
export type OnboardingResearchResult = z.infer<typeof OnboardingResearchResult>;

export const SelectedCandidateInput = z.object({
  name: z.string().trim().min(1).max(180),
  city: z.string().trim().max(120).optional(),
  address: z.string().trim().max(240).optional(),
  sector: z.string().trim().max(120).optional(),
  url: z.string().trim().max(500).optional(),
  snippet: z.string().trim().max(400).optional(),
});

export const OnboardingResearchBody = z.object({
  description: z.string().trim().max(4000).optional(),
  city: z.string().trim().max(120).optional(),
  googleBusinessUrl: z.string().trim().max(500).optional(),
  websiteUrl: z.string().trim().max(500).optional(),
  instagramUrl: z.string().trim().max(300).optional(),
  tiktokUrl: z.string().trim().max(300).optional(),
  facebookUrl: z.string().trim().max(300).optional(),
  selectedCandidate: SelectedCandidateInput.optional(),
  skipDisambiguation: z.boolean().optional(),
  demo: z.boolean().optional(),
}).refine(
  (data) =>
    Boolean(
      data.demo
      || (data.description && data.description.length >= 3)
      || data.googleBusinessUrl
      || data.websiteUrl
      || data.instagramUrl
      || data.tiktokUrl
      || data.facebookUrl
      || data.selectedCandidate,
    ),
  { message: "Cuéntanos brevemente sobre tu negocio o pega al menos un enlace público." },
);
export type OnboardingResearchBody = z.infer<typeof OnboardingResearchBody>;

export const OnboardingProgressEvent = z.object({
  step: z.enum([
    "extracting_intent",
    "fetching_urls",
    "searching_web",
    "fetching_sources",
    "synthesizing",
    "verifying",
  ]),
  label: z.string().max(160),
  detail: z.string().max(240).optional(),
  progress: z.number().min(0).max(100),
});
export type OnboardingProgressEvent = z.infer<typeof OnboardingProgressEvent>;

export function emptyField<T>(): FieldSuggestion<T> {
  return { value: null, confidence: null, sourceUrl: null, sourceLabel: null };
}

export function createEmptyProfile(): ResearchedProfile {
  return {
    name: emptyField(),
    sector: emptyField(),
    description: emptyField(),
    valueProposition: emptyField(),
    servicesOrProducts: emptyField(),
    audience: emptyField(),
    address: emptyField(),
    city: emptyField(),
    region: emptyField(),
    country: emptyField(),
    phone: emptyField(),
    email: emptyField(),
    hours: emptyField(),
    website: emptyField(),
    googleBusiness: emptyField(),
    instagram: emptyField(),
    tiktok: emptyField(),
    facebook: emptyField(),
    youtube: emptyField(),
    x: emptyField(),
    linkedin: emptyField(),
    brandTone: emptyField(),
    brandColors: emptyField(),
    contentLanguage: emptyField(),
    suggestedGoals: emptyField(),
  };
}

export function buildDemoFondaDeMarioResult(): OnboardingResearchResult {
  const demoSite = "https://lafondademario.example";
  const demoMaps = "https://maps.google.com/?q=La+Fonda+de+Mario+Madrid";
  const demoLabelSite = "Ejemplo ficticio · Web (JSON-LD)";
  const demoLabelMaps = "Ejemplo ficticio · Google Business";
  const demoLabelIa = "Ejemplo ficticio · Sugerido por IA";

  return {
    status: "ready",
    isExample: true,
    model: "MiniMax-M4 (modo ejemplo)",
    searchMethod: "demo",
    elapsedMs: 420,
    querySummary: "La Fonda de Mario · Restaurante en Madrid (ejemplo ficticio)",
    candidates: [],
    profile: {
      name: {
        value: "La Fonda de Mario",
        confidence: "high",
        sourceUrl: demoSite,
        sourceLabel: demoLabelSite,
      },
      sector: {
        value: "Restaurante de cocina tradicional a la brasa",
        confidence: "high",
        sourceUrl: demoSite,
        sourceLabel: demoLabelSite,
      },
      description: {
        value: "Casa de comidas familiar con parrilla de encina, guisos diarios de temporada y bodega de pequeños productores.",
        confidence: "high",
        sourceUrl: demoSite,
        sourceLabel: demoLabelSite,
      },
      valueProposition: {
        value: "Cocina castellana de fuego lento con producto de mercado, pensada para comidas largas y cenas sin prisas.",
        confidence: "medium",
        sourceUrl: demoSite,
        sourceLabel: demoLabelIa,
      },
      servicesOrProducts: {
        value: [
          "Menú diario de cuchara",
          "Carnes y verduras a la brasa de encina",
          "Arroz meloso de temporada",
          "Postres caseros del día",
          "Reservas para grupos y eventos privados",
        ],
        confidence: "high",
        sourceUrl: demoSite,
        sourceLabel: demoLabelSite,
      },
      audience: {
        value: "Vecinos del barrio, parejas entre semana y familias los fines de semana que valoran el producto casero.",
        confidence: "medium",
        sourceUrl: demoSite,
        sourceLabel: demoLabelIa,
      },
      address: {
        value: "Calle de las Acacias 24, 28005 Madrid",
        confidence: "high",
        sourceUrl: demoMaps,
        sourceLabel: demoLabelMaps,
      },
      city: {
        value: "Madrid",
        confidence: "high",
        sourceUrl: demoMaps,
        sourceLabel: demoLabelMaps,
      },
      region: {
        value: "Comunidad de Madrid",
        confidence: "high",
        sourceUrl: demoMaps,
        sourceLabel: demoLabelMaps,
      },
      country: {
        value: "España",
        confidence: "high",
        sourceUrl: demoMaps,
        sourceLabel: demoLabelMaps,
      },
      phone: {
        value: "+34 910 000 123",
        confidence: "high",
        sourceUrl: demoMaps,
        sourceLabel: demoLabelMaps,
      },
      email: emptyField(),
      hours: {
        value: "Mar–Dom 13:00–16:30 y 20:00–23:30 · Lunes cerrado",
        confidence: "high",
        sourceUrl: demoMaps,
        sourceLabel: demoLabelMaps,
      },
      website: {
        value: demoSite,
        confidence: "high",
        sourceUrl: demoSite,
        sourceLabel: demoLabelSite,
      },
      googleBusiness: {
        value: demoMaps,
        confidence: "high",
        sourceUrl: demoMaps,
        sourceLabel: demoLabelMaps,
      },
      instagram: {
        value: "https://instagram.com/lafondademario",
        confidence: "medium",
        sourceUrl: demoSite,
        sourceLabel: demoLabelSite,
      },
      tiktok: emptyField(),
      facebook: emptyField(),
      youtube: emptyField(),
      x: emptyField(),
      linkedin: emptyField(),
      brandTone: {
        value: "Cercano, cálido y honesto; lenguaje directo de taberna moderna sin artificios.",
        confidence: "medium",
        sourceUrl: demoSite,
        sourceLabel: demoLabelIa,
      },
      brandColors: {
        value: ["#9E3321", "#3D5229"],
        confidence: "medium",
        sourceUrl: demoSite,
        sourceLabel: "Ejemplo ficticio · CSS / theme-color",
      },
      contentLanguage: {
        value: "es",
        confidence: "high",
        sourceUrl: demoSite,
        sourceLabel: demoLabelSite,
      },
      suggestedGoals: {
        value: [
          "Llenar cenas de martes a jueves",
          "Mostrar el plato del día y la brasa en reels cortos",
        ],
        confidence: "medium",
        sourceUrl: null,
        sourceLabel: demoLabelIa,
      },
    },
    sources: [
      {
        url: demoSite,
        kind: "website",
        status: "ok",
        title: "La Fonda de Mario · Ejemplo ficticio",
        extractedFields: ["name", "sector", "description", "servicesOrProducts", "instagram", "brandColors"],
      },
      {
        url: demoMaps,
        kind: "google_business",
        status: "ok",
        title: "Google Business · La Fonda de Mario (ejemplo)",
        extractedFields: ["address", "city", "phone", "hours"],
      },
    ],
    warnings: [
      "Este es un negocio ficticio de ejemplo («La Fonda de Mario») para probar el flujo sin consumir cuota ni guardar datos reales.",
    ],
  };
}
