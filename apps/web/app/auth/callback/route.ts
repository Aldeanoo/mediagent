import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/components/auth/redirect";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"), "/onboarding");
  const code = searchParams.get("code");
  const headers = { "Cache-Control": "no-store" };

  if (code && !searchParams.has("error")) {
    try {
      const supabase = await getSupabaseServerClient();
      const result = await supabase?.auth.exchangeCodeForSession(code);
      if (result?.data.session && !result.error) {
        return NextResponse.redirect(new URL(next, request.url), { headers });
      }
    } catch {
      // The callback URL and provider errors can contain private information.
    }
  }

  const mode = searchParams.get("mode") === "register" ? "register" : "login";
  const retry = new URL(`/auth/${mode}`, request.url);
  retry.searchParams.set("error", searchParams.get("error") === "access_denied" ? "cancelled" : "callback");
  retry.searchParams.set("next", next);
  return NextResponse.redirect(retry, { headers });
}
