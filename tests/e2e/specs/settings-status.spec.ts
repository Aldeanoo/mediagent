import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import type AxeBuilder from "@axe-core/playwright";
import { expect, test } from "../fixtures/a11y.ts";

const SETTINGS_TABS = [
  { value: "profile", label: "Negocio" },
  { value: "brand", label: "Marca" },
  { value: "preferences", label: "Preferencias" },
  { value: "appearance", label: "Apariencia" },
  { value: "devices", label: "Dispositivos" },
  { value: "extension", label: "Extensión" },
  { value: "repo", label: "Integraciones" },
  { value: "compute", label: "Cómputo" },
  { value: "account", label: "Cuenta" },
] as const;

async function expectNoAxeViolations(makeAxeBuilder: () => AxeBuilder, context: string) {
  const results = await makeAxeBuilder().analyze();
  const summary = results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.map((n) => ({ target: n.target, failureSummary: n.failureSummary })),
  }));
  expect(summary, `${context}: ${JSON.stringify(summary, null, 2)}`).toEqual([]);
}

async function applyScheme(page: Page, scheme: "light" | "dark") {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  await page.addInitScript((mode) => {
    window.localStorage.setItem(
      "mos_workspace_theme",
      JSON.stringify({
        mode,
        custom: false,
        primary: "#B83823",
        accent: "#F0EFED",
        radius: 10,
        density: "comfortable",
      }),
    );
  }, scheme);
}

test.describe("Settings compact layout, live connection status, devices, extension & Hackathon account", () => {
  test("verifies connection status strip, server extension state, simulated bridge, devices, integrations, and Hackathon plan", async ({
    page,
    makeAxeBuilder,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });

    // 1. Server-only extension status (no chrome.runtime bridge)
    await page.goto("/app/settings?tab=extension");
    await expect(page.getByRole("heading", { level: 1, name: "Configuración" })).toBeVisible();
    const views = page.getByRole("navigation", { name: "Secciones de configuración" });

    // Header connection status strip shows local worker, extension, and device count
    const strip = page.getByRole("region", { name: "Estado de conexiones" });
    await expect(strip).toContainText(/Equipo local:\s*En línea/);
    await expect(strip).toContainText(/Extensión:\s*Conectada/);
    await expect(strip).toContainText(/Dispositivos:\s*2 activos/);

    // Extension tab: connected via server even though bridge is not detected
    await expect(page.getByRole("heading", { name: "Extensión del navegador" })).toBeVisible();
    await expect(page.getByText("Conectada (servidor)")).toBeVisible();
    await expect(page.getByText("Chrome 131 · Windows 11", { exact: true })).toBeVisible();
    await expect(page.getByText("v1.0.0", { exact: true })).toBeVisible();
    await expect(page.getByText("Extensión no detectada en este navegador")).toBeVisible();
    await expectNoAxeViolations(makeAxeBuilder, "extension-server-only");

    // 2. Devices tab: lists BOTH local worker and browser extension with rich details
    await views.getByRole("link", { name: "Dispositivos" }).click();
    await expect(page.getByRole("heading", { name: "Dispositivos vinculados" })).toBeVisible();
    const workerCard = page.locator('[data-device-kind="worker"]').first();
    await expect(workerCard).toBeVisible();
    await expect(workerCard).toContainText("Estación local · Windows NVENC");
    await expect(workerCard).toContainText("En línea");
    await expect(workerCard).toContainText("NVENC");
    await expect(workerCard).toContainText("FFmpeg");
    await expect(workerCard).toContainText("Whisper CUDA");
    await expect(workerCard).toContainText("Carpetas fuente");

    const extCard = page.locator('[data-device-kind="extension"]').first();
    await expect(extCard).toBeVisible();
    await expect(extCard).toContainText("Extensión del navegador");
    await expect(extCard).toContainText("Chrome 131");
    await expect(extCard).toContainText("Windows 11");
    await expect(extCard).toContainText("v1.0.0");
    await expect(extCard).toContainText("Conectada");
    await expect(extCard.getByRole("button", { name: "Desvincular" })).toBeVisible();
    await expectNoAxeViolations(makeAxeBuilder, "devices");

    // 3. Integrations tab: Supabase, MiniMax, Umami, Extension + test buttons
    await views.getByRole("link", { name: "Integraciones" }).click();
    await expect(page.getByRole("heading", { name: "Repositorio local y CLI" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Supabase" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "MiniMax" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Umami" })).toBeVisible();
    await page.getByRole("button", { name: "Probar Supabase" }).click();
    await expect(page.getByText(/Última prueba correcta/)).toBeVisible();
    await page.getByRole("button", { name: "Probar MiniMax" }).click();
    await expect(page.getByText("MiniMax M4", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Probar Umami" }).click();
    await page.getByRole("button", { name: "Probar extensión" }).click();
    await expect(page.getByText("Comprobación completada.")).toBeVisible();
    await expectNoAxeViolations(makeAxeBuilder, "integrations");

    // 4. Account tab: email, auth provider, signup date, and Hackathon plan badge
    await views.getByRole("link", { name: "Cuenta" }).click();
    await expect(page.getByRole("heading", { name: "Plan actual" })).toBeVisible();
    await expect(page.locator('[data-slot="badge"]', { hasText: /^Hackathon$/ })).toBeVisible();
    await expect(page.getByText("demo@fuocolento.example").first()).toBeVisible();
    await expect(page.getByText("Modo demostración", { exact: true }).last()).toBeVisible();
    await expect(page.getByText("Fecha de alta")).toBeVisible();
    await expectNoAxeViolations(makeAxeBuilder, "account");
  });

  test("detects simulated chrome.runtime bridge and triggers mos.sync_now", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      const sent: unknown[] = [];
      (window as unknown as { __mosSent?: unknown[]; chrome?: unknown }).__mosSent = sent;
      (window as unknown as { chrome?: unknown }).chrome = {
        runtime: {
          sendMessage: (_id: string, message: { type: string }, cb?: (res: unknown) => void) => {
            sent.push(message);
            if (message.type === "mos.status") {
              cb?.({
                paired: true,
                lastRunAt: new Date(Date.now() - 5 * 60_000).toISOString(),
                lastResults: [{ platform: "instagram", status: "ok", profiles: 1 }],
                version: "1.0.0",
                browser: "Chrome",
                os: "Windows",
              });
            } else if (message.type === "mos.sync_now") {
              cb?.({ started: true });
            }
          },
        },
      };
    });

    await page.goto("/app/settings?tab=extension");
    await expect(page.getByText("Extensión detectada · Emparejada en este navegador")).toBeVisible();
    await expect(page.getByText(/Instagram: Lectura completada/)).toBeVisible();
    await page.getByRole("button", { name: "Sincronizar ahora" }).click();
    await expect(page.getByText(/Lectura iniciada en la extensión/)).toBeVisible();
    const sentTypes = await page.evaluate(() =>
      ((window as unknown as { __mosSent?: Array<{ type: string }> }).__mosSent ?? []).map((m) => m.type),
    );
    expect(sentTypes).toContain("mos.status");
    expect(sentTypes).toContain("mos.sync_now");
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`zero vertical scroll at 1440x900 and axe 0 across all 9 settings sections (${scheme})`, async ({
      page,
      makeAxeBuilder,
    }) => {
      await applyScheme(page, scheme);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/app/settings?tab=profile");
      await expect(page.getByRole("heading", { level: 1, name: "Configuración" })).toBeVisible();
      const views = page.getByRole("navigation", { name: "Secciones de configuración" });

      for (const section of SETTINGS_TABS) {
        const view = views.getByRole("link", { name: section.label, exact: true });
        await view.click();
        await expect(view).toHaveAttribute("aria-current", "page");
        // Let layout & async cards settle
        await page.waitForTimeout(150);

        const metrics = await page.evaluate(() => ({
          docScrollHeight: document.documentElement.scrollHeight,
          viewportHeight: window.innerHeight,
          docScrollWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
        }));
        expect(
          metrics.docScrollHeight,
          `[${scheme}] tab=${section.value} exceeded 1440x900 height (${metrics.docScrollHeight}px > ${metrics.viewportHeight}px)`,
        ).toBeLessThanOrEqual(metrics.viewportHeight);
        expect(
          metrics.docScrollWidth,
          `[${scheme}] tab=${section.value} overflowed horizontally`,
        ).toBeLessThanOrEqual(metrics.viewportWidth);

        await expectNoAxeViolations(makeAxeBuilder, `${scheme}-${section.value}`);
      }
    });
  }

  test("captures settings-2 screenshots at 1440x900, 1920x1080, and 390x844 in light and dark", async ({ page }) => {
    test.skip(process.env.SETTINGS_SCREENSHOTS !== "1", "Set SETTINGS_SCREENSHOTS=1 to generate visual captures");
    test.setTimeout(180_000);
    const outDir = resolve("../../apps/web/.screenshots/settings-2");
    await mkdir(outDir, { recursive: true });

    const viewports = [
      { label: "1440x900", width: 1440, height: 900 },
      { label: "1920x1080", width: 1920, height: 1080 },
      { label: "390x844", width: 390, height: 844 },
    ] as const;

    for (const scheme of ["light", "dark"] as const) {
      await applyScheme(page, scheme);
      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto("/app/settings?tab=profile");
        await expect(page.getByRole("heading", { level: 1, name: "Configuración" })).toBeVisible();
        const views = page.getByRole("navigation", { name: "Secciones de configuración" });
        for (const section of SETTINGS_TABS) {
          const view = views.getByRole("link", { name: section.label, exact: true });
          await view.click();
          await expect(view).toHaveAttribute("aria-current", "page");
          await page.waitForTimeout(150);
          await page.screenshot({
            path: resolve(outDir, `${section.value}-${vp.label}-${scheme}.png`),
            fullPage: vp.width === 390,
            animations: "disabled",
          });
        }
      }
    }
  });
});
