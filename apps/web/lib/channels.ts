import type { Business, SocialLinks } from "@mos/schemas";

export type Channel = Business["channels"][number];

export type SocialKey = keyof SocialLinks;

export interface SocialNetwork {
  readonly key: SocialKey;
  readonly label: string;
  readonly placeholder: string;
  /** Channel the link turns on; null for networks that are not a publishing channel (X, LinkedIn). */
  readonly channel: Channel | null;
  /** Asked on the onboarding's last screen; the others are completed later in Configuración. */
  readonly inOnboarding: boolean;
}

/**
 * The one list of social links: the onboarding, "Completa tu perfil", the research link
 * classifier and the channel derivation all read it. Order is the order shown.
 */
export const SOCIAL_NETWORKS: readonly SocialNetwork[] = [
  { key: "instagram", label: "Instagram", placeholder: "@tunegocio o https://instagram.com/tunegocio", channel: "instagram", inOnboarding: true },
  { key: "tiktok", label: "TikTok", placeholder: "@tunegocio", channel: "tiktok", inOnboarding: true },
  { key: "youtube", label: "YouTube", placeholder: "https://youtube.com/@tunegocio", channel: "youtube", inOnboarding: true },
  { key: "facebook", label: "Facebook", placeholder: "https://facebook.com/tunegocio", channel: "facebook", inOnboarding: true },
  { key: "website", label: "Web", placeholder: "https://tunegocio.com", channel: "website", inOnboarding: true },
  { key: "x", label: "X", placeholder: "@tunegocio", channel: null, inOnboarding: false },
  { key: "linkedin", label: "LinkedIn", placeholder: "https://linkedin.com/company/tunegocio", channel: null, inOnboarding: false },
  { key: "googleBusiness", label: "Google Business", placeholder: "https://g.page/tunegocio", channel: "google_business", inOnboarding: false },
];

export type SocialValues = Record<SocialKey, string>;

export function emptySocials(): SocialValues {
  return Object.fromEntries(SOCIAL_NETWORKS.map(({ key }) => [key, ""])) as SocialValues;
}

/** Social link → channel. The channels follow the links; nobody types them. */
export function deriveChannels(links: SocialLinks): Channel[] {
  const channels: Channel[] = [];
  for (const { key, channel } of SOCIAL_NETWORKS) {
    if (channel && links[key]) channels.push(channel);
  }
  return channels;
}
