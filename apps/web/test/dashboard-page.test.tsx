import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BusinessBundle, Job, Notification } from "@mos/schemas";
import type * as React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import DashboardPage from "../app/app/page.tsx";
import { createInitialMockState } from "../lib/mock-data.ts";

const { listCampaigns, workspace } = vi.hoisted(() => ({
  listCampaigns: vi.fn(),
  workspace: {
    activeBusinessId: "",
    activeBundle: null as BusinessBundle | null,
    jobs: [] as Job[],
    notifications: [] as Notification[],
    loading: false,
    error: null as string | null,
    liveMode: "mock" as const,
    refreshAll: vi.fn(),
    refreshLive: vi.fn(),
    markNotificationRead: vi.fn(),
  },
}));

vi.mock("next/navigation", () => import("./history-search-params.ts"));
vi.mock("@/components/providers/workspace-provider", () => ({ useWorkspace: () => workspace }));
vi.mock("@/components/studio/intake-actions", () => ({
  IntakeActions: ({ renderTrigger }: { renderTrigger: (intake: React.ReactNode) => React.ReactNode }) =>
    renderTrigger(null),
}));
vi.mock("@/lib/api", async (load) => ({
  ...(await load<typeof import("../lib/api.ts")>()),
  api: { listCampaigns },
}));

const state = createInitialMockState();
const bundle = state.businesses[0]!;
const businessNotifications = state.notifications.filter((n) => n.businessId === bundle.business.id);

/** Six notices, more than the four the Panel used to list, the newest one unread. */
const manyNotifications: Notification[] = Array.from({ length: 6 }, (_, index) => ({
  ...businessNotifications[0]!,
  id: `ntf_${index}`,
  title: `Aviso ${index + 1}`,
  read: index > 0,
}));

beforeEach(() => {
  window.history.replaceState(null, "", "/app");
  vi.resetAllMocks();
  listCampaigns.mockResolvedValue([]);
  workspace.activeBusinessId = bundle.business.id;
  workspace.activeBundle = bundle;
  workspace.jobs = [];
  workspace.notifications = manyNotifications;
});

it("keeps the studio link and the first unread notice in the headline line", async () => {
  render(<DashboardPage />);
  const view = screen.getByRole("region", { name: "Campañas" });

  expect(within(view).getByRole("link", { name: "Ver lotes y revisiones" })).toHaveAttribute("href", "/app/studio");
  expect(within(view).getByRole("link", { name: "Avisos sin leer 1" })).toBeInTheDocument();
  expect(within(view).getByText(/Aviso 1/)).toBeInTheDocument();
  expect(await screen.findByText("Aún no hay campañas")).toBeInTheDocument();
});

it("says everything is reviewed when no notice is unread", () => {
  workspace.notifications = manyNotifications.map((n) => ({ ...n, read: true }));
  render(<DashboardPage />);

  expect(within(screen.getByRole("region", { name: "Campañas" })).getByText(/Todo revisado/)).toBeInTheDocument();
});

it("lists every notice in the Avisos view", async () => {
  const user = userEvent.setup();
  render(<DashboardPage />);

  await user.click(screen.getByRole("link", { name: "Avisos 1" }));
  const view = screen.getByRole("region", { name: "Avisos" });
  for (const notice of manyNotifications) {
    expect(within(view).getByText(notice.title)).toBeInTheDocument();
  }
});
