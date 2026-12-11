import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

/**
 * Load public env values from the repo-root `.env` so contributors only keep one
 * `.env` file in the monorepo root (while still allowing `apps/web/.env.local` to override).
 */
function loadRootEnv(): Record<string, string> {
  const rootEnvPath = path.resolve(process.cwd(), "../../.env");
  const result: Record<string, string> = {};
  if (!fs.existsSync(rootEnvPath)) return result;

  const content = fs.readFileSync(rootEnvPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value) result[key] = value;
  }
  return result;
}

const rootEnv = loadRootEnv();

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL ??
  rootEnv.NEXT_PUBLIC_SUPABASE_URL ??
  process.env.SUPABASE_URL ??
  rootEnv.SUPABASE_URL ??
  "";

const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  rootEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  process.env.SUPABASE_ANON_KEY ??
  rootEnv.SUPABASE_ANON_KEY ??
  "";

const apiUrl =
  process.env.NEXT_PUBLIC_API_URL ??
  rootEnv.NEXT_PUBLIC_API_URL ??
  "http://localhost:8787";

const apiMock =
  process.env.NEXT_PUBLIC_API_MOCK ?? rootEnv.NEXT_PUBLIC_API_MOCK ?? "0";

const extensionId =
  process.env.NEXT_PUBLIC_EXTENSION_ID ?? rootEnv.NEXT_PUBLIC_EXTENSION_ID ?? "";

const nextDistDir = process.env.NEXT_DIST_DIR?.trim();

const nextConfig: NextConfig = {
  ...(nextDistDir ? { distDir: nextDistDir } : {}),
  agentRules: false,
  experimental: { agentUpgrade: false },
  devIndicators: false,
  serverExternalPackages: ["read-excel-file"],
  transpilePackages: ["@mos/schemas", "@mos/analytics", "@mos/workspace"],
  env: {
    NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: supabaseAnonKey,
    NEXT_PUBLIC_API_URL: apiUrl,
    NEXT_PUBLIC_API_MOCK: apiMock,
    NEXT_PUBLIC_EXTENSION_ID: extensionId,
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
