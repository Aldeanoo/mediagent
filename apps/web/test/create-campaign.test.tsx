import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import StudioPage from "../app/app/studio/page.tsx";
import { CreateCampaignDialog } from "../components/studio/create-campaign.tsx";
import { CreatePiece } from "../components/studio/create-piece.tsx";
import { api } from "../lib/api.ts";
import { createInitialMockState } from "../lib/mock-data.ts";

const { useWorkspace, query } = vi.hoisted(() => ({ useWorkspace: vi.fn(), query: new URLSearchParams() }));
vi.mock("@/components/providers/workspace-provider", async (load) => ({
  ...await load<typeof import("../components/providers/workspace-provider.tsx")>(),
  useWorkspace,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => query }));
vi.mock("@/lib/api", async (load) => ({
  ...await load<typeof import("../lib/api.ts")>(),
  api: { isMock: false, listAssets: vi.fn(), listCampaigns: vi.fn(), getCampaign: vi.fn(), createCampaign: vi.fn() },
}));

const fixtures = createInitialMockState();
const bundle = fixtures.businesses[0]!;
const businessId = bundle.business.id;
const created = { ...fixtures.campaigns[0]!, id: "campaign_new", title: "Verano", objective: "Abrir la terraza", contentIds: [], sourceAssetIds: [] };

beforeEach(() => {
  vi.resetAllMocks();
  query.delete("tab");
  useWorkspace.mockReturnValue({ activeBusinessId: businessId, activeBundle: bundle, jobs: [], refreshAll: vi.fn() });
  vi.mocked(api.listAssets).mockResolvedValue([]);
  vi.mocked(api.listCampaigns).mockResolvedValue([]);
});

const campaignForm = () => screen.getByRole("form", { name: "Crear campaña" });
function fill(title: string, objective: string) {
  fireEvent.change(within(campaignForm()).getByLabelText("Título"), { target: { value: title } });
  fireEvent.change(within(campaignForm()).getByLabelText("Objetivo"), { target: { value: objective } });
}

it("creates a campaign from the empty state and selects it in the list", async () => {
  vi.mocked(api.createCampaign).mockResolvedValue(created);
  vi.mocked(api.getCampaign).mockResolvedValue({ campaign: created, contents: [] });
  render(<StudioPage />);
  expect(await screen.findByText("Sin campañas todavía")).toBeVisible();
  vi.mocked(api.listCampaigns).mockResolvedValue([created]);

  fireEvent.click(screen.getAllByRole("button", { name: "Crear campaña" }).at(-1)!);
  fill("Verano", "Abrir la terraza");
  fireEvent.click(within(campaignForm()).getByRole("button", { name: "Crear campaña" }));

  await waitFor(() => expect(api.createCampaign).toHaveBeenCalledWith(businessId, { title: "Verano", objective: "Abrir la terraza" }));
  const chip = await screen.findByRole("button", { name: /Verano/ });
  expect(chip).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByText("Sin campañas todavía")).not.toBeInTheDocument();
});

it("marks empty fields invalid, focuses the first and does not call the API", async () => {
  render(<StudioPage />);
  fireEvent.click((await screen.findAllByRole("button", { name: "Crear campaña" }))[0]!);
  const title = await screen.findByLabelText("Título");
  fireEvent.submit(title.closest("form")!);
  expect(title).toHaveAttribute("aria-invalid", "true");
  expect(title).toHaveFocus();
  expect(screen.getByLabelText("Objetivo")).toHaveAttribute("aria-invalid", "true");
  expect(api.createCampaign).not.toHaveBeenCalled();
});

it("shows the API refusal without closing the form", async () => {
  vi.mocked(api.createCampaign).mockRejectedValue(new Error("No se pudo completar la operación."));
  render(<StudioPage />);
  fireEvent.click((await screen.findAllByRole("button", { name: "Crear campaña" }))[0]!);
  await screen.findByLabelText("Título");
  fill("Verano", "Abrir la terraza");
  fireEvent.submit(screen.getByLabelText("Título").closest("form")!);
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo completar la operación.");
  expect(screen.getByLabelText("Título")).toHaveValue("Verano");
});

it("offers to create a campaign from Crear pieza when there are none and preselects the new one", async () => {
  vi.mocked(api.createCampaign).mockResolvedValue(created);
  const onCampaignCreated = vi.fn();
  render(<CreatePiece businessId={businessId} assetIds={[]} onCreated={vi.fn()} onCampaignCreated={onCampaignCreated} />);
  expect(await screen.findByText(/aún no tiene campañas/i)).toBeVisible();
  expect(screen.getByRole("button", { name: "Crear pieza" })).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "Crear campaña" }));
  fill("Verano", "Abrir la terraza");
  fireEvent.submit(campaignForm());

  await waitFor(() => expect(onCampaignCreated).toHaveBeenCalledWith(created));
  expect(await screen.findByRole("combobox", { name: "Campaña" })).toHaveValue(created.id);
  expect(screen.getByRole("button", { name: "Crear pieza" })).toBeEnabled();
});

it("ignores Esc while the campaign is being created and closes once it is done", async () => {
  let finish!: (campaign: typeof created) => void;
  vi.mocked(api.createCampaign).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const onOpenChange = vi.fn();
  const onCreated = vi.fn();
  render(<CreateCampaignDialog businessId={businessId} open onOpenChange={onOpenChange} onCreated={onCreated} />);
  fill("Verano", "Abrir la terraza");
  fireEvent.submit(campaignForm());
  await screen.findByRole("button", { name: "Creando campaña…" });

  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(onOpenChange).not.toHaveBeenCalled();

  finish(created);
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("closes the campaign dialog on Esc when nothing is in flight", async () => {
  const onOpenChange = vi.fn();
  render(<CreateCampaignDialog businessId={businessId} open onOpenChange={onOpenChange} onCreated={vi.fn()} />);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
});

it("returns the focus to Crear campaña when the campaign form is cancelled in Crear pieza", async () => {
  render(<CreatePiece businessId={businessId} assetIds={[]} onCreated={vi.fn()} />);
  const open = await screen.findByRole("button", { name: "Crear campaña" });
  fireEvent.click(open);
  fireEvent.click(within(campaignForm()).getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Crear campaña" })).toHaveFocus());
});
