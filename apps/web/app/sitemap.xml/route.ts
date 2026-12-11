import type { NextRequest } from "next/server";
import { legalLinks } from "@/components/landing/site-chrome";
import { verticals } from "@/components/landing/verticals";
import { siteUrl } from "@/components/landing/public-metadata";

export function GET(request: NextRequest) {
  const paths = ["/", "/documentacion", ...verticals.map(({ slug }) => `/para/${slug}`), ...legalLinks.map(([slug]) => `/legal/${slug}`)];
  const origin = siteUrl ?? request.nextUrl;
  const entries = paths.map((path) => `<url><loc>${new URL(path, origin).href}</loc></url>`);

  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join("\n")}\n</urlset>\n`,
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
}
