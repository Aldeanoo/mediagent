import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/components/auth/redirect";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  "email",
  "magiclink",
  "signup",
  "recovery",
  "invite",
  "email_change",
]);

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"), "/onboarding");
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const rawType = searchParams.get("type");
  const headers = { "Cache-Control": "no-store" };

  if (!searchParams.has("error")) {
    if (code) {
      try {
        const supabase = await getSupabaseServerClient();
        const result = await supabase?.auth.exchangeCodeForSession(code);
        if (result?.data.session && !result.error) {
          return NextResponse.redirect(new URL(next, request.url), { headers });
        }
      } catch {
        // The callback URL and provider errors can contain private information.
      }
    } else if (tokenHash && rawType && ALLOWED_OTP_TYPES.has(rawType as EmailOtpType)) {
      try {
        const supabase = await getSupabaseServerClient();
        const result = await supabase?.auth.verifyOtp({
          token_hash: tokenHash,
          type: rawType as EmailOtpType,
        });
        if (result?.data.session && !result.error) {
          return NextResponse.redirect(new URL(next, request.url), { headers });
        }
      } catch {
        // The callback URL and token errors can contain private information.
      }
    }
  }

  const mode = searchParams.get("mode") === "register" ? "register" : "login";
  const retry = new URL(`/auth/${mode}`, request.url);
  retry.searchParams.set("error", searchParams.get("error") === "access_denied" ? "cancelled" : "callback");
  retry.searchParams.set("next", next);
  return NextResponse.redirect(retry, { headers });
}
