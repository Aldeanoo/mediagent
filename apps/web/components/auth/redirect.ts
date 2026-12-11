const authOrigin = "https://marketing-os.invalid";

export function safeNextPath(raw: string | null, fallback: string): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || /[\\\u0000-\u0020\u007f]/.test(raw)) return fallback;
  const url = new URL(raw, authOrigin);
  if (url.origin !== authOrigin || !/^\/(?:app|onboarding)(?:\/|$)/.test(url.pathname)) return fallback;
  return url.pathname + url.search + url.hash;
}

export function authCallback(origin: string, next: string, mode: "login" | "register"): string {
  const url = new URL("/auth/callback", origin);
  url.searchParams.set("next", next);
  url.searchParams.set("mode", mode);
  return url.href;
}
