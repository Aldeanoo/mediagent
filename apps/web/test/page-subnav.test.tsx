import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Bell, Megaphone, Puzzle } from "lucide-react";
import { beforeEach, expect, it, vi } from "vitest";
import {
  PageSubnav,
  PageSubview,
  usePageTabs,
  type PageTabList,
} from "../components/workspace/page-subnav.tsx";

vi.mock("next/navigation", () => import("./history-search-params.ts"));

const TABS = [
  { id: "campaigns", label: "Campañas", icon: Megaphone },
  { id: "notifications", label: "Avisos", icon: Bell },
  { id: "extension", label: "Extensión", icon: Puzzle },
] as const satisfies PageTabList<string>;

function Page() {
  const nav = usePageTabs(TABS);
  return (
    <>
      <PageSubnav nav={nav} label="Secciones de prueba" counts={{ notifications: 3 }} />
      <PageSubview nav={nav} id="campaigns"><p>Vista de campañas</p></PageSubview>
      <PageSubview nav={nav} id="notifications"><p>Vista de avisos</p></PageSubview>
      <PageSubview nav={nav} id="extension"><p>Vista de extensión</p></PageSubview>
    </>
  );
}

function visit(url: string) {
  window.history.replaceState(null, "", url);
}

function currentLinks() {
  return screen.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
}

beforeEach(() => {
  visit("/app");
});

it("opens on the first tab when the URL names none", () => {
  render(<Page />);
  expect(screen.getByRole("navigation", { name: "Secciones de prueba" })).toBeInTheDocument();
  expect(currentLinks()).toEqual([screen.getByRole("link", { name: "Campañas" })]);
  expect(screen.getByRole("region", { name: "Campañas" })).toHaveTextContent("Vista de campañas");
  expect(screen.queryByText("Vista de avisos")).not.toBeInTheDocument();
});

it("opens the tab named in the URL and falls back to the default for an unknown one", () => {
  visit("/app?tab=extension");
  const { unmount } = render(<Page />);
  expect(screen.getByRole("link", { name: "Extensión" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByText("Vista de extensión")).toBeInTheDocument();
  unmount();

  visit("/app?tab=nope");
  render(<Page />);
  expect(currentLinks()).toEqual([screen.getByRole("link", { name: "Campañas" })]);
  expect(screen.getByText("Vista de campañas")).toBeInTheDocument();
});

it("links each tab to the same URL with only the tab param changed", () => {
  visit("/app/studio?campaign=cmp_1&tab=campaigns");
  render(<Page />);
  expect(screen.getByRole("link", { name: /Avisos/ })).toHaveAttribute(
    "href",
    "?campaign=cmp_1&tab=notifications",
  );
});

it("switches the view in the URL, keeps other params, moves aria-current and focus", async () => {
  visit("/app/studio?campaign=cmp_1#top");
  const user = userEvent.setup();
  render(<Page />);
  const before = window.history.length;

  await user.click(screen.getByRole("link", { name: /Avisos/ }));

  expect(window.location.pathname).toBe("/app/studio");
  expect(new URLSearchParams(window.location.search).get("campaign")).toBe("cmp_1");
  expect(new URLSearchParams(window.location.search).get("tab")).toBe("notifications");
  expect(window.history.length).toBe(before + 1);
  expect(currentLinks()).toEqual([screen.getByRole("link", { name: /Avisos/ })]);
  expect(screen.getByRole("link", { name: "Campañas" })).not.toHaveAttribute("aria-current");
  expect(screen.getByRole("region", { name: "Avisos" })).toHaveFocus();
  expect(screen.queryByText("Vista de campañas")).not.toBeInTheDocument();

  // Re-selecting the active tab adds no history entry.
  await user.click(screen.getByRole("link", { name: /Avisos/ }));
  expect(window.history.length).toBe(before + 1);
});

it("switches in place to the same URL the tab links to, dropping the old view's hash", async () => {
  visit("/app/studio?campaign=cmp_1#importar");
  const user = userEvent.setup();
  render(<Page />);
  const href = screen.getByRole("link", { name: /Avisos/ }).getAttribute("href");

  await user.click(screen.getByRole("link", { name: /Avisos/ }));

  expect(window.location.hash).toBe("");
  expect(`${window.location.search}${window.location.hash}`).toBe(href);
});

it("follows the URL on back and forward without a full reload", async () => {
  const user = userEvent.setup();
  render(<Page />);
  await user.click(screen.getByRole("link", { name: "Extensión" }));
  expect(screen.getByText("Vista de extensión")).toBeInTheDocument();

  act(() => window.history.back());
  await waitFor(() => expect(screen.getByText("Vista de campañas")).toBeInTheDocument());
  expect(screen.getByRole("link", { name: "Campañas" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("region", { name: "Campañas" })).toHaveFocus();
});

it("shows counts beside their tab", () => {
  render(<Page />);
  expect(screen.getByRole("link", { name: "Avisos 3" })).toBeInTheDocument();
});

it("reaches the tabs with Tab and switches with Enter", async () => {
  const user = userEvent.setup();
  render(<Page />);
  await user.tab();
  expect(screen.getByRole("link", { name: "Campañas" })).toHaveFocus();
  await user.tab();
  expect(screen.getByRole("link", { name: "Avisos 3" })).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(new URLSearchParams(window.location.search).get("tab")).toBe("notifications");
  expect(screen.getByRole("region", { name: "Avisos" })).toHaveFocus();
});
