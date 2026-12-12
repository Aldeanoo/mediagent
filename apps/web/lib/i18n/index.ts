import type { Locale } from "./config";
import { enDictionary } from "./dictionaries/en";
import { esDictionary } from "./dictionaries/es";
import type { PublicDictionary } from "./dictionaries/types";

export {
  defaultLocale,
  detectPreferredLocale,
  getOtherLocale,
  isLocale,
  LOCALE_COOKIE,
  LOCALE_HEADER,
  localeFromPathname,
  locales,
  type Locale,
} from "./config";

export {
  getAllPublicRoutes,
  getLocalizedPath,
  getRouteAlternates,
  getSectionAnchor,
  legalDocIds,
  legalSlugs,
  resolveLegalDocIdBySlug,
  resolveVerticalIdBySlug,
  verticalIds,
  verticalSlugs,
  type LegalDocId,
  type PublicRoute,
  type VerticalId,
} from "./routes";

export type { JourneyStepCopy, LegalDocumentCopy, PublicDictionary } from "./dictionaries/types";

const dictionaries: Record<Locale, PublicDictionary> = {
  es: esDictionary,
  en: enDictionary,
};

export function getDictionary(locale: Locale): PublicDictionary {
  return dictionaries[locale];
}
