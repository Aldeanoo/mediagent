import type { Provider } from "@supabase/supabase-js";

const catalog = [
  { id: "google", name: "Google", featured: true },
  { id: "discord", name: "Discord", featured: true },
  { id: "github", name: "GitHub", featured: true },
  { id: "apple", name: "Apple", featured: true },
  { id: "azure", name: "Microsoft", icon: "microsoft", scopes: "email" },
  { id: "bitbucket", name: "Bitbucket" },
  { id: "facebook", name: "Facebook" },
  { id: "figma", name: "Figma" },
  { id: "fly", name: "Fly.io", icon: "flydotio" },
  { id: "gitlab", name: "GitLab" },
  { id: "kakao", name: "Kakao" },
  { id: "keycloak", name: "Keycloak" },
  { id: "linkedin_oidc", name: "LinkedIn", icon: "linkedin" },
  { id: "linkedin", name: "LinkedIn (heredado)", icon: "linkedin" },
  { id: "notion", name: "Notion" },
  { id: "slack_oidc", name: "Slack", icon: "slack" },
  { id: "slack", name: "Slack (heredado)", icon: "slack" },
  { id: "snapchat", name: "Snapchat" },
  { id: "spotify", name: "Spotify" },
  { id: "twitch", name: "Twitch" },
  { id: "x", name: "X" },
  { id: "twitter", name: "Twitter (heredado)", icon: "x" },
  { id: "workos", name: "WorkOS" },
  { id: "zoom", name: "Zoom" },
] as const satisfies readonly OAuthOption[];

export type OAuthOption = {
  id: Provider | "snapchat";
  name: string;
  icon?: string;
  scopes?: string;
  featured?: boolean;
};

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
