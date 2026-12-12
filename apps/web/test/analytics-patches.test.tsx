import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Business } from "@mos/schemas";
import { Competitors } from "../components/analytics/competitors.tsx";
import { EditSocialLinksDialog } from "../components/analytics/social-dialogs.tsx";
import { api } from "../lib/api.ts";
import { createInitialMockState } from "../lib/mock-data.ts";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api", async (load) => ({
  ...(await load<typeof import("../lib/api.ts")>()),
  api: { updateBusiness: vi.fn() },
}));

function business(): Business {
  const { business } = structuredClone(createInitialMockState().businesses[0]!);
  return {
    ...business,
    goals: ["Conseguir más clientes"],
    channels: ["instagram"],
    location: { city: "Valencia", address: "Calle Mayor 1" },
    languages: { ui: "es", content: "it" },
    pending: ["preferences.subtitles"],
    version: 6,
  };
}

/** Every field Zod 4 fills with a default when a patch leaves it out. */
function expectDefaultedFieldsKept(body: Record<string, unknown>, source: Business) {
  expect(body).toMatchObject({
    isExample: source.isExample,
    location: source.location,
    languages: source.languages,
    goals: source.goals,
    channels: source.channels,
    contact: expect.objectContaining({ social: expect.anything() }),
    pending: source.pending,
    expectedVersion: 6,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
});

it("adding a competitor keeps goals, channels, location, languages and pending", async () => {
  const source = business();
  vi.mocked(api.updateBusiness).mockResolvedValue({ ...source, version: 7 });
  render(<Competitors business={source} comparison={[]} onSaved={vi.fn()} />);

  fireEvent.click(screen.getByRole("button", { name: "Añadir competidor" }));
  fireEvent.change(await screen.findByLabelText("Nombre"), { target: { value: "La Pizzeria de al lado" } });
  fireEvent.change(screen.getByLabelText("Instagram"), { target: { value: "@alladito" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar competidor" }));

  await waitFor(() => expect(api.updateBusiness).toHaveBeenCalledTimes(1));
  const body = vi.mocked(api.updateBusiness).mock.calls[0]![1] as Record<string, unknown>;
  expectDefaultedFieldsKept(body, source);
  expect(body.competitors).toHaveLength(1);
});

it("editing the social links keeps goals, channels, location, languages and pending", async () => {
  const source = business();
  vi.mocked(api.updateBusiness).mockResolvedValue({ ...source, version: 7 });
  render(<EditSocialLinksDialog open onOpenChange={vi.fn()} business={source} onSaved={vi.fn()} />);

  fireEvent.change(await screen.findByLabelText("Instagram"), { target: { value: "@fuocolento" } });
  fireEvent.click(screen.getByRole("button", { name: /guardar/i }));

  await waitFor(() => expect(api.updateBusiness).toHaveBeenCalledTimes(1));
  const body = vi.mocked(api.updateBusiness).mock.calls[0]![1] as Record<string, unknown>;
  expectDefaultedFieldsKept(body, source);
  expect(body.socialLinks).toMatchObject({ instagram: "https://instagram.com/fuocolento" });
});
