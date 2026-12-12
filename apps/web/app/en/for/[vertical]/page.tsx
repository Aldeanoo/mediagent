import { notFound } from "next/navigation";
import { publicMetadata } from "@/components/landing/public-metadata";
import { VerticalPage } from "@/components/landing/vertical-page";
import { getVertical } from "@/components/landing/verticals";
import {
  getDictionary,
  getLocalizedPath,
  resolveVerticalIdBySlug,
  verticalIds,
  verticalSlugs,
} from "@/lib/i18n";
import { getSuggestedLocale } from "@/lib/i18n/server";
import "@/components/landing/landing.css";

type Props = { params: Promise<{ vertical: string }> };

export function generateStaticParams() {
  return verticalIds.map((id) => ({ vertical: verticalSlugs[id].en }));
}

export const dynamicParams = false;

async function resolveVertical(params: Props["params"]) {
  const { vertical } = await params;
  const id = resolveVerticalIdBySlug(vertical, "en");
  if (!id) notFound();
  return getVertical(id, "en");
}

export async function generateMetadata({ params }: Props) {
  const entry = await resolveVertical(params);
  const dict = getDictionary("en");
  const route = { kind: "vertical", verticalId: entry.id } as const;
  const path = getLocalizedPath(route, "en");
  return publicMetadata(
    route,
    "en",
    dict.meta.verticalTitleTemplate(entry.plural.toLowerCase()),
    entry.intro,
    `${path}/opengraph-image`,
  );
}

export default async function Page({ params }: Props) {
  const [entry, suggestedLocale] = await Promise.all([
    resolveVertical(params),
    getSuggestedLocale("en"),
  ]);
  return <VerticalPage vertical={entry} locale="en" suggestedLocale={suggestedLocale} />;
}
