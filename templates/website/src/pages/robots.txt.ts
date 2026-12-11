import type { APIRoute } from "astro";
import site from "../data/site.json";

export const GET: APIRoute = () => {
  const lines = ["User-agent: *", "Allow: /"];
  const sitemapUrl = (site.seo as { sitemapUrl?: string }).sitemapUrl;
  if (sitemapUrl) lines.push("", `Sitemap: ${sitemapUrl}`);
  return new Response(`${lines.join("\n")}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
