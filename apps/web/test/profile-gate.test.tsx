import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newId, type BusinessBundle, type Campaign, type MediaAsset } from "@mos/schemas";
import { beforeEach, expect, it, vi } from "vitest";
import { CreatePiece } from "../components/studio/create-piece.tsx";
import { createInitialMockState } from "../lib/mock-data.ts";

const { listAssets, listCampaigns, createPiece, activeBundle } = vi.hoisted(() => ({
  listAssets: vi.fn(),
  listCampaigns: vi.fn(),
  createPiece: vi.fn(),
  activeBundle: { current: null as BusinessBundle | null },
}));

vi.mock("@/components/providers/workspace-provider", () => ({
  useActiveBundleOptional: () => activeBundle.current,
}));
vi.mock("@/lib/api", async (load) => ({
  ...(await load<typeof import("../lib/api.ts")>()),
  api: { listAssets, listCampaigns, createPiece },
}));

const businessId = newId("business");
const assetId = newId("asset");
const campaignId = newId("campaign");

function profile(complete: boolean): BusinessBundle {
  const bundle = structuredClone(createInitialMockState().businesses[0]!);
  bundle.business.id = businessId;
  bundle.business.pending = complete ? [] : ["preferences.subtitles", "preferences.closingCard", "preferences.colorProfile"];
  return bundle;
}

beforeEach(() => {
  vi.resetAllMocks();
  listAssets.mockResolvedValue([{ id: assetId, businessId, fileName: "plato.mp4", kind: "video" } as unknown as MediaAsset]);
  listCampaigns.mockResolvedValue([{ id: campaignId, businessId, title: "Cenas de otoño" } as unknown as Campaign]);
  createPiece.mockResolvedValue({ content: { id: newId("content") } });
});

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText("Título"), "Plato del día");
  await user.type(screen.getByLabelText("Objetivo"), "Llenar las cenas");
  await user.selectOptions(screen.getByLabelText("Campaña"), campaignId);
  await user.click(screen.getByRole("button", { name: "Crear pieza" }));
}

it("asks before creating a piece when subtitles, closing card or color profile were never chosen", async () => {
  const user = userEvent.setup();
  activeBundle.current = profile(false);
  const onCreated = vi.fn();
  render(<CreatePiece businessId={businessId} assetIds={[assetId]} onCreated={onCreated} />);
  await fillAndSubmit(user);

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Subtítulos, Tarjeta de cierre, Perfil de color");
  expect(within(dialog).getByRole("link", { name: "Completa tu perfil" })).toHaveAttribute("href", "/app/settings?tab=complete-profile");
  expect(createPiece).not.toHaveBeenCalled();

  await user.click(within(dialog).getByRole("button", { name: "Continuar igual" }));
  await waitFor(() => expect(createPiece).toHaveBeenCalledTimes(1));
  expect(onCreated).toHaveBeenCalledTimes(1);
});

it("does not create anything when the owner cancels the warning", async () => {
  const user = userEvent.setup();
  activeBundle.current = profile(false);
  render(<CreatePiece businessId={businessId} assetIds={[assetId]} onCreated={vi.fn()} />);
  await fillAndSubmit(user);
  await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancelar" }));
  expect(createPiece).not.toHaveBeenCalled();
});

it("creates the piece straight away when the profile is complete, or when there is no workspace", async () => {
  const user = userEvent.setup();
  activeBundle.current = profile(true);
  const { unmount } = render(<CreatePiece businessId={businessId} assetIds={[assetId]} onCreated={vi.fn()} />);
  await fillAndSubmit(user);
  await waitFor(() => expect(createPiece).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  unmount();

  activeBundle.current = null;
  render(<CreatePiece businessId={businessId} assetIds={[assetId]} onCreated={vi.fn()} />);
  await fillAndSubmit(user);
  await waitFor(() => expect(createPiece).toHaveBeenCalledTimes(2));
});
