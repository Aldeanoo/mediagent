import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import WebsiteStudioPage from "../app/app/website/page.tsx";

const { latestWebsiteBuild, buildWebsite, websiteZipUrl, listIntegrations, saveUmamiConfig } = vi.hoisted(() => ({
  latestWebsiteBuild: vi.fn(),
  buildWebsite: vi.fn(),
  websiteZipUrl: vi.fn(),
  listIntegrations: vi.fn(),
  saveUmamiConfig: vi.fn(),
}));

vi.mock("next/navigation", () => import("./history-search-params.ts"));
vi.mock("@/components/providers/workspace-provider", () => ({
  useWorkspace: () => ({
    activeBusinessId: "fuoco-test",
    activeBundle: null,
    isMock: false,
    loading: false,
    refreshAll: vi.fn(),
  }),
}));
vi.mock("@/lib/api", () => ({
  api: { latestWebsiteBuild, buildWebsite, websiteZipUrl, listIntegrations, saveUmamiConfig },
}));

beforeEach(() => {
  window.history.replaceState(null, "", "/app/website");
  vi.resetAllMocks();
  listIntegrations.mockResolvedValue([]);
});

it("does not trigger a build on mount and requires confirmation before generating or retrying", async () => {
  const user = userEvent.setup();
  latestWebsiteBuild.mockResolvedValueOnce(null).mockResolvedValue({
    jobId: "job-1",
    status: "completed",
    progress: 1,
    result: {
      projectDir: "website/job-1",
      distDir: "website/job-1/dist",
      pages: ["/"],
      sizeBytes: 1200,
      zipSizeBytes: 1000,
      zipLocation: "remote",
      warnings: [],
      builtAt: "2026-12-11T08:00:00.000Z",
    },
  });
  buildWebsite
    .mockRejectedValueOnce(new Error("La conexión se interrumpió."))
    .mockResolvedValueOnce({ jobId: "job-1", status: "queued" });

  render(<WebsiteStudioPage />);

  const submit = screen.getByRole("button", { name: "Generar sitio web" });
  await waitFor(() => expect(submit).toBeEnabled());
  expect(buildWebsite).not.toHaveBeenCalled();

  await user.selectOptions(screen.getByLabelText("Idioma del sitio"), "it");
  await user.click(submit);

  // Confirmation dialog appears before any build request is sent
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Confirmar generación del sitio");
  expect(dialog).toHaveTextContent("Italiano");
  expect(dialog).toHaveTextContent("No incluida (desactivada)");
  expect(buildWebsite).not.toHaveBeenCalled();

  // Cancelling does not trigger buildWebsite
  await user.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(buildWebsite).not.toHaveBeenCalled();

  // Confirming triggers buildWebsite; retrying keeps the idempotency key
  await user.click(submit);
  await user.click(await screen.findByRole("button", { name: "Generar sitio" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("La conexión se interrumpió.");

  await user.click(submit);
  await user.click(await screen.findByRole("button", { name: "Generar sitio" }));

  expect(await screen.findByRole("button", { name: /descargar ZIP/i })).toBeEnabled();
  expect(screen.getByText(/proyecto Astro editable/)).toBeVisible();
  expect(websiteZipUrl).not.toHaveBeenCalled();
  websiteZipUrl.mockResolvedValue({ location: "local" });
  await user.click(screen.getByRole("button", { name: /descargar ZIP/i }));
  await waitFor(() => expect(websiteZipUrl).toHaveBeenCalledWith("fuoco-test", "job-1"));
  expect(buildWebsite).toHaveBeenCalledTimes(2);
  expect(buildWebsite.mock.calls[0]).toEqual(["fuoco-test", { locale: "it" }, expect.any(String)]);
  expect(buildWebsite.mock.calls[1]).toEqual(buildWebsite.mock.calls[0]);
});

it("opens Analítica web from the page bar, saves Umami Cloud config, and queues website rebuild", async () => {
  const user = userEvent.setup();
  latestWebsiteBuild.mockResolvedValue(null);
  saveUmamiConfig.mockResolvedValue({
    umami: {
      enabled: true,
      mode: "cloud",
      websiteId: "22222222-2222-4222-8222-222222222222",
      scriptUrl: "https://cloud.umami.is/script.js",
      apiBaseUrl: "https://api.umami.is/v1",
      domain: "fuocolento.example",
    },
    integration: {
      provider: "umami",
      status: "connected",
      mode: "umami_cloud",
      configuredOnServer: true,
      missingEnv: [],
      websiteId: "22222222-2222-4222-8222-222222222222",
      hasCredentials: true,
    },
    rebuildJobId: "job-rebuild-1",
    message: "Umami activado y recompilación del sitio web en cola.",
  });

  render(<WebsiteStudioPage />);

  // Compilación is the default view; the Umami block waits in its own sub-view.
  expect(screen.getByRole("link", { name: "Compilación" })).toHaveAttribute("aria-current", "page");
  expect(screen.queryByRole("switch", { name: /Activar analítica web con Umami/i })).not.toBeInTheDocument();
  await user.click(screen.getByRole("link", { name: "Analítica web" }));
  expect(window.location.search).toBe("?tab=umami");
  expect(screen.getByRole("heading", { name: "Analítica Umami" })).toBeVisible();

  await user.click(screen.getByRole("switch", { name: /Activar analítica web con Umami/i }));
  await user.type(
    screen.getByLabelText(/ID del sitio \(UUID\)/i),
    "22222222-2222-4222-8222-222222222222"
  );
  await user.type(screen.getByLabelText(/Clave de API de Umami Cloud/i), "api_test_key_123");

  expect(
    screen.getByText(/https:\/\/cloud\.umami\.is\/script\.js/)
  ).toBeVisible();

  await user.click(screen.getByRole("button", { name: /Guardar Umami y recompilar sitio/i }));
  await waitFor(() => expect(saveUmamiConfig).toHaveBeenCalledTimes(1));
  expect(saveUmamiConfig).toHaveBeenCalledWith(
    "fuoco-test",
    expect.objectContaining({
      enabled: true,
      mode: "cloud",
      websiteId: "22222222-2222-4222-8222-222222222222",
      apiKey: "api_test_key_123",
      rebuild: true,
    })
  );
  expect(await screen.findByText(/Umami activado/)).toBeVisible();
});

it("opens Analítica web from an older #umami link without adding a history entry", async ({ onTestFinished }) => {
  const scrollIntoView = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: scrollIntoView, configurable: true });
  onTestFinished(() => { Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView"); });
  latestWebsiteBuild.mockResolvedValue(null);
  window.history.replaceState(null, "", "/app/website#umami");
  const entries = window.history.length;
  render(<WebsiteStudioPage />);

  expect(await screen.findByRole("switch", { name: /Activar analítica web con Umami/i })).toBeVisible();
  expect(screen.getByRole("link", { name: "Analítica web" })).toHaveAttribute("aria-current", "page");
  expect(window.location.search).toBe("?tab=umami");
  expect(window.history.length).toBe(entries);
  await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" }));

  // Leaving the view drops #umami, so following an older #umami link again reopens it.
  await userEvent.setup().click(screen.getByRole("link", { name: "Compilación" }));
  expect(`${window.location.search}${window.location.hash}`).toBe("?tab=build");
  window.location.hash = "umami";
  await waitFor(() => expect(window.location.search).toBe("?tab=umami"));
  expect(screen.getByRole("link", { name: "Analítica web" })).toHaveAttribute("aria-current", "page");
});
