import type { Provider } from "@supabase/supabase-js";

export const ALL_AUTH_METHODS = [
  "passkey",
  "password",
  "email_otp",
  "magic_link",
  "anonymous",
  "web3_ethereum",
  "web3_solana",
] as const;

export type AuthMethodId = (typeof ALL_AUTH_METHODS)[number];

export const DEFAULT_AUTH_METHODS: readonly AuthMethodId[] = [
  "passkey",
  "password",
  "email_otp",
  "magic_link",
  "anonymous",
];

const VALID_AUTH_METHODS = new Set<string>(ALL_AUTH_METHODS);

export function configuredAuthMethods(value = process.env.NEXT_PUBLIC_AUTH_METHODS): AuthMethodId[] {
  if (value === undefined || value.trim() === "") {
    return [...DEFAULT_AUTH_METHODS];
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "none") return [];

  const requested = new Set<string>();
  for (const raw of normalized.split(",")) {
    const token = raw.trim();
    if (!token) continue;
    if (token === "web3") {
      requested.add("web3_ethereum");
      requested.add("web3_solana");
    } else if (VALID_AUTH_METHODS.has(token)) {
      requested.add(token);
    }
  }

  return ALL_AUTH_METHODS.filter((method) => requested.has(method));
}

export type OAuthOption = {
  id: Provider | "snapchat";
  name: string;
  icon?: string;
  scopes?: string;
  featured?: boolean;
  legacy?: boolean;
  selfHostedOnly?: boolean;
  note?: string;
};

const catalog = [
  { id: "google", name: "Google", featured: true },
  { id: "discord", name: "Discord", featured: true },
  { id: "github", name: "GitHub", featured: true },
  { id: "azure", name: "Microsoft", icon: "microsoft", scopes: "email" },
  { id: "bitbucket", name: "Bitbucket" },
  { id: "facebook", name: "Facebook" },
  { id: "figma", name: "Figma" },
  { id: "fly", name: "Fly.io", icon: "flydotio", selfHostedOnly: true },
  { id: "gitlab", name: "GitLab" },
  { id: "kakao", name: "Kakao" },
  { id: "keycloak", name: "Keycloak" },
  { id: "linkedin_oidc", name: "LinkedIn", icon: "linkedin" },
  { id: "linkedin", name: "LinkedIn (heredado)", icon: "linkedin", legacy: true },
  { id: "notion", name: "Notion" },
  { id: "slack_oidc", name: "Slack", icon: "slack" },
  { id: "slack", name: "Slack (heredado)", icon: "slack", legacy: true },
  { id: "snapchat", name: "Snapchat", selfHostedOnly: true },
  { id: "spotify", name: "Spotify" },
  { id: "twitch", name: "Twitch" },
  { id: "x", name: "X" },
  { id: "twitter", name: "Twitter (heredado)", icon: "x", legacy: true },
  { id: "workos", name: "WorkOS" },
  { id: "zoom", name: "Zoom" },
  // Apple stays last because Sign in with Apple requires a paid Apple Developer account.
  { id: "apple", name: "Apple", featured: true, note: "Requiere cuenta Apple Developer" },
] as const satisfies readonly OAuthOption[];

export function shouldShowUpcomingProviders(value = process.env.NEXT_PUBLIC_AUTH_SHOW_UPCOMING): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === "1" || normalized === "true";
}

export function configuredProviders(value = process.env.NEXT_PUBLIC_AUTH_PROVIDERS): OAuthOption[] {
  const enabled = new Set((value ?? "").toLowerCase().split(",").map((id) => id.trim()));
  const builtin = catalog.filter(({ id }) => enabled.has(id));
  const custom = [...enabled].flatMap((id): OAuthOption[] => {
    if (!id.startsWith("custom:")) return [];
    const slug = id.slice(7);
    if (!/^[a-z0-9][a-z0-9:-]{0,42}$/.test(slug)) return [];
    return [{ id: `custom:${slug}`, name: slug.split(/[:-]/).filter(Boolean).map((part) => part[0]!.toUpperCase() + part.slice(1)).join(" ") }];
  });
  return [...builtin, ...custom];
}

export function upcomingProviders(
  activeValue = process.env.NEXT_PUBLIC_AUTH_PROVIDERS,
  showUpcomingValue = process.env.NEXT_PUBLIC_AUTH_SHOW_UPCOMING,
): OAuthOption[] {
  if (!shouldShowUpcomingProviders(showUpcomingValue)) return [];
  const activeIds = new Set(configuredProviders(activeValue).map((option) => option.id));
  return catalog.filter((option) => {
    if (activeIds.has(option.id)) return false;
    if ("legacy" in option && option.legacy) return false;
    if ("selfHostedOnly" in option && option.selfHostedOnly) return false;
    return true;
  });
}
