import type { NextConfig } from "next";
import { loadRootPublicEnv } from "./lib/root-env.ts";

const nextDistDir = process.env.NEXT_DIST_DIR?.trim();
const publicEnv = loadRootPublicEnv();
const supabaseHost = (() => {
  const raw = publicEnv.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!raw) return undefined;
  try {
    return new URL(raw).hostname;
  } catch {
    return undefined;
  }
})();

const nextConfig: NextConfig = {
  ...(nextDistDir ? { distDir: nextDistDir } : {}),
  agentRules: false,
  experimental: { agentUpgrade: false },
  devIndicators: false,
  serverExternalPackages: ["read-excel-file"],
  transpilePackages: ["@mos/schemas", "@mos/analytics", "@mos/workspace"],
  env: publicEnv,
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "**.supabase.co", pathname: "/storage/v1/**" },
      ...(supabaseHost && !supabaseHost.endsWith(".supabase.co")
        ? [{ protocol: "https" as const, hostname: supabaseHost, pathname: "/storage/v1/**" }]
        : []),
    ],
  },
};

export default nextConfig;
