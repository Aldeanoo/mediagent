import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newId, type AnalyticsReport } from "@mos/schemas";
import { beforeEach, expect, it, vi } from "vitest";
import AnalyticsPage from "../app/app/analytics/page.tsx";
import { editorialMarkdown } from "../components/analytics/report-format.ts";

const { analyticsReport, confirmManualPreparation, workspace, downloadText } = vi.hoisted(() => ({
  analyticsReport: vi.fn(), confirmManualPreparation: vi.fn(), downloadText: vi.fn(),
  workspace: { activeBusinessId: "", isMock: false, loading: false },
}));
vi.mock("@/components/providers/workspace-provider", () => ({ useWorkspace: () => workspace }));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/api.ts")>(), api: { analyticsReport, confirmManualPreparation },
}));
vi.mock("@/components/analytics/report-format", async (importOriginal) => ({
  ...await importOriginal<typeof import("../components/analytics/report-format.ts")>(), downloadText,
}));

// Declared synthetic dashboard fixture, separate from the demo store.
const businessId = newId("business");
const otherId = newId("business");
const contentId = newId("content");
const revisionId = newId("revision");
const at = "2026-07-14T12:00:00.000Z";
const period = { start: "2026-06-14T12:00:00.000Z", end: at };
const reading = { source: "Umami", checkedAt: at } as const;
const fixture: AnalyticsReport = {
  businessId, businessName: "Negocio de prueba", generatedAt: at, period,
  traffic: { ...reading, status: "ready", siteId: "11111111-1111-4111-8111-111111111111",
    metrics: { pageviews: 42, visitors: 19, visits: 21, bounces: 8, totaltime: 120.5 } },
  operations: { source: "Marketing OS", pieces: [{
    id: contentId, title: "Reel de prueba", campaignId: newId("campaign"), kind: "reel", status: "approved", createdAt: at, updatedAt: at,
  }], renders: [], jobs: [] },
  social: { status: "disabled" },
  manualPreparation: { status: "ready", language: "it", approvedRevisions: [{ contentId, revisionId, number: 2, title: "Reel de prueba" }] },
};

beforeEach(() => {
  vi.resetAllMocks();
  workspace.activeBusinessId = businessId;
  workspace.isMock = false;
});

it("queries the active business, displays the source and exports the visible figures with timestamps and trace IDs", async () => {
  const user = userEvent.setup();
  analyticsReport.mockResolvedValue(fixture);
  render(<AnalyticsPage />);
  expect(await screen.findByText("Páginas vistas")).toBeVisible();
  expect(screen.getByText("42")).toBeVisible();
  expect(screen.getByText(/Umami · Consulta/)).toBeVisible();
  expect(screen.getByText(/Operaciones editoriales/)).toBeVisible();
  expect(screen.getByText(/Métricas de redes desactivadas/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Descargar informe" }));
  expect(downloadText).toHaveBeenCalledWith(
    expect.stringContaining(businessId), expect.stringContaining("Páginas vistas · 42"), expect.stringContaining("text/markdown"),
  );
  const report = editorialMarkdown(fixture);
  expect(report).toContain(period.start);
  expect(report).toContain("Fuente · Umami · Consulta · " + at);
  expect(report).toContain(contentId);
  await user.selectOptions(screen.getByLabelText("Periodo"), "7");
  expect(analyticsReport).toHaveBeenLastCalledWith(businessId, "7");
});

it.each([
  [{ ...reading, status: "disconnected" }, "Umami sin conectar"],
  [{ ...reading, status: "error", reason: "access" }, "Umami rechazó el acceso"],
  [{ ...reading, status: "empty", siteId: "11111111-1111-4111-8111-111111111111" }, "Umami no registró actividad"],
] as const)("keeps editorial records visible when web traffic is not available (%j)", async (traffic, message) => {
  analyticsReport.mockResolvedValue({ ...fixture, traffic });
  render(<AnalyticsPage />);
  expect(await screen.findByText(new RegExp(message))).toBeVisible();
  expect(screen.queryByText("Páginas vistas")).toBeNull();
  expect(screen.getByText(/Piezas vinculadas al periodo · 1/)).toBeVisible();
});

it("drops a pending response when the user changes businesses", async () => {
  let resolveFirst: (report: AnalyticsReport) => void = () => undefined;
  analyticsReport.mockImplementationOnce(() => new Promise<AnalyticsReport>((resolve) => { resolveFirst = resolve; }))
    .mockResolvedValueOnce({ ...fixture, businessId: otherId, businessName: "Segundo negocio" });
  const { rerender } = render(<AnalyticsPage />);
  workspace.activeBusinessId = otherId;
  rerender(<AnalyticsPage />);
  expect(await screen.findByText("Segundo negocio")).toBeVisible();
  await act(async () => { resolveFirst(fixture); });
  expect(screen.queryByText("Negocio de prueba")).toBeNull();
  expect(analyticsReport.mock.calls).toEqual([[businessId, "30"], [otherId, "30"]]);
});

it("shows a disconnected demo without loading any demo metrics", () => {
  workspace.isMock = true;
  render(<AnalyticsPage />);
  expect(screen.getByRole("status")).toHaveTextContent("Modo demostración");
  expect(analyticsReport).not.toHaveBeenCalled();
});

it("sends the approved revision and an explicit manual confirmation, then exposes the receipt", async () => {
  const user = userEvent.setup();
  analyticsReport.mockResolvedValue(fixture);
  const receipt = {
    id: newId("publication"), businessId, contentId, revisionId, platform: "instagram", scheduledFor: at,
    status: "prepared", confirmedAt: at, confirmedBy: "fixture-user", copy: "È pronto", contentVersion: 1,
  };
  confirmManualPreparation.mockResolvedValue(receipt);
  render(<AnalyticsPage />);
  await user.selectOptions(await screen.findByLabelText("Revisión aprobada"), revisionId);
  await user.selectOptions(screen.getByLabelText("Plataforma"), "instagram");
  fireEvent.change(screen.getByLabelText("Fecha prevista (UTC)"), { target: { value: "2026-07-14T12:00" } });
  await user.type(screen.getByLabelText("Texto de publicación (it)"), "È pronto");
  await user.click(screen.getByRole("button", { name: "Confirmar preparación" }));
  expect(confirmManualPreparation).not.toHaveBeenCalled();
  await user.click(screen.getByLabelText("Confirmo esta preparación para publicación manual."));
  await user.click(screen.getByRole("button", { name: "Confirmar preparación" }));
  expect(confirmManualPreparation).toHaveBeenCalledWith(businessId, {
    contentId, revisionId, platform: "instagram", scheduledFor: at, copy: "È pronto", confirmed: true,
  });
  await user.click(await screen.findByRole("button", { name: "Descargar comprobante" }));
  expect(downloadText).toHaveBeenCalledWith(`preparacion-${receipt.id}.json`, JSON.stringify(receipt, null, 2), "application/json");
});
