import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT || 3105);
const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${port}`;
const panelPort = Number(process.env.E2E_PANEL_PORT || port + 1);
const chatPort = Number(process.env.E2E_CHAT_PORT || 13106);
const chatURL = `http://127.0.0.1:${chatPort}`;
const useBuild = process.env.E2E_USE_BUILD === "1";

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
    command: `pnpm --filter @mos/web exec next ${useBuild ? "start" : "dev"} -p ${port} -H 127.0.0.1`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      NEXT_PUBLIC_API_MOCK: "1",
      NEXT_PUBLIC_API_URL: chatURL,
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  }, {
    command: `node ../../apps/deska-panel/dev/serve.mjs ${panelPort}`,
    url: `http://127.0.0.1:${panelPort}/dev/harness.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  }, {
    command: "pnpm --filter @mos/api exec tsx test/fixtures/e2e-chat-server.ts",
    url: chatURL + "/v1/health",
    reuseExistingServer: !process.env.CI,
    timeout: 45_000,
    env: { E2E_CHAT_PORT: String(chatPort), E2E_BASE_URL: baseURL },
  }],
});
