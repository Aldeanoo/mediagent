import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newId, type BusinessBundle } from "@mos/schemas";
import { beforeEach, expect, it, vi } from "vitest";
import { ExtensionSettings } from "../components/analytics/extension-settings.tsx";
import { createInitialMockState } from "../lib/mock-data.ts";

const { activeBundle, triggerExtensionSync } = vi.hoisted(() => ({
  activeBundle: { current: null as BusinessBundle | null },
  triggerExtensionSync: vi.fn(),
}));

vi.mock("@/components/providers/workspace-provider", () => ({
  useActiveBundleOptional: () => activeBundle.current,
}));
vi.mock("@/lib/api", async (load) => ({
  ...(await load<typeof import("../lib/api.ts")>()),
  api: {
    listDevices: vi.fn().mockResolvedValue([]),
    extensionStatus: vi.fn().mockResolvedValue(null),
    extensionLinkStart: vi.fn(),
  },
}));
vi.mock("@/lib/extension-bridge", async (load) => ({
  ...(await load<typeof import("../lib/extension-bridge.ts")>()),
  queryExtensionStatus: vi.fn().mockResolvedValue({ state: "not_installed", extensionId: "" }),
  triggerExtensionSync,
}));

const businessId = newId("business");

function profile(withSocials: boolean): BusinessBundle {
  const bundle = structuredClone(createInitialMockState().businesses[0]!);
  bundle.business.id = businessId;
  bundle.business.pending = withSocials ? [] : ["socialLinks"];
  bundle.business.socialLinks = withSocials ? { instagram: "https://instagram.com/fuocolento" } : {};
  return bundle;
}

beforeEach(() => {
  triggerExtensionSync.mockReset();
  triggerExtensionSync.mockResolvedValue({ ok: true, started: true });
});

it("warns before reading the analytics when the business has no social links, and lets the owner continue", async () => {
  const user = userEvent.setup();
  activeBundle.current = profile(false);
  render(<ExtensionSettings businessId={businessId} isMock={false} />);

  await user.click(await screen.findByRole("button", { name: "Sincronizar ahora" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Antes de sincronizar las analíticas");
  expect(dialog).toHaveTextContent("Redes y web");
  expect(within(dialog).getByRole("link", { name: "Completa tu perfil" })).toHaveAttribute("href", "/app/settings?tab=complete-profile");
  expect(triggerExtensionSync).not.toHaveBeenCalled();

  await user.click(within(dialog).getByRole("button", { name: "Continuar igual" }));
  await waitFor(() => expect(triggerExtensionSync).toHaveBeenCalledWith(businessId));
});

it("reads the analytics straight away when a social link exists", async () => {
  const user = userEvent.setup();
  activeBundle.current = profile(true);
  render(<ExtensionSettings businessId={businessId} isMock={false} />);

  await user.click(await screen.findByRole("button", { name: "Sincronizar ahora" }));
  await waitFor(() => expect(triggerExtensionSync).toHaveBeenCalledWith(businessId));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
