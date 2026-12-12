import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { newId, type BusinessBundle, type StyleRule } from "@mos/schemas";
import { CompleteProfile } from "../components/settings/complete-profile.tsx";
import { api, ApiClientError } from "../lib/api.ts";
import { createInitialMockState } from "../lib/mock-data.ts";
import { PROFILE_DEFERRED_KEYS } from "../lib/profile-requirements.ts";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api", async (load) => ({
  ...(await load<typeof import("../lib/api.ts")>()),
  api: { updateBusiness: vi.fn(), updateBrand: vi.fn(), updatePreferences: vi.fn(), getBusiness: vi.fn() },
}));

function fresh(): BusinessBundle {
  const bundle = structuredClone(createInitialMockState().businesses[0]!);
  const rule: StyleRule = {
    id: newId("rule"), text: "No quiero ver nunca: precios en pantalla.", scope: "copy",
    source: { kind: "onboarding" }, attachments: [], active: true, createdAt: "2026-12-01T10:00:00.000Z",
  };
  bundle.business.version = 4;
  bundle.business.pending = [...PROFILE_DEFERRED_KEYS, "custom.key"];
  bundle.business.contact = { social: {} };
  bundle.business.location = { city: "Valencia" };
  bundle.business.socialLinks = {};
  bundle.brand.version = 7;
  bundle.brand.logoPath = undefined;
  bundle.brand.colors = [];
  bundle.brand.fonts = {};
  bundle.brand.protagonists = [];
  bundle.preferences.version = 9;
  bundle.preferences.rules = [rule];
  return bundle;
}

function setup(bundle = fresh()) {
  const onSaved = vi.fn();
  const onBusinessChange = vi.fn();
  const onBrandChange = vi.fn();
  const onPreferencesChange = vi.fn();
  render(<CompleteProfile bundle={bundle} onBusinessChange={onBusinessChange} onBrandChange={onBrandChange} onPreferencesChange={onPreferencesChange} onSaved={onSaved} />);
  return { bundle, onSaved, onBusinessChange, onBrandChange, onPreferencesChange };
}

const group = (id: string) => within(screen.getByTestId(`profile-group-${id}`));

beforeEach(() => {
  vi.resetAllMocks();
});

it("shows how many of the nine groups are done and marks each one", () => {
  setup();
  expect(screen.getByText("0 de 9 completos")).toBeVisible();
  expect(screen.getAllByText("Pendiente")).toHaveLength(9);
});

it("saves the contact group on the business with its version, clears only the keys that now have a value, and updates the progress", async () => {
  const { bundle, onBusinessChange } = setup();
  vi.mocked(api.updateBusiness).mockImplementation(async (_id, body) => ({
    ...bundle.business, ...body, version: bundle.business.version + 1,
  }) as never);

  fireEvent.change(group("contact").getByLabelText("Teléfono"), { target: { value: "+34 600 000 000" } });
  fireEvent.change(group("contact").getByLabelText("Horario"), { target: { value: "Mar-Dom 13-16" } });
  fireEvent.click(group("contact").getByRole("button", { name: "Guardar" }));

  await waitFor(() => expect(api.updateBusiness).toHaveBeenCalledTimes(1));
  const [id, body] = vi.mocked(api.updateBusiness).mock.calls[0]!;
  expect(id).toBe(bundle.business.id);
  expect(body).toMatchObject({
    contact: { phone: "+34 600 000 000", hours: "Mar-Dom 13-16" },
    expectedVersion: 4,
  });
  expect(body.pending).not.toContain("contact.phone");
  expect(body.pending).not.toContain("contact.hours");
  expect(body.pending).toContain("contact.email");
  expect(body.pending).toContain("custom.key");
  expect(body.pending).toContain("preferences.music");
  await waitFor(() => expect(onBusinessChange).toHaveBeenCalledTimes(1));
  expect(await screen.findByText("1 de 9 completos")).toBeVisible();
});

it("saves preferences as a full object with its rules and the version it read, then marks the group done at its defaults", async () => {
  const { bundle, onPreferencesChange } = setup();
  vi.mocked(api.updatePreferences).mockImplementation(async (_id, prefs) => ({ ...prefs, version: 10 }));
  vi.mocked(api.updateBusiness).mockImplementation(async (_id, body) => ({ ...bundle.business, ...body, version: 5 }) as never);

  fireEvent.click(group("subtitles").getByRole("button", { name: "Guardar" }));

  await waitFor(() => expect(api.updatePreferences).toHaveBeenCalledTimes(1));
  const [, sent, expectedVersion] = vi.mocked(api.updatePreferences).mock.calls[0]!;
  expect(expectedVersion).toBe(9);
  expect(sent.rules).toEqual(bundle.preferences.rules);
  expect(sent.editing).toEqual(bundle.preferences.editing);
  await waitFor(() => expect(api.updateBusiness).toHaveBeenCalledTimes(1));
  const pending = vi.mocked(api.updateBusiness).mock.calls[0]![1].pending!;
  expect(pending).not.toContain("preferences.subtitles");
  expect(pending).toContain("preferences.music");
  expect(onPreferencesChange).toHaveBeenCalledWith(expect.objectContaining({ version: 10 }));
});

it("changes only the edited part of the editing preferences and keeps the others", async () => {
  const { bundle } = setup();
  vi.mocked(api.updatePreferences).mockImplementation(async (_id, prefs) => ({ ...prefs, version: 10 }));
  vi.mocked(api.updateBusiness).mockImplementation(async (_id, body) => ({ ...bundle.business, ...body }) as never);

  fireEvent.change(group("color-profile").getByLabelText("Perfil de color de los vídeos"), { target: { value: "none" } });
  fireEvent.click(group("color-profile").getByRole("button", { name: "Guardar" }));

  await waitFor(() => expect(api.updatePreferences).toHaveBeenCalledTimes(1));
  const sent = vi.mocked(api.updatePreferences).mock.calls[0]![1];
  expect(sent.editing).toEqual({ ...bundle.preferences.editing, colorProfile: "none" });
  expect(sent.rules).toHaveLength(1);
});

it("saves the brand with the brand version, rejects a logo that is not an image, and keeps the business pending write after it", async () => {
  const { bundle, onBrandChange } = setup();
  vi.mocked(api.updateBrand).mockImplementation(async (_id, body) => ({ ...bundle.brand, ...body, version: 8 }) as never);
  vi.mocked(api.updateBusiness).mockImplementation(async (_id, body) => ({ ...bundle.business, ...body }) as never);

  fireEvent.change(group("brand-visual").getByLabelText(/logotipo/i), { target: { value: "logo.pdf" } });
  fireEvent.click(group("brand-visual").getByRole("button", { name: "Guardar" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/\.png, \.jpg, \.webp o \.svg/);
  expect(group("brand-visual").getByLabelText(/logotipo/i)).toHaveAttribute("aria-invalid", "true");
  expect(api.updateBrand).not.toHaveBeenCalled();

  fireEvent.change(group("brand-visual").getByLabelText(/logotipo/i), { target: { value: "logo.png" } });
  fireEvent.click(group("brand-visual").getByRole("button", { name: /añadir color/i }));
  fireEvent.click(group("brand-visual").getByRole("button", { name: "Guardar" }));

  await waitFor(() => expect(api.updateBrand).toHaveBeenCalledTimes(1));
  expect(vi.mocked(api.updateBrand).mock.calls[0]![1]).toMatchObject({ logoPath: "logo.png", colors: ["#B83823"], expectedVersion: 7 });
  await waitFor(() => expect(api.updateBusiness).toHaveBeenCalledTimes(1));
  const pending = vi.mocked(api.updateBusiness).mock.calls[0]![1].pending!;
  expect(pending).not.toContain("brand.logoPath");
  expect(pending).not.toContain("brand.colors");
  expect(pending).toContain("brand.fonts");
  expect(onBrandChange).toHaveBeenCalledWith(expect.objectContaining({ version: 8 }));
});

it("recomputes the channels when the socials are saved", async () => {
  const { bundle } = setup();
  vi.mocked(api.updateBusiness).mockImplementation(async (_id, body) => ({ ...bundle.business, ...body }) as never);
  fireEvent.change(group("socials").getByLabelText("Instagram"), { target: { value: "@fuocolento" } });
  fireEvent.click(group("socials").getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(api.updateBusiness).toHaveBeenCalledTimes(1));
  const body = vi.mocked(api.updateBusiness).mock.calls[0]![1];
  expect(body.channels).toEqual(["instagram"]);
  expect(body.socialLinks).toMatchObject({ instagram: "https://instagram.com/fuocolento" });
  expect(body.pending).not.toContain("socialLinks");
});

it("asks to load the current version on a conflict instead of overwriting", async () => {
  const { bundle, onBusinessChange } = setup();
  vi.mocked(api.updateBusiness).mockRejectedValueOnce(new ApiClientError(409, "version_conflict", "Conflicto"));
  vi.mocked(api.getBusiness).mockResolvedValue({
    ...bundle, business: { ...bundle.business, version: 5, contact: { phone: "+34 111", social: {} } },
  });

  fireEvent.click(group("contact").getByRole("button", { name: "Guardar" }));
  expect(await screen.findByText(/cambió mientras lo editabas/i)).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Cargar versión actual" }));
  await waitFor(() => expect(api.getBusiness).toHaveBeenCalledWith(bundle.business.id));
  await waitFor(() => expect(group("contact").getByLabelText("Teléfono")).toHaveValue("+34 111"));
  expect(onBusinessChange).toHaveBeenCalledWith(expect.objectContaining({ version: 5 }));
});

it("sends the current value of every field the patch schemas default, so a save never wipes goals, channels, colors or fonts", async () => {
  const bundle = fresh();
  bundle.business.goals = ["Conseguir más clientes"];
  bundle.business.channels = ["instagram"];
  bundle.business.contact = { phone: "+34 600 000 000", social: {} };
  bundle.business.location = { city: "Valencia", address: "Calle Mayor 1" };
  bundle.brand.colors = ["#9E3321"];
  bundle.brand.fonts = { heading: "Fraunces" };
  bundle.brand.tone = "Cercano";
  setup(bundle);
  vi.mocked(api.updateBrand).mockImplementation(async (_id, body) => ({ ...bundle.brand, ...body, version: 8 }) as never);
  vi.mocked(api.updateBusiness).mockImplementation(async (_id, body) => ({ ...bundle.business, ...body }) as never);

  fireEvent.click(group("protagonists").getByRole("button", { name: "Guardar" }));

  await waitFor(() => expect(api.updateBusiness).toHaveBeenCalledTimes(1));
  // `tone` and `logoPath` have no default, so leaving them out keeps the stored value.
  expect(vi.mocked(api.updateBrand).mock.calls[0]![1]).toMatchObject({
    colors: ["#9E3321"], fonts: { heading: "Fraunces" }, protagonists: [], expectedVersion: 7,
  });
  expect(vi.mocked(api.updateBusiness).mock.calls[0]![1]).toMatchObject({
    goals: ["Conseguir más clientes"],
    channels: ["instagram"],
    isExample: bundle.business.isExample,
    languages: bundle.business.languages,
    contact: { phone: "+34 600 000 000" },
    location: { city: "Valencia", address: "Calle Mayor 1" },
  });
});

it("tells the page a group was saved so shared state refreshes, and does not when nothing was stored", async () => {
  const { bundle, onSaved } = setup();
  vi.mocked(api.updateBusiness)
    .mockRejectedValueOnce(new Error("Sin conexión"))
    .mockImplementation(async (_id, body) => ({ ...bundle.business, ...body, version: 5 }) as never);

  fireEvent.click(group("contact").getByRole("button", { name: "Guardar" }));
  expect(await screen.findByText(/sin conexión/i)).toBeVisible();
  expect(onSaved).not.toHaveBeenCalled();

  fireEvent.click(group("contact").getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
});

it("says what a half-saved group stored and what to do when the business write fails", async () => {
  const { bundle, onSaved } = setup();
  vi.mocked(api.updateBrand).mockImplementation(async (_id, body) => ({ ...bundle.brand, ...body, version: 8 }) as never);
  vi.mocked(api.updateBusiness).mockRejectedValueOnce(new ApiClientError(409, "version_conflict", "Conflicto"));

  fireEvent.click(group("brand-visual").getByRole("button", { name: "Guardar" }));

  const message = await screen.findByText(/ya se guardaron la marca/i);
  expect(message).toHaveTextContent(/faltan los datos del negocio/i);
  expect(message).toHaveTextContent(/carga la versión actual y vuelve a guardar/i);
  expect(screen.getByRole("button", { name: "Cargar versión actual" })).toBeVisible();
  // The brand did change on the server, so the shared state must refresh even though the group failed.
  expect(onSaved).toHaveBeenCalledTimes(1);
});

it("says nothing was saved when the first write fails", async () => {
  setup();
  vi.mocked(api.updateBusiness).mockRejectedValueOnce(new ApiClientError(409, "version_conflict", "Conflicto"));
  fireEvent.click(group("contact").getByRole("button", { name: "Guardar" }));
  expect(await screen.findByText(/no se guardó nada/i)).toBeVisible();
});
