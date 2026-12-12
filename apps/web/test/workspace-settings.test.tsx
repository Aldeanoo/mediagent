import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { newId, type BusinessBundle, type Job } from "@mos/schemas";
import SettingsPage from "../app/app/settings/page.tsx";
import { WorkspaceProvider, useWorkspace } from "../components/providers/workspace-provider.tsx";
import { useProfileGate } from "../components/workspace/missing-profile-notice.tsx";
import { api, ApiClientError } from "../lib/api.ts";
import { createInitialMockState } from "../lib/mock-data.ts";

const { router } = vi.hoisted(() => ({ router: { replace: vi.fn() } }));
vi.mock("next/navigation", async () => ({
  ...await import("./history-search-params.ts"),
  useRouter: () => router,
  usePathname: () => "/app/settings",
}));
vi.mock("@/lib/env", () => ({
  isMockMode: () => true,
  getApiBaseUrl: () => "http://127.0.0.1:8787",
}));
vi.mock("@/lib/api", async (load) => ({
  ...await load<typeof import("../lib/api.ts")>(),
  api: {
    listBusinesses: vi.fn(),
    getBusiness: vi.fn(),
    listJobs: vi.fn(),
    listNotifications: vi.fn(),
    updateBusiness: vi.fn(),
    updateBrand: vi.fn(),
    updatePreferences: vi.fn(),
    computeCapabilities: vi.fn(),
  },
}));

function fixture(name: string): BusinessBundle {
  const demo = createInitialMockState().businesses[0]!;
  const businessId = newId("business");
  return {
    business: { ...demo.business, id: businessId, name },
    brand: { ...demo.brand, businessId, tone: "Tono " + name, version: 3 },
    preferences: { ...demo.preferences, businessId },
  };
}

function Harness() {
  const { activeBusinessId, selectBusiness, businesses, jobs, refreshAll } = useWorkspace();
  return (
    <>
      <select aria-label="Negocio" value={activeBusinessId ?? ""} onChange={(e) => selectBusiness(e.target.value)}>
        <option value="">Elige</option>
        {businesses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <button onClick={() => void refreshAll()}>Recargar desde el servidor</button>
      <ul>{jobs.map((job) => <li key={job.id}>{job.progressLabel}</li>)}</ul>
      <SettingsPage />
    </>
  );
}

beforeEach(() => {
  window.history.replaceState(null, "", "/app/settings");
  localStorage.clear();
  vi.resetAllMocks();
  vi.mocked(api.listJobs).mockResolvedValue([]);
  vi.mocked(api.listNotifications).mockResolvedValue([]);
});

it("clears forms on selection, ignores late profile and jobs, and saves the matching versions", async () => {
  const first = fixture("Primero");
  const slow = fixture("Lento");
  const last = fixture("Último");
  const bundle = Promise.withResolvers<BusinessBundle>();
  const jobs = Promise.withResolvers<Job[]>();
  vi.mocked(api.listBusinesses).mockResolvedValue([first.business, slow.business, last.business]);
  vi.mocked(api.getBusiness).mockImplementation(async (id) => {
    if (id === slow.business.id) return bundle.promise;
    return id === last.business.id ? last : first;
  });
  vi.mocked(api.listJobs).mockImplementation(async (id) => id === slow.business.id ? jobs.promise : []);
  vi.mocked(api.updateBusiness).mockResolvedValue({ ...last.business, version: last.business.version + 1 });
  vi.mocked(api.updateBrand).mockResolvedValue({ ...last.brand, version: last.brand.version + 1 });

  render(<WorkspaceProvider><Harness /></WorkspaceProvider>);
  const profile = await screen.findByRole("textbox", { name: "Nombre del negocio" });
  fireEvent.change(profile, { target: { value: "Borrador privado" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Negocio" }), { target: { value: slow.business.id } });
  expect(screen.queryByDisplayValue("Borrador privado")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Guardar cambios" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("combobox", { name: "Negocio" }), { target: { value: last.business.id } });
  const user = userEvent.setup();
  await user.click(await screen.findByRole("link", { name: "Marca" }));
  expect(await screen.findByDisplayValue("Tono Último")).toBeInTheDocument();

  const lateJob = { ...createInitialMockState().jobs[0]!, businessId: slow.business.id, progressLabel: "Trabajo ajeno" };
  await act(async () => { bundle.resolve(slow); jobs.resolve([lateJob]); });
  expect(screen.queryByText("Trabajo ajeno")).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue("Tono Lento")).not.toBeInTheDocument();

  await user.click(screen.getByRole("link", { name: "Negocio" }));
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await user.click(screen.getByRole("link", { name: "Marca" }));
  fireEvent.click(screen.getByRole("button", { name: "Guardar tono de marca" }));
  expect(api.updateBusiness).toHaveBeenCalledWith(last.business.id,
    expect.objectContaining({ name: "Último", expectedVersion: last.business.version, goals: last.business.goals, channels: last.business.channels }));
  expect(api.updateBrand).toHaveBeenCalledWith(last.business.id,
    expect.objectContaining({ tone: "Tono Último", expectedVersion: last.brand.version, colors: last.brand.colors, protagonists: last.brand.protagonists }));
  await screen.findByText("Identidad de marca actualizada.");
});

it("shows only the active business's available compute destinations and keeps local as default", async () => {
  const first = fixture("Primero");
  const last = fixture("Último");
  const late = Promise.withResolvers<Awaited<ReturnType<typeof api.computeCapabilities>>>();
  const unavailable = {
    local: { available: false },
    modal: { available: false, types: [], reason: "Modal sin proveedor activo." },
    colab: { available: false, types: [], reason: "Colab sin proveedor activo." },
  };
  vi.mocked(api.listBusinesses).mockResolvedValue([first.business, last.business]);
  vi.mocked(api.getBusiness).mockImplementation(async (id) => id === first.business.id ? first : last);
  vi.mocked(api.computeCapabilities).mockImplementation(async (id) => id === first.business.id ? late.promise : unavailable);
  const user = userEvent.setup();
  render(<WorkspaceProvider><Harness /></WorkspaceProvider>);
  await user.click(await screen.findByRole("link", { name: "Cómputo" }));
  expect(api.computeCapabilities).toHaveBeenCalledWith(first.business.id);
  fireEvent.change(screen.getByRole("combobox", { name: "Negocio" }), { target: { value: last.business.id } });
  await screen.findByDisplayValue("Último");
  await user.click(screen.getByRole("link", { name: "Cómputo" }));
  expect((await screen.findByText("Modal sin proveedor activo.")).closest("li")).toHaveTextContent("Modal · Desactivado");
  expect(screen.getByText("Colab sin proveedor activo.").closest("li")).toHaveTextContent("Colab · Desactivado");
  expect(screen.getByText(/Predeterminado/)).toHaveTextContent("Equipo local");
  await act(async () => late.resolve({ ...unavailable, modal: { available: true, types: ["contact_sheet"] } }));
  expect(screen.getByText("Modal sin proveedor activo.")).toBeVisible();
});

it("keeps the edited snapshot after a passive refresh and requires explicit reload on conflict", async () => {
  const first = fixture("Primero");
  const latest = { ...first, business: { ...first.business, name: "Cambio externo", version: first.business.version + 1 } };
  vi.mocked(api.listBusinesses).mockResolvedValue([first.business]);
  vi.mocked(api.getBusiness).mockResolvedValueOnce(first).mockResolvedValue(latest);
  vi.mocked(api.updateBusiness).mockRejectedValueOnce(new ApiClientError(409, "version_conflict", "Conflicto"));
  vi.mocked(api.updateBusiness).mockResolvedValueOnce({ ...latest.business, version: latest.business.version + 1 });

  render(<WorkspaceProvider><Harness /></WorkspaceProvider>);
  fireEvent.change(await screen.findByRole("textbox", { name: "Nombre del negocio" }), { target: { value: "Mi borrador" } });
  fireEvent.click(screen.getByRole("button", { name: "Recargar desde el servidor" }));
  await waitFor(() => expect(api.getBusiness).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("El perfil cambió");
  expect(screen.getByDisplayValue("Mi borrador")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cargar versión actual" }));
  await screen.findByDisplayValue("Cambio externo");
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

  expect(api.updateBusiness).toHaveBeenNthCalledWith(1, first.business.id,
    expect.objectContaining({ name: "Mi borrador", expectedVersion: first.business.version }));
  expect(api.updateBusiness).toHaveBeenNthCalledWith(2, first.business.id,
    expect.objectContaining({ name: "Cambio externo", expectedVersion: latest.business.version }));
});

it("opens Completa tu perfil from ?tab=, counts the groups still open and saves a group without touching the Negocio form", async () => {
  const first = fixture("Primero");
  first.business.pending = ["preferences.music", "preferences.subtitles"];
  vi.mocked(api.listBusinesses).mockResolvedValue([first.business]);
  vi.mocked(api.getBusiness).mockResolvedValue(first);
  vi.mocked(api.updatePreferences).mockImplementation(async (_id, prefs) => ({ ...prefs, version: prefsVersion(first) + 1 }));
  vi.mocked(api.updateBusiness).mockImplementation(async (_id, body) => ({ ...first.business, ...body, version: first.business.version + 1 }) as never);
  window.history.replaceState(null, "", "/app/settings?tab=complete-profile");

  render(<WorkspaceProvider><Harness /></WorkspaceProvider>);
  const tab = await screen.findByRole("link", { name: /completa tu perfil/i });
  expect(tab).toHaveAttribute("aria-current", "page");
  expect(await screen.findByText(/de 9 completos/)).toBeVisible();

  const music = screen.getByTestId("profile-group-music");
  fireEvent.click(within(music).getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(api.updatePreferences).toHaveBeenCalledWith(first.business.id, expect.objectContaining({ rules: first.preferences.rules }), first.preferences.version));
  await waitFor(() => expect(api.updateBusiness).toHaveBeenCalledWith(first.business.id,
    expect.objectContaining({ pending: ["preferences.subtitles"], expectedVersion: first.business.version })));
});

function prefsVersion(bundle: BusinessBundle) {
  return bundle.preferences.version;
}

function GateProbe() {
  const { activeBusinessId } = useWorkspace();
  const { missing } = useProfileGate("create-piece", activeBusinessId ?? "");
  return <p data-testid="gate">{missing.length === 0 ? "Perfil listo" : `Faltan: ${missing.map((group) => group.label).join(", ")}`}</p>;
}

it("refreshes the workspace after a Completa tu perfil save, so the notices before actions stop warning", async () => {
  const stored = fixture("Fuoco");
  stored.business.pending = ["preferences.subtitles", "preferences.closingCard", "preferences.colorProfile"];
  const savedBusiness = { ...stored.business, version: stored.business.version + 1, pending: ["preferences.closingCard", "preferences.colorProfile"] };
  const savedPreferences = { ...stored.preferences, version: stored.preferences.version + 1 };
  vi.mocked(api.listBusinesses).mockResolvedValue([stored.business]);
  vi.mocked(api.getBusiness)
    .mockResolvedValueOnce(stored)
    .mockResolvedValue({ ...stored, business: savedBusiness, preferences: savedPreferences });
  vi.mocked(api.updatePreferences).mockResolvedValue(savedPreferences);
  vi.mocked(api.updateBusiness).mockResolvedValue(savedBusiness);

  const user = userEvent.setup();
  render(<WorkspaceProvider><GateProbe /><Harness /></WorkspaceProvider>);
  expect(await screen.findByTestId("gate")).toHaveTextContent("Faltan: Subtítulos, Tarjeta de cierre, Perfil de color");

  await user.click(await screen.findByRole("link", { name: /completa tu perfil/i }));
  const subtitles = within(await screen.findByTestId("profile-group-subtitles"));
  await user.click(subtitles.getByRole("button", { name: "Guardar" }));

  await waitFor(() => expect(screen.getByTestId("gate")).toHaveTextContent("Faltan: Tarjeta de cierre, Perfil de color"));
  expect(api.getBusiness).toHaveBeenCalledTimes(2);
});
