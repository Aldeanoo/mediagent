import type { NextRequest } from "next/server";
import { siteUrl } from "@/components/landing/public-metadata";
import { getAllPublicRoutes, getRouteAlternates, locales } from "@/lib/i18n";

function xmlEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function GET(request: NextRequest) {
  const origin = siteUrl ?? request.nextUrl;
  const routes = getAllPublicRoutes();

  const entries: string[] = [];
  for (const route of routes) {
    const alternates = getRouteAlternates(route);
    const esUrl = xmlEscape(new URL(alternates.es, origin).href);
    const enUrl = xmlEscape(new URL(alternates.en, origin).href);

    for (const locale of locales) {
      const loc = locale === "es" ? esUrl : enUrl;
      entries.push(
        [
          "  <url>",
          `    <loc>${loc}</loc>`,
          `    <xhtml:link rel="alternate" hreflang="es" href="${esUrl}" />`,
          `    <xhtml:link rel="alternate" hreflang="en" href="${enUrl}" />`,
          `    <xhtml:link rel="alternate" hreflang="x-default" href="${esUrl}" />`,
          "  </url>",
        ].join("\n"),
      );
    }
  }

  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join("\n")}\n</urlset>\n`,
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
}
