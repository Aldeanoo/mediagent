import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  newId,
  type AnalyticsReport,
  type Business,
  type SocialAnalyticsResponse,
  type WebAnalyticsResponse,
} from "@mos/schemas";
import { beforeEach, expect, it, vi } from "vitest";
import AnalyticsPage from "../app/app/analytics/page.tsx";
import { editorialMarkdown } from "../components/analytics/report-format.ts";

const {
  analyticsReport,
  socialAnalytics,
  webAnalytics,
  confirmManualPreparation,
  workspace,
  downloadText,
} = vi.hoisted(() => ({
  analyticsReport: vi.fn(),
  socialAnalytics: vi.fn(),
  webAnalytics: vi.fn(),
  confirmManualPreparation: vi.fn(),
  downloadText: vi.fn(),
  workspace: {
    activeBusinessId: "",
    activeBundle: null as { business: Business } | null,
    isMock: false,
    loading: false,
    refreshAll: vi.fn(),
  },
}));

vi.mock("next/navigation", () => import("./history-search-params.ts"));
vi.mock("@/components/providers/workspace-provider", () => ({
  useWorkspace: () => workspace,
  useActiveBundleOptional: () => null,
}));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api.ts")>()),
  api: { analyticsReport, socialAnalytics, webAnalytics, confirmManualPreparation },
}));
vi.mock("@/components/analytics/report-format", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../components/analytics/report-format.ts")>()),
  downloadText,
}));

// Declared synthetic dashboard fixture, separate from the demo store.
const businessId = newId("business");
const otherId = newId("business");
const contentId = newId("content");
const revisionId = newId("revision");
const at = "2026-07-14T12:00:00.000Z";
const period = { start: "2026-06-14T12:00:00.000Z", end: at };
const reading = { source: "Umami", checkedAt: at } as const;

const fixtureBusiness: Business = {
  id: businessId,
  slug: "negocio-de-prueba",
  name: "Negocio de prueba",
  sector: "Pizzería",
  location: { city: "Valencia", country: "ES" },
  languages: { ui: "es", content: "it" },
  contact: { social: {} },
  goals: [],
  channels: [],
  pending: [],
  socialLinks: {
    instagram: "https://instagram.com/negocioprueba",
    youtube: "https://youtube.com/@negocioprueba",
  },
  isExample: false,
  createdAt: at,
  updatedAt: at,
  version: 1,
};

const fixture: AnalyticsReport = {
  businessId,
  businessName: "Negocio de prueba",
  generatedAt: at,
  period,
  traffic: {
    ...reading,
    status: "ready",
    siteId: "11111111-1111-4111-8111-111111111111",
    metrics: { pageviews: 42, visitors: 19, visits: 21, bounces: 8, totaltime: 120.5 },
  },
  operations: {
    source: "Marketing OS",
    pieces: [
      {
        id: contentId,
        title: "Reel de prueba",
        campaignId: newId("campaign"),
        kind: "reel",
        status: "ready",
        createdAt: at,
        updatedAt: at,
      },
    ],
    renders: [],
    jobs: [],
  },
  social: { status: "disabled" },
  manualPreparation: {
    status: "ready",
    language: "it",
    inUseRevisions: [{ contentId, revisionId, number: 2, title: "Reel de prueba" }],
  },
};

const fixtureSocial: SocialAnalyticsResponse = {
  businessId,
  generatedAt: at,
  isExample: false,
  period: { ...period, days: 30 },
  socialLinks: fixtureBusiness.socialLinks ?? {},
  integrations: [
    {
      provider: "youtube",
      status: "public_only",
      mode: "public_api_key",
      configuredOnServer: true,
      missingEnv: [],
      profileUrl: "https://youtube.com/@negocioprueba",
      hasCredentials: false,
    },
  ],
  summary: {
    followers: { current: 540, previous: 500, deltaPct: 8 },
    reach: { current: 3200, previous: 2500, deltaPct: 28 },
    impressions: { current: 4100, previous: 3500, deltaPct: 17.1 },
    views: { current: 3900, previous: 3000, deltaPct: 30 },
    interactions: { current: 245, previous: 200, deltaPct: 22.5 },
    avgRetentionPct: 48.2,
  },
  daily: [],
  byPlatform: [],
  topPosts: [
    {
      id: newId("snapshot"),
      businessId,
      contentId,
      provider: "youtube",
      source: "public_api",
      externalId: "yt_1",
      title: "Reel de prueba",
      views: 3900,
      interactions: 245,
      capturedAt: at,
    },
  ],
};

const fixtureWebReady: WebAnalyticsResponse = {
  businessId,
  generatedAt: at,
  isExample: false,
  source: "Umami",
  period: { ...period, days: 30 },
  status: "ready",
  mode: "cloud",
  siteId: "11111111-1111-4111-8111-111111111111",
  metrics: {
    visitors: 19,
    visits: 21,
    pageviews: 42,
    bounces: 8,
    bounceRate: 38.1,
    totaltime: 120.5,
    avgDurationSec: 6,
  },
  timeseries: [],
  topPages: [{ label: "/", value: 30 }],
  referrers: [{ label: "instagram.com", value: 12 }],
  countries: [{ label: "ES", value: 19 }],
  devices: [{ label: "Móvil", value: 15 }],
};

beforeEach(() => {
  window.history.replaceState(null, "", "/app/analytics");
  vi.resetAllMocks();
  workspace.activeBusinessId = businessId;
  workspace.activeBundle = { business: fixtureBusiness };
  workspace.isMock = false;
  socialAnalytics.mockResolvedValue(fixtureSocial);
  webAnalytics.mockResolvedValue(fixtureWebReady);
});

it("queries the active business, displays Resumen/Redes sociales/Web tabs and exports the visible figures", async () => {
  const user = userEvent.setup();
  analyticsReport.mockResolvedValue(fixture);
  render(<AnalyticsPage />);

  expect(await screen.findByText("Visitantes web")).toBeVisible();
  expect(screen.getByText("19")).toBeVisible();
  expect(screen.getByText(/42 páginas vistas \(Umami\)/)).toBeVisible();
  expect(screen.getByText(/Operaciones editoriales/)).toBeVisible();

  await user.click(screen.getByRole("button", { name: "Descargar informe" }));
  expect(downloadText).toHaveBeenCalledWith(
    expect.stringContaining(businessId),
    expect.stringContaining("Páginas vistas · 42"),
    expect.stringContaining("text/markdown")
  );
  const report = editorialMarkdown(fixture, fixtureSocial, fixtureWebReady);
  expect(report).toContain(period.start);
  expect(report).toContain("Fuente · Umami · Consulta · " + at);
  expect(report).toContain(contentId);

  // Switch to Redes sociales tab and verify Importar estadísticas & linked post
  await user.click(screen.getByRole("link", { name: "Redes sociales" }));
  expect(await screen.findByText("Importar estadísticas")).toBeVisible();
  expect(screen.getByRole("link", { name: "Ver en el estudio de contenido" })).toHaveAttribute(
    "href",
    `/app/studio/${contentId}`
  );

  // Switch to Web tab and verify Umami metrics
  await user.click(screen.getByRole("link", { name: "Web" }));
  expect(await screen.findByText("Páginas principales")).toBeVisible();
  expect(screen.getByText("España")).toBeVisible();

  await user.selectOptions(screen.getByLabelText("Periodo"), "7");
  expect(analyticsReport).toHaveBeenLastCalledWith(businessId, "7");
  expect(socialAnalytics).toHaveBeenLastCalledWith(businessId, "7");
  expect(webAnalytics).toHaveBeenLastCalledWith(businessId, "7");
});

it.each([
  ["disconnected", undefined, "Analítica web \\(Umami\\) sin conectar"],
  ["error", "access", "Umami rechazó el acceso"],
  ["empty", undefined, "Umami conectado, sin visitas en este periodo"],
] as const)(
  "keeps editorial records visible and shows honest web state when Umami is %s",
  async (status, reason, message) => {
    const user = userEvent.setup();
    analyticsReport.mockResolvedValue({
      ...fixture,
      traffic:
        status === "error"
          ? { ...reading, status: "error", reason: "access" }
          : status === "empty"
            ? { ...reading, status: "empty", siteId: "11111111-1111-4111-8111-111111111111" }
            : { ...reading, status: "disconnected" },
    });
    webAnalytics.mockResolvedValue({
      ...fixtureWebReady,
      status,
      reason,
      metrics: undefined,
    });
    render(<AnalyticsPage />);

    expect(await screen.findByText(/Piezas vinculadas al periodo · 1/)).toBeVisible();
    await user.click(screen.getByRole("link", { name: "Web" }));
    expect(await screen.findByText(new RegExp(message))).toBeVisible();
  }
);

it("drops a pending response when the user changes businesses", async () => {
  let resolveFirst: (report: AnalyticsReport) => void = () => undefined;
  analyticsReport
    .mockImplementationOnce(
      () =>
        new Promise<AnalyticsReport>((resolve) => {
          resolveFirst = resolve;
        })
    )
    .mockResolvedValueOnce({ ...fixture, businessId: otherId, businessName: "Segundo negocio" });
  const { rerender } = render(<AnalyticsPage />);
  workspace.activeBusinessId = otherId;
  workspace.activeBundle = { business: { ...fixtureBusiness, id: otherId, name: "Segundo negocio" } };
  rerender(<AnalyticsPage />);
  expect(await screen.findByText("Segundo negocio")).toBeVisible();
  await act(async () => {
    resolveFirst(fixture);
  });
  expect(screen.queryByText("Negocio de prueba")).toBeNull();
  expect(analyticsReport.mock.calls).toEqual([
    [businessId, "30"],
    [otherId, "30"],
  ]);
});

it("labels demo mode clearly as Ejemplo while allowing interactive exploration", async () => {
  workspace.isMock = true;
  analyticsReport.mockResolvedValue(fixture);
  socialAnalytics.mockResolvedValue({ ...fixtureSocial, isExample: true });
  render(<AnalyticsPage />);
  expect(screen.getByText(/Modo demostración/)).toBeVisible();
  expect(await screen.findAllByText("Ejemplo")).not.toHaveLength(0);
});

it("sends the version in use and an explicit manual confirmation, then exposes the receipt", async () => {
  const user = userEvent.setup();
  analyticsReport.mockResolvedValue(fixture);
  const receipt = {
    id: newId("publication"),
    businessId,
    contentId,
    revisionId,
    platform: "instagram",
    scheduledFor: at,
    status: "prepared",
    confirmedAt: at,
    confirmedBy: "fixture-user",
    copy: "È pronto",
    contentVersion: 1,
  };
  confirmManualPreparation.mockResolvedValue(receipt);
  render(<AnalyticsPage />);
  await user.selectOptions(await screen.findByLabelText("Versión en uso"), revisionId);
  await user.selectOptions(screen.getByLabelText("Plataforma"), "instagram");
  fireEvent.change(screen.getByLabelText("Fecha prevista (UTC)"), {
    target: { value: "2026-07-14T12:00" },
  });
  await user.type(screen.getByLabelText("Texto de publicación (it)"), "È pronto");
  await user.click(screen.getByRole("button", { name: "Confirmar preparación" }));
  expect(confirmManualPreparation).not.toHaveBeenCalled();
  await user.click(screen.getByLabelText("Confirmo esta preparación para publicación manual."));
  await user.click(screen.getByRole("button", { name: "Confirmar preparación" }));
  expect(confirmManualPreparation).toHaveBeenCalledWith(businessId, {
    contentId,
    revisionId,
    platform: "instagram",
    scheduledFor: at,
    copy: "È pronto",
    confirmed: true,
  });
  await user.click(await screen.findByRole("button", { name: "Descargar comprobante" }));
  expect(downloadText).toHaveBeenCalledWith(
    `preparacion-${receipt.id}.json`,
    JSON.stringify(receipt, null, 2),
    "application/json"
  );
});

it("supports Umami range presets, comparison toggle, extended filters, and metric views in Web tab", async () => {
  const user = userEvent.setup();
  analyticsReport.mockResolvedValue(fixture);
  webAnalytics.mockResolvedValue({
    ...fixtureWebReady,
    activeVisitors: 4,
    browsers: [{ label: "Safari", value: 12 }],
    operatingSystems: [{ label: "iOS", value: 12 }],
    events: [{ label: "click_reservar", value: 5 }],
  });

  render(<AnalyticsPage />);
  await user.click(await screen.findByRole("link", { name: "Web" }));

  expect(await screen.findByText("4 activos ahora")).toBeVisible();
  expect(screen.getByText("Navegadores")).toBeVisible();
  expect(screen.getByText("Sistemas operativos")).toBeVisible();
  expect(screen.getByText("Eventos")).toBeVisible();

  await user.click(screen.getByRole("radio", { name: "24 h" }));
  expect(webAnalytics).toHaveBeenLastCalledWith(
    businessId,
    expect.objectContaining({ range: "24h" })
  );
  expect(window.location.search).toContain("range=24h");

  await user.click(screen.getByRole("button", { name: /Filtros Umami/i }));
  await user.type(screen.getByLabelText("UTM Source"), "instagram");
  await user.selectOptions(screen.getByLabelText("Dispositivo"), "mobile");
  await user.click(screen.getByRole("button", { name: "Aplicar filtros" }));

  expect(webAnalytics).toHaveBeenLastCalledWith(
    businessId,
    expect.objectContaining({ device: "mobile", utmSource: "instagram" })
  );
  expect(window.location.search).toContain("device=mobile");
  expect(window.location.search).toContain("utmSource=instagram");

  // The Web filters leave the URL with the Web view and come back with it.
  await user.click(screen.getByRole("link", { name: "Resumen" }));
  expect(window.location.search).toBe("?tab=resumen");
  await act(async () => window.history.back());
  expect(await screen.findByText("4 activos ahora")).toBeVisible();
  expect(window.location.search).toContain("tab=web");
  expect(window.location.search).toContain("device=mobile");
});

it.each([
  ["redes", "Redes sociales", "Importar estadísticas"],
  ["web", "Web", "Páginas principales"],
  ["nope", "Resumen", "Visitantes web"],
] as const)("opens the ?tab=%s link on %s", async (tab, label, text) => {
  analyticsReport.mockResolvedValue(fixture);
  window.history.replaceState(null, "", `/app/analytics?tab=${tab}`);
  render(<AnalyticsPage />);

  const bar = screen.getByRole("navigation", { name: "Secciones de analíticas" });
  expect(within(bar).getByRole("link", { name: label })).toHaveAttribute("aria-current", "page");
  expect(await screen.findByRole("region", { name: label })).toHaveTextContent(text);
});
