import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { createHash, X509Certificate } from "node:crypto";
import type { Server, Socket } from "node:net";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect, test } from "@playwright/test";
import type { BrowserContext, Page } from "@playwright/test";
import selfsigned from "selfsigned";
import { ANALYTICS_EXTENSION_ID, AnalyticsIngestBatch, ExtensionConfig, ExtensionPairRequest, newId } from "@mos/schemas";
import type { LocalState, NetworkResult } from "../../src/state.ts";

const api = "http://localhost:8787";
const root = fileURLToPath(new URL("../../", import.meta.url));
const temp = join(root, ".tmp");
const screenshots = join(root, ".screenshots");
const webOrigins = new Set(["http://localhost:3000", "http://127.0.0.1:3000"]);
const fakeCode = "ABCD1234";
const invalidCode = "ZZZZ9999";
const fakeToken = "fixture-extension-token";
const fixtureBusinessId = newId("business");
const otherBusinessId = newId("business");
const channelId = "UCabcdefghijklmnopqrstuv";

const fixtures = new Map([
  ["https://www.youtube.com/@sample-studio/videos", "youtube-profile"],
  [`https://studio.youtube.com/channel/${channelId}/analytics/tab-overview/period-default`, "youtube-studio"],
  [`https://studio.youtube.com/channel/${channelId}/videos/upload`, "youtube-studio-content"],
  ["https://studio.youtube.com/video/AaFixture01/analytics/tab-engagement/period-default", "youtube-studio-video"],
  ["https://www.tiktok.com/@challenge_fixture", "captcha"],
  ["https://www.instagram.com/sample_studio/", "instagram-profile"],
]);

const configuration = ExtensionConfig.parse({
  apiVersion: 1,
  schedule: { dailyAtLocal: "07:30" },
  businesses: [
    { businessId: fixtureBusinessId, name: "Negocio de muestra", profiles: [
      { platform: "youtube", profileUrl: "https://www.youtube.com/@sample-studio", handle: "@sample-studio", isOwn: true, enabled: true },
      { platform: "tiktok", profileUrl: "https://www.tiktok.com/@challenge_fixture", handle: "@challenge_fixture", isOwn: false, enabled: true },
      { platform: "tiktok", profileUrl: "https://www.tiktok.com/@blocked_fixture", handle: "@blocked_fixture", isOwn: true, enabled: true },
      { platform: "instagram", profileUrl: "https://www.instagram.com/sample_studio/", handle: "@sample_studio", isOwn: false, enabled: true },
      { platform: "facebook", profileUrl: "https://www.facebook.com/sample_studio", handle: "@sample_studio", isOwn: true, enabled: true },
    ] },
    { businessId: otherBusinessId, name: "Otro negocio de muestra", profiles: [
      { platform: "facebook", profileUrl: "https://www.facebook.com/other_fixture", handle: "@other_fixture", isOwn: true, enabled: true },
    ] },
  ],
});

async function body(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function listenLoopback(server: Server, port: number) {
  const sockets = new Set<Socket>();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return () => new Promise<void>((resolve, reject) => {
    if ("closeIdleConnections" in server && typeof server.closeIdleConnections === "function") {
      server.closeIdleConnections();
    }
    if ("closeAllConnections" in server && typeof server.closeAllConnections === "function") {
      server.closeAllConnections();
    }
    server.close((error) => error ? reject(error) : resolve());
    for (const socket of sockets) socket.destroy();
  });
}

async function startMock() {
  const ingested: Array<{ businessId: string; batch: ReturnType<typeof AnalyticsIngestBatch.parse> }> = [];
  let configReads = 0;
  const server = createServer((request, response) => {
    const json = (code: number, data: object) => {
      response.writeHead(code, { "Content-Type": "application/json", Connection: "close" });
      response.end(JSON.stringify(data));
    };
    void (async () => {
      const { method, url } = request;
      if (method === "GET" && url === "/web") {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end('<!doctype html><html lang="es"><title>Marketing OS · Prueba local</title><h1>Negocio de muestra</h1></html>');
        return;
      }
      if (method === "POST" && url === "/v1/extension/pair") {
        const { code } = ExtensionPairRequest.parse(await body(request));
        if (code !== fakeCode) return json(401, { error: "invalid_code" });
        return json(200, { token: fakeToken, apiBaseUrl: api });
      }
      if (request.headers.authorization !== `Bearer ${fakeToken}`) return json(401, { error: "unauthorized" });
      if (method === "GET" && url === "/v1/extension/config") {
        configReads += 1;
        return json(200, configuration);
      }
      const route = url?.match(/^\/v1\/businesses\/([^/]+)\/analytics\/ingest$/);
      if (method === "POST" && route?.[1]) {
        const batch = AnalyticsIngestBatch.parse(await body(request));
        ingested.push({ businessId: route[1], batch });
        return json(200, { accepted: batch.items.length, snapshotIds: batch.items.map(() => newId("snapshot")), warnings: [] });
      }
      return json(404, { error: "unknown_route" });
    })().catch(() => json(400, { error: "invalid_request" }));
  });
  const close = await listenLoopback(server, 0);
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing mock API address");
  return {
    port: address.port,
    origin: `http://127.0.0.1:${address.port}`,
    ingested,
    configReads: () => configReads,
    close,
  };
}

async function startFixtureServer(mockApiPort: number, onRequest: (url: string, known: boolean) => Promise<void>) {
  const hosts = [...new Set([...fixtures.keys()].map((address) => new URL(address).hostname))];
  const cert = await selfsigned.generate([{ name: "commonName", value: "Marketing OS test fixtures" }], {
    extensions: [{ name: "subjectAltName", altNames: hosts.map((value) => ({ type: 2, value })) }],
  });
  const key = new X509Certificate(cert.cert).publicKey.export({ type: "spki", format: "der" });
  const fingerprint = createHash("sha256").update(key).digest("base64");
  const server = createHttpsServer({ key: cert.private, cert: cert.cert, handshakeTimeout: 5_000 }, (request, response) => {
    void (async () => {
      if (request.url === "/favicon.ico") {
        response.writeHead(204, { Connection: "close" }).end();
        return;
      }
      const url = `https://${request.headers.host}${request.url}`;
      const fixture = fixtures.get(url);
      await Promise.race([
        onRequest(url, Boolean(fixture)).catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
      ]);
      if (!fixture) {
        response.writeHead(404, { Connection: "close" }).end();
        return;
      }
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", Connection: "close" });
      response.end(await readFile(new URL(`../fixtures/${fixture}.html`, import.meta.url)));
    })().catch(() => response.writeHead(500).end());
  });
  const close = await listenLoopback(server, 0);
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing HTTPS fixture address");
  const rules = [
    ...hosts.map((host) => `MAP ${host} 127.0.0.1:${address.port}`),
    `MAP localhost 127.0.0.1:${mockApiPort}`,
  ];
  return {
    args: [
      `--host-resolver-rules=${[...rules, "MAP * ~NOTFOUND", "EXCLUDE 127.0.0.1"].join(", ")}`,
      `--ignore-certificate-errors-spki-list=${fingerprint}`,
      "--no-proxy-server",
    ],
    close,
  };
}

function external<T>(page: Page, id: string, message: object): Promise<T> {
  return page.evaluate(({ id, message }) => new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(id, message, (response: T) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(response);
    });
  }), { id, message });
}

test("pairs and syncs through the local web bridge in Chromium", async () => {
  await mkdir(temp, { recursive: true });
  const userDataDir = await mkdtemp(join(temp, "profile-"));
  let mock: Awaited<ReturnType<typeof startMock>> | undefined;
  let pages: Awaited<ReturnType<typeof startFixtureServer>> | undefined;
  let context: BrowserContext | undefined;
  const visited: string[] = [];
  const unexpected: string[] = [];
  const foreground: boolean[] = [];
  const concurrentTabs: number[] = [];
  try {
    const apiServer = mock = await startMock();
    const fixtureServer = pages = await startFixtureServer(apiServer.port, async (url, known) => {
      if (!known) {
        unexpected.push(url);
        return;
      }
      visited.push(url);
      const worker = context?.serviceWorkers()[0];
      if (!worker) return;
      const tabs = await worker.evaluate(async () => (await chrome.tabs.query({})).filter((tab) => tab.url?.startsWith("https:") || tab.pendingUrl?.startsWith("https:")));
      foreground.push(tabs.some((tab) => tab.active));
      concurrentTabs.push(tabs.length);
    });
    const extension = join(root, "dist");
    const launchBrowser = () => chromium.launchPersistentContext(userDataDir, {
      headless: true,
      channel: "chromium",
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
        ...fixtureServer.args,
      ],
    });
    context = await test.step("Launch Chromium with the unpacked extension", launchBrowser);
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const extensionId = new URL(worker.url()).hostname;
    expect(extensionId).toBe(ANALYTICS_EXTENSION_ID);
    await context.route(/^http:\/\//, async (route) => {
      const address = new URL(route.request().url());
      if (webOrigins.has(address.origin) || address.href === `${api}/web`) {
        await route.fulfill({ response: await route.fetch({ url: `${apiServer.origin}/web` }) });
      } else if (address.origin === api || address.origin === apiServer.origin) {
        await route.continue();
      } else {
        if (route.request().isNavigationRequest()) unexpected.push(address.href);
        await route.abort();
      }
    });

    const options = await context.newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    await expect(options.getByText("Sin emparejar", { exact: true })).toBeVisible();
    await expect(options.getByText("v1.0.0", { exact: true })).toBeVisible();
    const web = await context.newPage();
    await web.goto("http://127.0.0.1:3000");
    await expect(external(web, extensionId, { type: "mos.status" })).resolves.toEqual({ paired: false, lastRunAt: null, lastResults: [] });
    await expect(external(web, extensionId, { type: "mos.sync_now" })).resolves.toEqual({ started: false, reason: "unpaired" });
    await expect(external(web, extensionId, { type: "mos.unpair" })).resolves.toMatchObject({ started: false, reason: "invalid_request" });

    await options.getByLabel("URL de la API local").fill(api);
    await options.getByLabel("Código de emparejamiento").fill(invalidCode);
    await options.getByRole("button", { name: "Emparejar", exact: true }).click();
    await expect(options.getByRole("status").filter({ hasText: "La API rechazó el código" })).toBeVisible();
    await options.getByLabel("Código de emparejamiento").fill(fakeCode);
    await options.getByRole("button", { name: "Emparejar", exact: true }).click();
    await expect(options.getByText("Emparejada", { exact: true })).toBeVisible();
    await expect(options.getByLabel("Hora local")).toHaveValue("07:30");
    await options.getByLabel("Usar otra hora en este navegador").check();
    await options.getByLabel("Hora local").fill("10:45");
    await options.getByRole("button", { name: "Guardar horario" }).click();
    await expect(options.getByText("Horario guardado.")).toBeVisible();
    await expect.poll(() => worker.evaluate(async () => {
      const { dailySlot } = await chrome.storage.local.get("dailySlot");
      return (dailySlot as { time?: string } | undefined)?.time;
    })).toBe("10:45");
    await expect.poll(() => worker.evaluate(async () => Boolean(await chrome.alarms.get("mos.daily")))).toBe(true);

    const popup = await context.newPage();
    await test.step("Keep the popup sized to its content at a 1 by 1 viewport", async () => {
      await popup.setViewportSize({ width: 1, height: 1 });
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      const { scrollWidth, scrollHeight } = await popup.locator("html").evaluate((root) => ({
        scrollWidth: root.scrollWidth,
        scrollHeight: root.scrollHeight,
      }));
      expect(scrollWidth).toBeGreaterThanOrEqual(340);
      expect(scrollHeight).toBeGreaterThan(1);
      await expect(popup.getByRole("heading", { name: "Marketing OS", exact: true })).toBeVisible();
      await expect(popup.getByText("v1.0.0", { exact: true })).toBeVisible();
    });
    await popup.setViewportSize({ width: 360, height: 520 });
    await popup.getByRole("switch", { name: "Leer estadísticas de Facebook" }).focus();
    await popup.keyboard.press("Space");
    await expect(popup.getByText("Preferencia de Facebook guardada.")).toBeVisible();
    await expect(popup.getByRole("switch", { name: "Leer estadísticas de Facebook" })).not.toBeChecked();

    const alternateWeb = await context.newPage();
    await alternateWeb.goto("http://localhost:3000");
    await expect(external(alternateWeb, extensionId, { type: "mos.status" })).resolves.toMatchObject({ paired: true });
    const otherOrigin = await context.newPage();
    await otherOrigin.goto(`${api}/web`);
    expect(await otherOrigin.evaluate(() => typeof globalThis.chrome?.runtime?.sendMessage)).toBe("undefined");

    await worker.evaluate(() => {
      // Exercise the real lower bound of the inter-page delay without random test duration.
      Math.random = () => 0;
      const observed: string[] = [];
      (globalThis as typeof globalThis & { observedNotifications: string[] }).observedNotifications = observed;
      chrome.notifications.create = new Proxy(chrome.notifications.create, {
        apply(target, receiver: unknown, args: [string, chrome.notifications.NotificationOptions]) {
          observed.push(args[0]);
          return Reflect.apply(target, receiver, args);
        },
      });
    });
    await expect(external(web, extensionId, { type: "mos.sync_now", businessId: fixtureBusinessId })).resolves.toEqual({ started: true });
    await expect(external(web, extensionId, { type: "mos.sync_now" })).resolves.toEqual({ started: false, reason: "busy" });
    await expect(popup.getByRole("button", { name: /Actualizando/ })).toBeDisabled();
    await expect.poll(() => apiServer.ingested.length, { timeout: 65_000 }).toBe(1);
    await expect(popup.getByRole("button", { name: "Actualizar ahora" })).toBeEnabled();
    await expect(popup.getByText("Requiere verificación")).toBeVisible();
    await expect(popup.getByText("✓ Correcto")).toHaveCount(2);
    await expect(options.getByText(/4 perfiles recibidos/)).toBeVisible();
    expect(apiServer.configReads()).toBe(2);
    expect(apiServer.ingested[0]).toMatchObject({
      businessId: fixtureBusinessId,
      batch: {
        source: "extension",
        items: [
          { platform: "youtube", status: "ok", accountInsights: { views: 8600 }, posts: [{ views: 3400, avgWatchTimeSec: 68, retentionPct: 61.4 }] },
          { platform: "tiktok", status: "captcha", posts: [] },
          { platform: "tiktok", status: "captcha", posts: [] },
          { platform: "instagram", status: "ok", posts: [{ url: "https://www.instagram.com/reel/FixtureReel/", views: 3500 }] },
        ],
      },
    });
    expect(visited).toEqual([
      "https://www.youtube.com/@sample-studio/videos",
      "https://www.tiktok.com/@challenge_fixture",
      "https://www.instagram.com/sample_studio/",
      `https://studio.youtube.com/channel/${channelId}/analytics/tab-overview/period-default`,
      `https://studio.youtube.com/channel/${channelId}/videos/upload`,
      "https://studio.youtube.com/video/AaFixture01/analytics/tab-engagement/period-default",
    ]);
    expect(unexpected).toEqual([]);
    expect(foreground).not.toContain(true);
    expect(Math.max(...concurrentTabs)).toBe(1);
    const browserCheck = await worker.evaluate(async () => ({
      tabs: (await chrome.tabs.query({ url: "https://*/*" })).length,
      badge: await chrome.action.getBadgeText({}),
      notifications: (globalThis as typeof globalThis & { observedNotifications: string[] }).observedNotifications,
    }));
    expect(browserCheck).toEqual({ tabs: 0, badge: "!", notifications: ["mos-tiktok"] });
    const status = await external<{ paired: boolean; lastRunAt: string; lastResults: NetworkResult[] }>(web, extensionId, { type: "mos.status" });
    expect(status.paired).toBe(true);
    expect(status.lastRunAt).toMatch(/^\d{4}-/);
    expect(status.lastResults).toEqual(expect.arrayContaining([
      { platform: "youtube", profiles: 1, status: "ok" },
      { platform: "tiktok", profiles: 1, status: "captcha" },
    ]));
    expect(JSON.stringify(status)).not.toContain(fakeToken);

    await expect(options.getByRole("heading", { name: "Registro de lecturas" })).toBeVisible();
    await expect(options.locator(".page-list li")).toHaveCount(6);
    for (const page of [popup, options]) {
      const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(accessibility.violations).toEqual([]);
    }
    if (test.info().repeatEachIndex === 0) {
      await mkdir(screenshots, { recursive: true });
      await popup.locator("body").screenshot({ path: join(screenshots, "popup.png") });
      await options.setViewportSize({ width: 1080, height: 860 });
      await options.screenshot({ path: join(screenshots, "options.png"), fullPage: true });
    }

    await worker.evaluate(async () => {
      const state = await chrome.storage.local.get<LocalState>(["history", "preferences"]);
      if (!state.history?.[0]) throw new Error("Missing test run");
      const beforeShutdown = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
      await chrome.storage.local.set({
        history: [{ ...state.history[0], startedAt: beforeShutdown, finishedAt: beforeShutdown }],
        preferences: { ...state.preferences, enabled: { facebook: false, instagram: false, tiktok: false, youtube: false } },
      });
    });
    await test.step("Close Chromium before simulating a browser restart", async () => {
      const closing = context;
      context = undefined;
      await closing?.close();
    });
    context = await test.step("Reopen Chromium with the same profile disk state", async () => {
      try {
        return await launchBrowser();
      } catch {
        // On Windows, Chromium can hold the profile directory briefly after CDP close.
        await new Promise((resolve) => setTimeout(resolve, 500));
        return launchBrowser();
      }
    });
    const restartedOptions = await context.newPage();
    await restartedOptions.goto(`chrome-extension://${extensionId}/options.html`);
    await expect(restartedOptions.getByText("Al abrir el navegador · 0 perfiles recibidos")).toBeVisible({ timeout: 12_000 });
    expect(apiServer.configReads()).toBe(3);

    await restartedOptions.getByRole("button", { name: "Desemparejar", exact: true }).click();
    await expect(restartedOptions.getByText("Sin emparejar", { exact: true })).toBeVisible();
    const restartedWorker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker", { timeout: 10_000 });
    const cleanup = await restartedWorker.evaluate(async () => ({
      paired: Boolean((await chrome.storage.local.get("connection")).connection),
      alarm: Boolean(await chrome.alarms.get("mos.daily")),
      history: (await chrome.storage.local.get<LocalState>("history")).history,
    }));
    expect(cleanup).toEqual({ paired: false, alarm: false, history: undefined });
  } finally {
    await test.step("Close the fixture servers and Chromium profile", async () => {
      try {
        await context?.close().catch(() => undefined);
        context = undefined;
        await Promise.allSettled([mock?.close(), pages?.close()]);
      } finally {
        const directory = relative(temp, userDataDir);
        if (directory.startsWith("profile-") && !directory.includes(sep)) {
          await rm(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
        }
      }
    });
  }
});
