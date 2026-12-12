import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BusinessBundle } from "@mos/schemas";
import { beforeEach, expect, it, vi } from "vitest";
import RulesPage from "../app/app/rules/page.tsx";
import { createInitialMockState } from "../lib/mock-data.ts";

const { addRule, workspace } = vi.hoisted(() => ({
  addRule: vi.fn(),
  workspace: {
    activeBusinessId: "",
    activeBundle: null as BusinessBundle | null,
    loading: false,
    isMock: false,
    refreshAll: vi.fn(),
  },
}));

vi.mock("next/navigation", () => import("./history-search-params.ts"));
vi.mock("@/components/providers/workspace-provider", () => ({ useWorkspace: () => workspace }));
vi.mock("@/lib/api", async (load) => ({
  ...(await load<typeof import("../lib/api.ts")>()),
  api: { addRule },
}));

const bundle = createInitialMockState().businesses[0]!;
const learnedRule = bundle.preferences.rules.find((rule) => rule.source.kind === "correction")!;
const onboardingRule = bundle.preferences.rules.find((rule) => rule.source.kind === "onboarding")!;

beforeEach(() => {
  window.history.replaceState(null, "", "/app/rules");
  vi.resetAllMocks();
  workspace.activeBusinessId = bundle.business.id;
  workspace.activeBundle = bundle;
  workspace.refreshAll.mockResolvedValue(undefined);
});

it("opens on every rule and filters through the page bar with the tab in the URL", async () => {
  const user = userEvent.setup();
  render(<RulesPage />);

  const bar = screen.getByRole("navigation", { name: "Secciones de reglas" });
  expect(within(bar).getByRole("link", { name: /^Todas/ })).toHaveAttribute("aria-current", "page");
  expect(screen.getByText(learnedRule.text)).toBeInTheDocument();
  expect(screen.getByText(onboardingRule.text)).toBeInTheDocument();
  // The rule form waits behind "Nueva regla" instead of sitting above the list.
  expect(screen.queryByLabelText("Indicación")).not.toBeInTheDocument();

  await user.click(within(bar).getByRole("link", { name: /^Aprendidas/ }));
  expect(window.location.search).toBe("?tab=learned");
  expect(screen.getByRole("region", { name: "Aprendidas" })).toHaveTextContent(learnedRule.text);
  expect(screen.queryByText(onboardingRule.text)).not.toBeInTheDocument();
});

it("opens the rule form from Nueva regla, keeps its validation and closes it once the rule is saved", async () => {
  const user = userEvent.setup();
  addRule.mockResolvedValue({ ...onboardingRule, id: "rule_new" });
  render(<RulesPage />);

  await user.click(screen.getByRole("button", { name: "Nueva regla" }));
  const dialog = await screen.findByRole("dialog", { name: "Añadir regla manual" });
  expect(within(dialog).getByLabelText("Indicación")).toHaveFocus();

  await user.type(within(dialog).getByLabelText("Indicación"), "no");
  await user.click(within(dialog).getByRole("button", { name: "Añadir" }));
  expect(within(dialog).getByText("Escribe una regla clara de al menos 3 caracteres.")).toBeInTheDocument();
  expect(addRule).not.toHaveBeenCalled();

  await user.click(within(dialog).getByLabelText("Indicación"));
  await user.paste("mbrar siempre el horno");
  await user.click(within(dialog).getByRole("button", { name: "Añadir" }));
  expect(addRule).toHaveBeenCalledWith(bundle.business.id, {
    text: "nombrar siempre el horno",
    scope: "video",
    active: true,
    expectedVersion: bundle.preferences.version,
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(workspace.refreshAll).toHaveBeenCalled();
});

it("opens the rule form from a ?new=1 link and drops the parameter when it closes", async () => {
  const user = userEvent.setup();
  window.history.replaceState(null, "", "/app/rules?new=1");
  render(<RulesPage />);

  expect(await screen.findByRole("dialog", { name: "Añadir regla manual" })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(window.location.search).toBe("");
});

it("drops the ?new=1 parameter once a rule from that link is saved", async () => {
  const user = userEvent.setup();
  addRule.mockResolvedValue({ ...onboardingRule, id: "rule_new" });
  window.history.replaceState(null, "", "/app/rules?new=1");
  render(<RulesPage />);

  const dialog = await screen.findByRole("dialog", { name: "Añadir regla manual" });
  await user.click(within(dialog).getByLabelText("Indicación"));
  await user.paste("nombrar siempre el horno");
  await user.click(within(dialog).getByRole("button", { name: "Añadir" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(window.location.search).toBe("");
});
