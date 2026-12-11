import type { NextConfig } from "next";
import { loadRootPublicEnv } from "./lib/root-env.ts";

const nextDistDir = process.env.NEXT_DIST_DIR?.trim();

const nextConfig: NextConfig = {
  ...(nextDistDir ? { distDir: nextDistDir } : {}),
  agentRules: false,
  experimental: { agentUpgrade: false },
  devIndicators: false,
  serverExternalPackages: ["read-excel-file"],
  transpilePackages: ["@mos/schemas", "@mos/analytics", "@mos/workspace"],
  env: loadRootPublicEnv(),
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
