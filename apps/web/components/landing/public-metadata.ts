import type { Metadata } from "next";
import { getDictionary, getLocalizedPath, getRouteAlternates, type Locale, type PublicRoute } from "@/lib/i18n";

const origin = process.env.NEXT_PUBLIC_SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;
export const siteUrl = origin ? new URL(origin.includes("://") ? origin : `https://${origin}`) : undefined;
/** Base for relative metadata URLs; falls back to the local dev origin so builds never warn. */
export const metadataBaseUrl = siteUrl ?? new URL("http://localhost:3000");

function toUrlString(path: string): string {
  return siteUrl ? new URL(path, siteUrl).href : path;
}

export function publicMetadata(
  route: PublicRoute,
  locale: Locale,
  title: string,
  description: string,
  image?: string,
): Metadata {
  const dict = getDictionary(locale);
  const alternates = getRouteAlternates(route);
  const currentPath = alternates[locale];
  const canonical = toUrlString(currentPath);
  const ogUrl = siteUrl ? new URL(currentPath, siteUrl) : undefined;

  return {
    metadataBase: metadataBaseUrl,
    title,
    description,
    alternates: {
      canonical,
      languages: {
        es: toUrlString(alternates.es),
        en: toUrlString(alternates.en),
        "x-default": toUrlString(alternates.es),
      },
    },
    openGraph: {
      title,
      description,
      url: ogUrl,
      type: "website",
      locale: dict.meta.ogLocale,
      alternateLocale: [dict.meta.alternateOgLocale],
      siteName: dict.meta.siteName,
      images: image && siteUrl ? [{ url: new URL(image, siteUrl), alt: title }] : undefined,
    },
    twitter: { card: image && siteUrl ? "summary_large_image" : "summary" },
  };
}

export function publicSchema(
  route: PublicRoute,
  locale: Locale,
  title: string,
  description: string,
) {
  const path = getLocalizedPath(route, locale);
  const url = siteUrl ? new URL(path, siteUrl).href : path;
  const homeUrl = siteUrl ? new URL(getLocalizedPath({ kind: "landing" }, locale), siteUrl).href : getLocalizedPath({ kind: "landing" }, locale);
  const dict = getDictionary(locale);

  const softwareApp = {
    "@type": "SoftwareApplication",
    name: dict.meta.siteName,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    inLanguage: ["es", "en"],
  };

  if (route.kind === "landing") {
    return {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: title,
      description,
      url,
      inLanguage: locale,
      isPartOf: {
        "@type": "WebSite",
        name: dict.meta.siteName,
        url: homeUrl,
        inLanguage: locale,
      },
      about: softwareApp,
    };
  }

  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: title,
    description,
    url,
    inLanguage: locale,
    isPartOf: {
      "@type": "WebSite",
      name: dict.meta.siteName,
      url: homeUrl,
      inLanguage: locale,
    },
    about: softwareApp,
  };
}
