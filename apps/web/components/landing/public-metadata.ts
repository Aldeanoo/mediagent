import type { Metadata } from "next";

const origin = process.env.NEXT_PUBLIC_SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;
export const siteUrl = origin ? new URL(origin.includes("://") ? origin : `https://${origin}`) : undefined;

export function publicMetadata(path: string, title: string, description: string, image?: string): Metadata {
  const url = siteUrl ? new URL(path, siteUrl) : undefined;
  return {
    metadataBase: siteUrl,
    title,
    description,
    alternates: url ? { canonical: url } : undefined,
    openGraph: {
      title, description, url, type: "website", locale: "es_ES", siteName: "Marketing OS",
      images: image && siteUrl ? [{ url: new URL(image, siteUrl), alt: title }] : undefined,
    },
    twitter: { card: image && siteUrl ? "summary_large_image" : "summary" },
  };
}

export function publicSchema(path: string, title: string, description: string) {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: title,
    description,
    url: siteUrl ? new URL(path, siteUrl).href : undefined,
    inLanguage: "es",
    about: { "@type": "SoftwareApplication", name: "Marketing OS", applicationCategory: "BusinessApplication", operatingSystem: "Web" },
  };
}
