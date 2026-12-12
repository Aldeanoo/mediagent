import { getDictionary, type Locale } from "@/lib/i18n";

// Complete the operator details and verify the configured region before deployment.
const contactEmail = process.env.LEGAL_CONTACT_EMAIL?.trim();

export function getLegalConfig(locale: Locale = "es") {
  const legal = getDictionary(locale).legal;
  return {
    updated: "2026-12-11",
    updatedLabel: legal.updatedDateLabel,
    controller: process.env.LEGAL_CONTROLLER_NAME || legal.fallbackController,
    address: process.env.LEGAL_CONTROLLER_ADDRESS || legal.fallbackAddress,
    contact: {
      label: contactEmail || legal.fallbackContact,
      href: contactEmail ? `mailto:${contactEmail}` : undefined,
    },
    storageRegion: process.env.LEGAL_STORAGE_REGION || legal.fallbackRegion,
  };
}

export const legalConfig = getLegalConfig("es");
