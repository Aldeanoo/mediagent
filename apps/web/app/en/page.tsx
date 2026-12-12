import type { Metadata } from "next";
import { LandingPageView } from "@/components/landing/landing-page";
import { publicMetadata } from "@/components/landing/public-metadata";
import { getDictionary } from "@/lib/i18n";
import { getSuggestedLocale } from "@/lib/i18n/server";
import "@/components/landing/landing.css";

const dict = getDictionary("en");

export const metadata: Metadata = {
  ...publicMetadata(
    { kind: "landing" },
    "en",
    dict.meta.landingTitle,
    dict.meta.landingDescription,
    "/landing/studio-1440.webp",
  ),
  other: { "page-type": "software", "site-kind": "software" },
};

export default async function EnglishLandingPage() {
  const suggestedLocale = await getSuggestedLocale("en");
  return <LandingPageView locale="en" suggestedLocale={suggestedLocale} />;
}
