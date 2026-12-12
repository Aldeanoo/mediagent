import type { Locale } from "./config";

export const verticalIds = [
  "pizzerias",
  "restaurantes",
  "cafeterias",
  "talleres",
  "peluquerias-barberias",
  "panaderias",
  "gimnasios",
  "tiendas",
] as const;

export type VerticalId = (typeof verticalIds)[number];

export const verticalSlugs: Record<VerticalId, Record<Locale, string>> = {
  pizzerias: { es: "pizzerias", en: "pizzerias" },
  restaurantes: { es: "restaurantes", en: "restaurants" },
  cafeterias: { es: "cafeterias", en: "cafes" },
  talleres: { es: "talleres", en: "auto-shops" },
  "peluquerias-barberias": { es: "peluquerias-barberias", en: "salons-barbershops" },
  panaderias: { es: "panaderias", en: "bakeries" },
  gimnasios: { es: "gimnasios", en: "gyms" },
  tiendas: { es: "tiendas", en: "retail-shops" },
};

export const legalDocIds = ["terms", "privacy", "cookies", "legalNotice"] as const;
export type LegalDocId = (typeof legalDocIds)[number];

export const legalSlugs: Record<LegalDocId, Record<Locale, string>> = {
  terms: { es: "terminos", en: "terms" },
  privacy: { es: "privacidad", en: "privacy" },
  cookies: { es: "cookies", en: "cookies" },
  legalNotice: { es: "aviso-legal", en: "legal-notice" },
};

export type PublicRoute =
  | { kind: "landing" }
  | { kind: "docs" }
  | { kind: "vertical"; verticalId: VerticalId }
  | { kind: "legal"; docId: LegalDocId };

export function getLocalizedPath(route: PublicRoute, locale: Locale): string {
  switch (route.kind) {
    case "landing":
      return locale === "en" ? "/en" : "/";
    case "docs":
      return locale === "en" ? "/en/docs" : "/documentacion";
    case "vertical": {
      const slug = verticalSlugs[route.verticalId][locale];
      return locale === "en" ? `/en/for/${slug}` : `/para/${slug}`;
    }
    case "legal": {
      const slug = legalSlugs[route.docId][locale];
      return locale === "en" ? `/en/legal/${slug}` : `/legal/${slug}`;
    }
  }
}

export function getRouteAlternates(route: PublicRoute): Record<Locale, string> {
  return {
    es: getLocalizedPath(route, "es"),
    en: getLocalizedPath(route, "en"),
  };
}

export function resolveVerticalIdBySlug(slug: string, locale: Locale): VerticalId | null {
  for (const id of verticalIds) {
    if (verticalSlugs[id][locale] === slug) {
      return id;
    }
  }
  return null;
}

export function resolveLegalDocIdBySlug(slug: string, locale: Locale): LegalDocId | null {
  for (const id of legalDocIds) {
    if (legalSlugs[id][locale] === slug) {
      return id;
    }
  }
  return null;
}

export function getAllPublicRoutes(): PublicRoute[] {
  return [
    { kind: "landing" },
    { kind: "docs" },
    ...verticalIds.map((verticalId): PublicRoute => ({ kind: "vertical", verticalId })),
    ...legalDocIds.map((docId): PublicRoute => ({ kind: "legal", docId })),
  ];
}

export function getSectionAnchor(section: "workflow" | "example" | "access", locale: Locale): string {
  if (locale === "en") {
    switch (section) {
      case "workflow":
        return "workflow";
      case "example":
        return "example";
      case "access":
        return "access";
    }
  }
  switch (section) {
    case "workflow":
      return "flujo";
    case "example":
      return "revision";
    case "access":
      return "accesos";
  }
}
