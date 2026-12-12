import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newId } from "@mos/schemas";
import { beforeEach, expect, it, vi } from "vitest";
import CalendarPage from "../app/app/calendar/page.tsx";

const { getCalendar, workspace } = vi.hoisted(() => ({
  getCalendar: vi.fn(),
  workspace: { activeBusinessId: "" },
}));

vi.mock("next/navigation", () => import("./history-search-params.ts"));
vi.mock("@/components/providers/workspace-provider", () => ({ useWorkspace: () => workspace }));
vi.mock("@/lib/api", async (load) => ({
  ...(await load<typeof import("../lib/api.ts")>()),
  api: { getCalendar },
}));

beforeEach(() => {
  window.history.replaceState(null, "", "/app/calendar");
  localStorage.clear();
  vi.resetAllMocks();
  workspace.activeBusinessId = newId("business");
  getCalendar.mockResolvedValue({ businessId: workspace.activeBusinessId, entries: [], version: 1 });
});

it("opens on Mes and switches to Semana and Agenda through the page bar", async () => {
  const user = userEvent.setup();
  render(<CalendarPage />);

  const bar = screen.getByRole("navigation", { name: "Vistas del calendario" });
  expect(within(bar).getByRole("link", { name: "Mes" })).toHaveAttribute("aria-current", "page");
  expect(await screen.findByRole("button", { name: "Mes anterior" })).toBeInTheDocument();

  await user.click(within(bar).getByRole("link", { name: "Semana" }));
  expect(window.location.search).toBe("?tab=week");
  expect(await screen.findByRole("button", { name: "Semana anterior" })).toBeInTheDocument();

  await user.click(within(bar).getByRole("link", { name: "Agenda" }));
  expect(screen.getByRole("region", { name: "Agenda" })).toHaveTextContent(
    "No hay publicaciones programadas este mes",
  );

  await act(async () => window.history.back());
  expect(await screen.findByRole("button", { name: "Semana anterior" })).toBeInTheDocument();
});

it("opens the view named in a ?tab= link", async () => {
  window.history.replaceState(null, "", "/app/calendar?tab=week");
  render(<CalendarPage />);
  expect(await screen.findByRole("button", { name: "Semana anterior" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Semana" })).toHaveAttribute("aria-current", "page");
});
