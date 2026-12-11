import type { MetadataRoute } from "next";
import { legalLinks } from "@/components/landing/site-chrome";
import { verticals } from "@/components/landing/verticals";
import { siteUrl } from "@/components/landing/public-metadata";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ["/", "/documentacion", ...verticals.map(({ slug }) => `/para/${slug}`), ...legalLinks.map(([slug]) => `/legal/${slug}`)];
  return paths.map((path) => ({ url: siteUrl ? new URL(path, siteUrl).href : path }));
}
