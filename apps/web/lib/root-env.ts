import fs from "node:fs";
import path from "node:path";

/**
 * Parse simple `KEY=VALUE` lines from a `.env` file.
 * Comments (`#`) and blank values are skipped; matching single/double quotes are stripped.
 */
export function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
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

/**
 * Build the `NEXT_PUBLIC_*` map exposed to the Next.js client bundle.
 * Forwards every `NEXT_PUBLIC_*` variable from the monorepo-root `.env` while
 * letting `process.env` take precedence and never exposing private secrets.
 */
export function resolvePublicEnv(
  rootEnv: Record<string, string>,
  processEnv: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const publicEnv: Record<string, string> = {};

  for (const [key, value] of Object.entries(rootEnv)) {
    if (key.startsWith("NEXT_PUBLIC_")) {
      publicEnv[key] = value;
    }
  }

  for (const [key, value] of Object.entries(processEnv)) {
    if (key.startsWith("NEXT_PUBLIC_") && value !== undefined) {
      publicEnv[key] = value;
    }
  }

  publicEnv.NEXT_PUBLIC_SUPABASE_URL =
    processEnv.NEXT_PUBLIC_SUPABASE_URL ??
    rootEnv.NEXT_PUBLIC_SUPABASE_URL ??
    processEnv.SUPABASE_URL ??
    rootEnv.SUPABASE_URL ??
    "";

  publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY =
    processEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    rootEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    processEnv.SUPABASE_ANON_KEY ??
    rootEnv.SUPABASE_ANON_KEY ??
    "";

  publicEnv.NEXT_PUBLIC_API_URL =
    processEnv.NEXT_PUBLIC_API_URL ??
    rootEnv.NEXT_PUBLIC_API_URL ??
    "http://localhost:8787";

  publicEnv.NEXT_PUBLIC_API_MOCK =
    processEnv.NEXT_PUBLIC_API_MOCK ??
    rootEnv.NEXT_PUBLIC_API_MOCK ??
    "0";

  return publicEnv;
}

/**
 * Load public env values from the repo-root `.env` so contributors only keep one
 * `.env` file in the monorepo root (while still allowing `process.env` / `.env.local` to override).
 */
export function loadRootPublicEnv(
  cwd: string = process.cwd(),
  processEnv: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const rootEnvPath = path.resolve(cwd, "../../.env");
  if (!fs.existsSync(rootEnvPath)) {
    return resolvePublicEnv({}, processEnv);
  }
  const content = fs.readFileSync(rootEnvPath, "utf8");
  return resolvePublicEnv(parseEnvContent(content), processEnv);
}
