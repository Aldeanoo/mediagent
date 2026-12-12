import { DocsPageView } from "@/components/landing/docs-page";
import { publicMetadata } from "@/components/landing/public-metadata";
import { getDictionary } from "@/lib/i18n";
import { getSuggestedLocale } from "@/lib/i18n/server";
import "@/components/landing/landing.css";

const dict = getDictionary("es");

export const metadata = publicMetadata(
  { kind: "docs" },
  "es",
  dict.meta.docsTitle,
  dict.meta.docsDescription,
);

export default async function Page() {
  const suggestedLocale = await getSuggestedLocale("es");
  return <DocsPageView locale="es" suggestedLocale={suggestedLocale} />;
}
