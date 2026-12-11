import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadRootPublicEnv, parseEnvContent, resolvePublicEnv } from "../lib/root-env.ts";

describe("root-env forwarding for Next.js", () => {
  it("forwards every NEXT_PUBLIC_* variable from root .env and excludes private secrets", () => {
    const parsed = parseEnvContent(`
      # Public variables
      NEXT_PUBLIC_AUTH_PROVIDERS=github
      NEXT_PUBLIC_SITE_URL="http://localhost:3000"
      NEXT_PUBLIC_EXTENSION_ID='boaceooedcmicgcmfklgcomgafdhddbc'
      NEXT_PUBLIC_CUSTOM_FLAG=enabled

      # Private secrets that must never leak to the client bundle
      SUPABASE_SERVICE_ROLE_KEY=super-secret-role-key
      MINIMAX_API_KEY=sk-secret
      SUPABASE_URL=https://example.supabase.co
      SUPABASE_ANON_KEY=anon-public-key
    `);

    const env = resolvePublicEnv(parsed, {});

    expect(env).toEqual({
      NEXT_PUBLIC_AUTH_PROVIDERS: "github",
      NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
      NEXT_PUBLIC_EXTENSION_ID: "boaceooedcmicgcmfklgcomgafdhddbc",
      NEXT_PUBLIC_CUSTOM_FLAG: "enabled",
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-public-key",
      NEXT_PUBLIC_API_URL: "http://localhost:8787",
      NEXT_PUBLIC_API_MOCK: "0",
    });
    expect(env).not.toHaveProperty("SUPABASE_SERVICE_ROLE_KEY");
    expect(env).not.toHaveProperty("MINIMAX_API_KEY");
  });

  it("gives process.env priority over root .env values, including explicit empty overrides", () => {
    const rootEnv = {
      NEXT_PUBLIC_AUTH_PROVIDERS: "github",
      NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
      NEXT_PUBLIC_EXTENSION_ID: "from-root-env",
      NEXT_PUBLIC_SUPABASE_URL: "https://root.supabase.co",
      NEXT_PUBLIC_API_MOCK: "0",
    };

    const env = resolvePublicEnv(rootEnv, {
      NEXT_PUBLIC_AUTH_PROVIDERS: "google,discord",
      NEXT_PUBLIC_EXTENSION_ID: "from-process-env",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_API_MOCK: "1",
      PRIVATE_RUNTIME_SECRET: "must-not-appear",
    });

    expect(env.NEXT_PUBLIC_AUTH_PROVIDERS).toBe("google,discord");
    expect(env.NEXT_PUBLIC_SITE_URL).toBe("http://localhost:3000");
    expect(env.NEXT_PUBLIC_EXTENSION_ID).toBe("from-process-env");
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe("");
    expect(env.NEXT_PUBLIC_API_MOCK).toBe("1");
    expect(env).not.toHaveProperty("PRIVATE_RUNTIME_SECRET");
  });

  it("loads ../../.env relative to the web app directory without leaking secrets", () => {
    const root = mkdtempSync(join(tmpdir(), "mos-root-env-"));
    const webDir = join(root, "apps", "web");
    try {
      writeFileSync(
        join(root, ".env"),
        "NEXT_PUBLIC_AUTH_PROVIDERS=github\nNEXT_PUBLIC_SITE_URL=http://localhost:3000\nMINIMAX_API_KEY=secret\n",
        "utf8",
      );
      const env = loadRootPublicEnv(webDir, {});
      expect(env.NEXT_PUBLIC_AUTH_PROVIDERS).toBe("github");
      expect(env.NEXT_PUBLIC_SITE_URL).toBe("http://localhost:3000");
      expect(env).not.toHaveProperty("MINIMAX_API_KEY");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
