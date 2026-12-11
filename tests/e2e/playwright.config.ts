import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT || 3105);
const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${port}`;
const authPort = Number(process.env.E2E_AUTH_PORT || 3106);
const authURL = `http://127.0.0.1:${authPort}`;

export default defineConfig({
  testDir: "./specs",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: 2,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }]]
    : [["list"]],
  use: {
    baseURL,
    actionTimeout: 10_000,
    // First hits compile routes on demand in `next dev`; leave headroom for cold starts.
    navigationTimeout: 45_000,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    locale: "es-ES",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [{
    command: `pnpm --filter @mos/web exec next dev -p ${port} -H 127.0.0.1`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      NEXT_PUBLIC_API_MOCK: "1",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  }, {
    command: `pnpm --filter @mos/web build && pnpm --filter @mos/web exec next start -p ${authPort} -H 127.0.0.1`,
    url: `${authURL}/auth/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: {
      NEXT_PUBLIC_API_MOCK: "0",
      NEXT_PUBLIC_SUPABASE_URL: "https://auth-test.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "e2e-placeholder",
      NEXT_PUBLIC_AUTH_PROVIDERS: "google,discord,github,apple,spotify",
      NEXT_PUBLIC_SITE_URL: authURL,
      NEXT_TELEMETRY_DISABLED: "1",
    },
  }],
});
