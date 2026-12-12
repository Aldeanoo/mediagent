import type { StyleRule } from "@mos/schemas";

/**
 * Chips of the onboarding flow and the nine questions it asks. The `business-onboarding`
 * skill asks exactly the same questions; a test compares its text with `skillPhrase`.
 */

export type ChipSource = "ai" | "base";

export interface ChipOption {
  id: string;
  label: string;
  value: string;
  source: ChipSource;
}

export type RuleScope = StyleRule["scope"];

export interface NeverOption extends ChipOption {
  scope: RuleScope;
}

function base(values: readonly string[]): ChipOption[] {
  return values.map((value, index) => ({ id: `base-${index}`, label: value, value, source: "base" }));
}

export const SECTOR_OPTIONS = base([
  "Restaurante o pizzería",
  "Cafetería o panadería",
  "Peluquería o estética",
  "Tienda o comercio",
  "Gimnasio o fitness",
  "Servicios profesionales",
  "Salud y bienestar",
  "Alojamiento o turismo",
  "Taller u oficio",
]);

export const AUDIENCE_OPTIONS = base([
  "Vecinos del barrio",
  "Familias",
  "Jóvenes",
  "Parejas",
  "Profesionales",
  "Turistas",
  "Otros negocios",
]);

export const GOAL_OPTIONS = base([
  "Conseguir más clientes",
  "Llenar las horas flojas",
  "Dar a conocer el negocio",
  "Fidelizar a los clientes",
  "Lanzar un producto o servicio",
  "Mejorar la imagen de marca",
]);

export const TONE_OPTIONS = base([
  "Cercano",
  "Elegante",
  "Divertido",
  "Profesional",
  "Artesanal",
  "Directo",
]);

export const NEVER_OPTIONS: NeverOption[] = [
  { id: "never-zoom", label: "Zooms digitales exagerados", value: "zooms digitales exagerados", scope: "video", source: "base" },
  { id: "never-music", label: "Música genérica de stock", value: "música genérica de stock", scope: "video", source: "base" },
  { id: "never-faces", label: "Caras de clientes sin permiso", value: "caras de clientes sin permiso", scope: "all", source: "base" },
  { id: "never-prices", label: "Precios en pantalla", value: "precios en pantalla", scope: "copy", source: "base" },
  { id: "never-emoji", label: "Exceso de emojis", value: "exceso de emojis", scope: "copy", source: "base" },
];

export const CONTENT_LANGUAGE_OPTIONS: ChipOption[] = [
  { id: "lang-es", label: "Español", value: "es", source: "base" },
  { id: "lang-it", label: "Italiano", value: "it", source: "base" },
  { id: "lang-en", label: "Inglés", value: "en", source: "base" },
  { id: "lang-fr", label: "Francés", value: "fr", source: "base" },
  { id: "lang-pt", label: "Portugués", value: "pt", source: "base" },
  { id: "lang-ca", label: "Catalán", value: "ca", source: "base" },
];

export const CAMERA_OPTIONS: ChipOption[] = [
  { id: "camera-talk", label: "Alguien habla a cámara", value: "dialogue", source: "base" },
  { id: "camera-ambient", label: "Solo ambiente y música", value: "ambient", source: "base" },
];

export const NEVER_RULE_MAX_LENGTH = 300;

export type OnboardingQuestionId =
  | "name"
  | "city"
  | "sector"
  | "language"
  | "audience"
  | "goals"
  | "tone"
  | "socials"
  | "camera";

export interface OnboardingQuestion {
  id: OnboardingQuestionId;
  screen: 1 | 2 | 3 | 4;
  label: string;
  /** Text that the user-facing skill must contain to ask the same question. */
  skillPhrase: string;
}

/** Nine questions in four screens, in the order they are asked. */
export const ONBOARDING_QUESTIONS: readonly OnboardingQuestion[] = [
  { id: "name", screen: 1, label: "Nombre del negocio", skillPhrase: "nombre del negocio" },
  { id: "city", screen: 1, label: "Ciudad", skillPhrase: "ciudad" },
  { id: "sector", screen: 2, label: "Qué haces", skillPhrase: "qué hace o qué vende" },
  { id: "language", screen: 2, label: "Idioma del contenido", skillPhrase: "idioma del contenido" },
  { id: "audience", screen: 3, label: "Público", skillPhrase: "público" },
  { id: "goals", screen: 3, label: "Objetivos", skillPhrase: "objetivos" },
  { id: "tone", screen: 3, label: "Tono", skillPhrase: "tono" },
  { id: "socials", screen: 4, label: "Redes", skillPhrase: "redes" },
  { id: "camera", screen: 4, label: "Cámara y límites", skillPhrase: "habla a cámara" },
];

export const ONBOARDING_SCREENS = [
  { screen: 1, title: "Tu negocio", summary: "Cómo se llama y dónde está" },
  { screen: 2, title: "Qué haces", summary: "Tu actividad y el idioma de tus publicaciones" },
  { screen: 3, title: "A quién le hablas", summary: "Público, objetivos y tono" },
  { screen: 4, title: "Redes y cámara", summary: "Tus perfiles y cómo grabas" },
] as const;

/** Words of the data that the first interview does not ask for; the skill must not ask them. */
export const DEFERRED_TOPICS = [
  "frecuencia de publicación",
  "colores",
  "fuentes",
  "logotipo",
  "protagonistas",
  "estilo de subtítulos",
  "tarjeta de cierre",
  "música de fondo",
  "perfil de color",
  "resolución",
] as const;

/** Adds the AI chips before the base ones, without repeating a label (case and accent insensitive). */
export function mergeChips(ai: readonly string[], baseOptions: readonly ChipOption[]): ChipOption[] {
  const normalize = (text: string) =>
    text.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const seen = new Set<string>();
  const out: ChipOption[] = [];
  ai.forEach((text, index) => {
    const value = text.trim();
    const key = normalize(value);
    if (!value || seen.has(key)) return;
    seen.add(key);
    out.push({ id: `ai-${index}`, label: value, value, source: "ai" });
  });
  for (const option of baseOptions) {
    const key = normalize(option.value);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(option);
  }
  return out;
}
