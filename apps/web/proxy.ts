import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_HEADER, localeFromPathname } from "./lib/i18n/config";

export function proxy(request: NextRequest) {
  const locale = localeFromPathname(request.nextUrl.pathname);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(LOCALE_HEADER, locale);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set("Content-Language", locale);
  response.headers.append("Vary", "Accept-Language");
  return response;
}

export const config = {
  matcher: [
    "/",
    "/en",
    "/en/:path*",
    "/para/:path*",
    "/legal/:path*",
    "/documentacion",
  ],
};
