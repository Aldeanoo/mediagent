import { notFound } from "next/navigation";
import { LegalPageView } from "@/components/landing/legal-page";
import { publicMetadata } from "@/components/landing/public-metadata";
import { getDictionary, legalDocIds, legalSlugs, resolveLegalDocIdBySlug } from "@/lib/i18n";
import { getSuggestedLocale } from "@/lib/i18n/server";
import { getLegalConfig } from "../config";
import "@/components/landing/landing.css";

type Props = { params: Promise<{ document: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return legalDocIds.map((docId) => ({ document: legalSlugs[docId].es }));
}

async function resolveDocId(params: Props["params"]) {
  const { document } = await params;
  const docId = resolveLegalDocIdBySlug(document, "es");
  if (!docId) notFound();
  return docId;
}

export async function generateMetadata({ params }: Props) {
  const docId = await resolveDocId(params);
  const dict = getDictionary("es");
  const config = getLegalConfig("es");
  const page = dict.legal.documents(config.storageRegion)[docId];
  return publicMetadata(
    { kind: "legal", docId },
    "es",
    `${page.title} | ${dict.meta.siteName}`,
    page.intro,
  );
}

export default async function Page({ params }: Props) {
  const [docId, suggestedLocale] = await Promise.all([
    resolveDocId(params),
    getSuggestedLocale("es"),
  ]);
  return <LegalPageView docId={docId} locale="es" suggestedLocale={suggestedLocale} />;
}
