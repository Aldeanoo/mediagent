import type { SearchResultItem } from "./api.ts";
import type { Business } from "./business.ts";
import type { SocialLinkKey } from "./social.ts";

const socialLabels: Record<Exclude<SocialLinkKey, "website">, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  googleBusiness: "Perfil de Empresa en Google",
  x: "X (Twitter)",
  linkedin: "LinkedIn",
};

type SearchEntry = Pick<SearchResultItem, "id" | "title" | "subtitle" | "href"> & { keywords: string[] };

export function analyticsSearchEntries(business: Business): SearchEntry[] {
  const umami = business.website?.umami;
  return [
    {
      id: "analytics-social",
      title: "Analíticas de redes sociales",
      subtitle: "Conexiones, métricas e importación CSV",
      href: "/app/analytics?tab=redes",
      keywords: ["estadísticas", "seguidores", "alcance", "retención", "publicaciones"],
    },
    {
      id: "analytics-web",
      title: "Analítica web",
      subtitle: "Tráfico, visitas y páginas del sitio",
      href: "/app/analytics?tab=web",
      keywords: ["estadísticas web", "visitantes", "Umami"],
    },
    {
      id: "analytics-umami",
      title: "Configurar Umami",
      subtitle: umami?.domain ?? "Seguimiento del sitio web",
      href: "/app/website#umami",
      keywords: ["Umami Cloud", "Umami autoalojado", "analítica web", "seguimiento"],
    },
    ...Object.entries(socialLabels).map(([key, title]) => ({
      id: `analytics-${key}`,
      title,
      subtitle: business.socialLinks?.[key as keyof typeof socialLabels] ?? "Analíticas de redes sociales",
      href: `/app/analytics?tab=redes#red-${key}`,
      keywords: [],
    })),
  ];
}
