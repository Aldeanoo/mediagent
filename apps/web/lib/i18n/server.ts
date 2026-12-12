import { cookies, headers } from "next/headers";
import { detectPreferredLocale, isLocale, LOCALE_COOKIE, type Locale } from "./config";

/**
 * Inspects the request's Accept-Language header without forcing a redirect.
 * Returns the suggested locale only if the visitor has not explicitly chosen
 * or dismissed a language preference yet and their browser prefers the other locale.
 */
export async function getSuggestedLocale(currentLocale: Locale): Promise<Locale | null> {
  const cookieStore = await cookies();
  const saved = cookieStore.get(LOCALE_COOKIE)?.value;
  if (isLocale(saved)) {
    return null;
  }

  const requestHeaders = await headers();
  const preferred = detectPreferredLocale(requestHeaders.get("accept-language"));
  if (!preferred || preferred === currentLocale) {
    return null;
  }
  return preferred;
}
