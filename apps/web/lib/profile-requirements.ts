import type { BusinessBundle } from "@mos/schemas";

/**
 * Single owner of "what each action needs from the profile", of the `pending`
 * keys that track unfinished profile data, and of how those keys get cleared.
 * The onboarding flow, "Completa tu perfil", Settings and the action buttons all
 * read from here; nothing else hard-codes a pending key.
 */

export const COMPLETE_PROFILE_HREF = "/app/settings?tab=complete-profile";

export type ProfileGroupId =
  | "contact"
  | "location"
  | "brand-visual"
  | "protagonists"
  | "subtitles"
  | "closing-card"
  | "music"
  | "color-profile"
  | "socials";

/**
 * `data` groups hold facts the owner must provide (phone, logo…): they are done when the
 * values exist. `default` groups have a working default in the schema, so a default value
 * cannot tell "chosen" from "never looked at": they are done when the owner has saved them
 * once, which removes their keys from `pending`.
 */
export type ProfileGroupKind = "data" | "default";

export interface ProfileGroup {
  readonly id: ProfileGroupId;
  readonly label: string;
  readonly kind: ProfileGroupKind;
  readonly pendingKeys: readonly string[];
  readonly isFilled: (bundle: BusinessBundle) => boolean;
}

function present(value: string | undefined | null): boolean {
  return Boolean(value && value.trim());
}

function notPending(bundle: BusinessBundle, keys: readonly string[]): boolean {
  return keys.every((key) => !bundle.business.pending.includes(key));
}

function hasAnySocial(bundle: BusinessBundle): boolean {
  const links = bundle.business.socialLinks;
  return Boolean(links && Object.values(links).some((value) => present(value)));
}

/**
 * Every `business.pending` key the web knows: its label for the owner and how to tell that its
 * value now exists. The groups below, the onboarding and Settings all derive from this table, so
 * a new key is added in one place.
 */
interface PendingFieldDef {
  readonly label: string;
  readonly hasValue?: (bundle: BusinessBundle) => boolean;
}

const PENDING_FIELDS = {
  sector: { label: "Sector del negocio", hasValue: ({ business }) => present(business.sector) },
  offering: { label: "Qué vendes y productos estrella", hasValue: ({ business }) => present(business.offering) },
  audience: { label: "Público objetivo", hasValue: ({ business }) => present(business.audience) },
  "location.address": { label: "Dirección del local", hasValue: ({ business }) => present(business.location.address) },
  "contact.phone": { label: "Teléfono de contacto", hasValue: ({ business }) => present(business.contact.phone) },
  "contact.email": { label: "Correo de contacto", hasValue: ({ business }) => present(business.contact.email) },
  "contact.hours": { label: "Horarios de apertura", hasValue: ({ business }) => present(business.contact.hours) },
  "contact.website": {
    label: "Sitio web actual",
    hasValue: ({ business }) => present(business.socialLinks?.website) || present(business.contact.website),
  },
  socialLinks: { label: "Redes sociales y web", hasValue: (bundle) => hasAnySocial(bundle) },
  "brand.tone": { label: "Tono de marca", hasValue: ({ brand }) => present(brand.tone) },
  "brand.colors": { label: "Paleta de colores", hasValue: ({ brand }) => brand.colors.length > 0 },
  "brand.fonts": {
    label: "Tipografías de marca",
    hasValue: ({ brand }) => Boolean(brand.fonts.heading || brand.fonts.body || brand.fonts.subtitles),
  },
  "brand.logoPath": { label: "Logotipo de marca", hasValue: ({ brand }) => present(brand.logoPath) },
  "brand.protagonists": { label: "Protagonistas en cámara", hasValue: ({ brand }) => brand.protagonists.length > 0 },
  // Groups that only have a default: nothing but the key itself says the owner has seen them.
  "preferences.subtitles": { label: "Subtítulos de los vídeos" },
  "preferences.music": { label: "Música de fondo" },
  "preferences.closingCard": { label: "Cierre de marca" },
  "preferences.colorProfile": { label: "Perfil de color del vídeo" },
} as const satisfies Record<string, PendingFieldDef>;

const PENDING_FIELD_TABLE: Readonly<Record<string, PendingFieldDef>> = PENDING_FIELDS;

export type PendingKey = keyof typeof PENDING_FIELDS;

/** Pending key → label for the owner. */
export const PENDING_FIELD_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(PENDING_FIELD_TABLE).map(([key, field]) => [key, field.label]),
);

/** Keys of the onboarding questions that can stay blank; the other keys belong to the groups below. */
export const QUESTION_PENDING_KEYS = ["sector", "offering", "audience", "brand.tone"] as const satisfies readonly PendingKey[];

const CONTACT_KEYS = ["contact.phone", "contact.email", "contact.hours"] as const satisfies readonly PendingKey[];
const LOCATION_KEYS = ["location.address"] as const satisfies readonly PendingKey[];
const BRAND_KEYS = ["brand.colors", "brand.fonts", "brand.logoPath"] as const satisfies readonly PendingKey[];
const PROTAGONIST_KEYS = ["brand.protagonists"] as const satisfies readonly PendingKey[];
const SUBTITLE_KEYS = ["preferences.subtitles"] as const satisfies readonly PendingKey[];
const CLOSING_KEYS = ["preferences.closingCard"] as const satisfies readonly PendingKey[];
const MUSIC_KEYS = ["preferences.music"] as const satisfies readonly PendingKey[];
const COLOR_KEYS = ["preferences.colorProfile"] as const satisfies readonly PendingKey[];
const SOCIAL_KEYS = ["socialLinks"] as const satisfies readonly PendingKey[];

export const PROFILE_GROUPS: Record<ProfileGroupId, ProfileGroup> = {
  contact: {
    id: "contact",
    label: "Contacto",
    kind: "data",
    pendingKeys: CONTACT_KEYS,
    // A business can lack an email, so one way to be reached plus the opening hours is enough.
    isFilled: ({ business }) =>
      (present(business.contact.phone) || present(business.contact.email)) && present(business.contact.hours),
  },
  location: {
    id: "location",
    label: "Ubicación",
    kind: "data",
    pendingKeys: LOCATION_KEYS,
    isFilled: ({ business }) => present(business.location.address),
  },
  "brand-visual": {
    id: "brand-visual",
    label: "Marca visual",
    kind: "data",
    pendingKeys: BRAND_KEYS,
    isFilled: ({ brand }) => present(brand.logoPath) && brand.colors.length > 0,
  },
  protagonists: {
    id: "protagonists",
    label: "Protagonistas",
    kind: "default",
    pendingKeys: PROTAGONIST_KEYS,
    isFilled: (bundle) => bundle.brand.protagonists.length > 0 || notPending(bundle, PROTAGONIST_KEYS),
  },
  subtitles: {
    id: "subtitles",
    label: "Subtítulos",
    kind: "default",
    pendingKeys: SUBTITLE_KEYS,
    isFilled: (bundle) => notPending(bundle, SUBTITLE_KEYS),
  },
  "closing-card": {
    id: "closing-card",
    label: "Tarjeta de cierre",
    kind: "default",
    pendingKeys: CLOSING_KEYS,
    isFilled: (bundle) => notPending(bundle, CLOSING_KEYS),
  },
  music: {
    id: "music",
    label: "Música",
    kind: "default",
    pendingKeys: MUSIC_KEYS,
    isFilled: (bundle) => notPending(bundle, MUSIC_KEYS),
  },
  "color-profile": {
    id: "color-profile",
    label: "Perfil de color",
    kind: "default",
    pendingKeys: COLOR_KEYS,
    isFilled: (bundle) => notPending(bundle, COLOR_KEYS),
  },
  socials: {
    id: "socials",
    label: "Redes y web",
    kind: "data",
    pendingKeys: SOCIAL_KEYS,
    isFilled: (bundle) => hasAnySocial(bundle),
  },
};

export const PROFILE_GROUP_IDS = Object.keys(PROFILE_GROUPS) as ProfileGroupId[];

/** Every key the onboarding writes into `business.pending` to defer a group. */
export const PROFILE_DEFERRED_KEYS: readonly string[] = PROFILE_GROUP_IDS.flatMap((id) => PROFILE_GROUPS[id].pendingKeys);

export type ActionId = "generate-website" | "create-piece" | "revise-content" | "sync-analytics";

export const ACTION_REQUIREMENTS: Record<ActionId, { readonly label: string; readonly groups: readonly ProfileGroupId[] }> = {
  "generate-website": { label: "generar el sitio", groups: ["contact", "location", "brand-visual"] },
  "create-piece": { label: "crear la pieza", groups: ["subtitles", "closing-card", "color-profile"] },
  "revise-content": { label: "pedir la revisión", groups: ["subtitles", "closing-card", "protagonists"] },
  "sync-analytics": { label: "sincronizar las analíticas", groups: ["socials"] },
};

export interface MissingGroup {
  readonly id: ProfileGroupId;
  readonly label: string;
}

/** Groups that `action` reads and the profile still lacks, in the action's own order. */
export function missingForAction(action: ActionId, bundle: BusinessBundle): MissingGroup[] {
  const missing: MissingGroup[] = [];
  for (const id of ACTION_REQUIREMENTS[action].groups) {
    const group = PROFILE_GROUPS[id];
    if (!group.isFilled(bundle)) missing.push({ id, label: group.label });
  }
  return missing;
}

export interface ProfileProgress {
  readonly done: number;
  readonly total: number;
  readonly pendingGroups: ProfileGroupId[];
}

export function profileProgress(bundle: BusinessBundle): ProfileProgress {
  const pendingGroups = PROFILE_GROUP_IDS.filter((id) => !PROFILE_GROUPS[id].isFilled(bundle));
  return { done: PROFILE_GROUP_IDS.length - pendingGroups.length, total: PROFILE_GROUP_IDS.length, pendingGroups };
}

/** Pending key → true when its value now exists. Only keys whose value is a fact have one. */
function hasValue(key: string, bundle: BusinessBundle): boolean {
  return PENDING_FIELD_TABLE[key]?.hasValue?.(bundle) ?? false;
}

/** Drops each pending key whose value `bundle` now has; keeps the rest and unknown keys as they are. */
export function clearedPending(pending: readonly string[], bundle: BusinessBundle): string[] {
  return pending.filter((key) => !hasValue(key, bundle));
}

/**
 * Pending list after the owner saves `groupId`: the keys whose value now exists are
 * cleared, and a `default` group is marked done outright,
 * even when its values stay at the defaults.
 */
export function pendingAfterGroupSave(
  pending: readonly string[],
  groupId: ProfileGroupId,
  bundle: BusinessBundle,
): string[] {
  const group = PROFILE_GROUPS[groupId];
  const next = clearedPending(pending, bundle);
  if (group.kind === "default") {
    return next.filter((key) => !group.pendingKeys.includes(key));
  }
  return next;
}

