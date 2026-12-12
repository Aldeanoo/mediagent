import { CreateBusinessBody } from "@mos/schemas";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OnboardingFlow } from "../components/onboarding/onboarding-flow.tsx";
import { buildLocalDemoResult, parseResearchResult } from "../components/onboarding/research-types.ts";
import { chip, clickNext, fillBusiness, sseResponse } from "./onboarding-helpers.tsx";

const { router, isMockMode, createBusiness, getAuthHeaders } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  isMockMode: vi.fn(),
  createBusiness: vi.fn(),
  getAuthHeaders: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/env", () => ({
  isMockMode,
  getApiBaseUrl: () => "http://127.0.0.1:19999",
  isSupabaseConfigured: () => false,
}));
vi.mock("@/lib/supabase/client", () => ({ getSupabaseBrowserClient: () => null }));
vi.mock("@/lib/api", async (load) => ({
  ...(await load<typeof import("../lib/api.ts")>()),
  api: { createBusiness, getAuthHeaders },
}));

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  isMockMode.mockReturnValue(true);
  getAuthHeaders.mockResolvedValue({});
  createBusiness.mockResolvedValue({ business: { id: "biz_1" } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const pressed = (name: RegExp | string) => chip(name).getAttribute("aria-pressed") === "true";
const back = () => fireEvent.click(screen.getByRole("button", { name: /atrás/i }));

/** A research endpoint that answers every call with the demo result and counts the calls. */
function stubResearch() {
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => sseResponse([{ event: "result", data: buildLocalDemoResult() }]));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function researchDemo() {
  render(<OnboardingFlow />);
  fillBusiness("La Fonda de Mario");
  clickNext();
  await screen.findByRole("heading", { name: "Qué haces" });
}

it("scenario A: going back after writing by hand and pressing Continuar does not research or overwrite the answers", async () => {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  render(<OnboardingFlow />);
  fillBusiness("Fuoco Lento", "Valencia");
  fireEvent.click(screen.getByRole("button", { name: /saltar la investigación/i }));
  await screen.findByRole("heading", { name: "Qué haces" });
  fireEvent.click(chip(/restaurante o pizzería/i));
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  fireEvent.click(chip(/conseguir más clientes/i));
  fireEvent.click(chip(/cercano/i));
  clickNext();
  await screen.findByRole("heading", { name: "Redes y cámara" });
  fireEvent.click(chip(/alguien habla a cámara/i));

  back();
  back();
  back();
  expect(await screen.findByRole("heading", { name: "Tu negocio" })).toBeVisible();
  clickNext();

  expect(await screen.findByRole("heading", { name: "Qué haces" })).toBeVisible();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(pressed(/restaurante o pizzería/i)).toBe(true);
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  expect(pressed(/conseguir más clientes/i)).toBe(true);
  expect(pressed(/cercano/i)).toBe(true);
});

it("scenario B: fixing the name on the way back keeps the answers and the AI is not asked again", async () => {
  const fetchMock = stubResearch();
  await researchDemo();
  fireEvent.click(chip(/cafetería o panadería/i));
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  fireEvent.click(chip(/fidelizar a los clientes/i)); // add a base goal
  fireEvent.click(chip(/mostrar el plato del día/i)); // drop one the AI picked

  back();
  back();
  fireEvent.change(screen.getByLabelText(/nombre del negocio/i), { target: { value: "La Fonda de Mário" } });
  expect(screen.getByText(/cambiaste el nombre, la ciudad o el enlace/i)).toBeVisible();
  clickNext();

  await screen.findByRole("heading", { name: "Qué haces" });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(pressed(/cafetería o panadería/i)).toBe(true);
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  expect(pressed(/fidelizar a los clientes/i)).toBe(true);
  expect(pressed(/mostrar el plato del día/i)).toBe(false);
});

it("researches again only on 'Volver a investigar' and fills just what the owner has not touched", async () => {
  const fetchMock = stubResearch();
  await researchDemo();
  fireEvent.click(chip(/cafetería o panadería/i)); // touched
  const offering = screen.getByLabelText(/qué vendes o qué ofreces/i) as HTMLTextAreaElement;
  expect(offering.value).toContain("Casa de comidas familiar");
  back();

  fireEvent.click(screen.getByRole("button", { name: /volver a investigar/i }));
  await screen.findByRole("heading", { name: "Qué haces" });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(pressed(/cafetería o panadería/i)).toBe(true);
  expect(pressed(/restaurante de cocina tradicional/i)).toBe(false);
  expect((screen.getByLabelText(/qué vendes o qué ofreces/i) as HTMLTextAreaElement).value).toContain("Casa de comidas familiar");
});

async function toLastScreen() {
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  clickNext();
  await screen.findByRole("heading", { name: "Redes y cámara" });
  fireEvent.click(chip(/alguien habla a cámara/i));
}

it("shows what the AI found with its source and sends only what stays marked, edited or not", async () => {
  stubResearch();
  await researchDemo();
  await toLastScreen();

  const block = within(screen.getByRole("group", { name: "Datos que encontró la IA" }));
  expect(block.getByLabelText("Teléfono")).toHaveValue("+34 910 000 123");
  expect(block.getAllByRole("link", { name: /ejemplo ficticio · google business/i }).length).toBeGreaterThan(0);
  expect(block.queryByLabelText("Correo")).toBeNull(); // the AI found no email

  fireEvent.click(block.getByRole("checkbox", { name: "Usar teléfono" }));
  fireEvent.click(block.getByRole("button", { name: "Descartar dirección" }));
  fireEvent.change(block.getByLabelText("Horario"), { target: { value: "Todos los días 12:00-23:00" } });
  fireEvent.click(screen.getByRole("button", { name: "Crear negocio" }));

  await waitFor(() => expect(createBusiness).toHaveBeenCalledTimes(1));
  expect(() => CreateBusinessBody.parse(createBusiness.mock.calls[0]![0])).not.toThrow();
  const { business, brand } = createBusiness.mock.calls[0]![0];
  expect(business.contact).toEqual({ hours: "Todos los días 12:00-23:00", social: {} });
  expect(business.location).toEqual({ city: "Madrid", region: "Comunidad de Madrid", country: "España" });
  expect(brand.colors).toEqual(["#9E3321", "#3D5229"]);
  expect(business.pending).toEqual(expect.arrayContaining(["contact.phone", "contact.email", "location.address"]));
  expect(business.pending).not.toContain("contact.hours");
  expect(business.pending).not.toContain("brand.colors");
});

it("sends none of the found data when the owner unmarks everything, and keeps those keys pending", async () => {
  stubResearch();
  await researchDemo();
  await toLastScreen();
  const block = within(screen.getByRole("group", { name: "Datos que encontró la IA" }));
  for (const checkbox of block.getAllByRole("checkbox")) fireEvent.click(checkbox);
  fireEvent.click(screen.getByRole("button", { name: "Crear negocio" }));

  await waitFor(() => expect(createBusiness).toHaveBeenCalledTimes(1));
  const { business, brand } = createBusiness.mock.calls[0]![0];
  expect(business.contact).toEqual({ social: {} });
  expect(business.location).toEqual({ city: "Madrid" });
  expect(brand.colors).toBeUndefined();
  expect(business.pending).toEqual(
    expect.arrayContaining(["contact.phone", "contact.email", "contact.hours", "location.address", "brand.colors"]),
  );
});

it("asks for colors written as #RRGGBB before saving them", async () => {
  stubResearch();
  await researchDemo();
  await toLastScreen();
  const block = within(screen.getByRole("group", { name: "Datos que encontró la IA" }));
  fireEvent.change(block.getByLabelText("Colores de marca"), { target: { value: "rojo, #3D5229" } });
  fireEvent.click(screen.getByRole("button", { name: "Crear negocio" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/#RRGGBB/);
  expect(createBusiness).not.toHaveBeenCalled();
});

it("shows no block of found data when the research found none or was skipped", async () => {
  render(<OnboardingFlow />);
  fillBusiness("Fuoco Lento");
  fireEvent.click(screen.getByRole("button", { name: /saltar la investigación/i }));
  await screen.findByRole("heading", { name: "Qué haces" });
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  fireEvent.click(chip(/conseguir más clientes/i));
  clickNext();
  await screen.findByRole("heading", { name: "Redes y cámara" });
  expect(screen.queryByText("Datos que encontró la IA")).toBeNull();
});

it.each([
  ["has no profile", { status: "ready", isExample: false }],
  ["has a profile that is not an object", { ...buildLocalDemoResult(), profile: "nada" }],
  ["has a field of the wrong type", { ...buildLocalDemoResult(), profile: { ...buildLocalDemoResult().profile, name: { value: 42 } } }],
  ["is not an object", "ok"],
])("moves to the failure phase with a way out when the result %s, with no unhandled rejection", async (_label, data) => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(sseResponse([{ event: "result", data }])));
  render(<OnboardingFlow />);
  fillBusiness("Fuoco Lento");
  clickNext();

  expect(await screen.findByRole("alert")).toHaveTextContent(/no se pueden usar/i);
  expect(screen.getByRole("heading", { name: "Tu negocio" })).toBeVisible();
  expect(screen.getByRole("button", { name: /escribir a mano/i })).toBeVisible();
  expect(screen.getByRole("button", { name: /reintentar/i })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /escribir a mano/i }));
  expect(await screen.findByRole("heading", { name: "Qué haces" })).toBeVisible();
});

it("accepts a result whose optional parts are missing and treats them as nothing found", () => {
  const { profile, ...rest } = buildLocalDemoResult();
  const sparse = { ...rest, profile: { name: { value: "Fuoco" } }, candidates: undefined, sources: undefined, warnings: undefined };
  const parsed = parseResearchResult(sparse);
  expect(parsed?.profile.name).toEqual({ value: "Fuoco", confidence: null, sourceUrl: null, sourceLabel: null });
  expect(parsed?.profile.phone.value).toBeNull();
  expect(parsed?.candidates).toEqual([]);
  expect(parseResearchResult({ ...rest, profile })).not.toBeNull();
  expect(parseResearchResult({ ...rest })).toBeNull();
});

it("moves focus to the first goal chip when goals are missing and to the camera chip when it is", async () => {
  render(<OnboardingFlow />);
  fillBusiness("Fuoco Lento");
  fireEvent.click(screen.getByRole("button", { name: /saltar la investigación/i }));
  await screen.findByRole("heading", { name: "Qué haces" });
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  clickNext();
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/entre 1 y 3 objetivos/i));
  const goals = within(screen.getByRole("group", { name: /objetivos/i }));
  expect(goals.getAllByRole("button")[0]).toHaveFocus();

  fireEvent.click(chip(/conseguir más clientes/i));
  clickNext();
  await screen.findByRole("heading", { name: "Redes y cámara" });
  fireEvent.click(screen.getByRole("button", { name: "Crear negocio" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/habla a cámara/i));
  expect(chip(/alguien habla a cámara/i)).toHaveFocus();
});

it("returns focus to the new chip after 'Añadir otra' and to the button on Escape", async () => {
  render(<OnboardingFlow />);
  fillBusiness("Fuoco Lento");
  fireEvent.click(screen.getByRole("button", { name: /saltar la investigación/i }));
  await screen.findByRole("heading", { name: "Qué haces" });
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  fireEvent.click(chip(/conseguir más clientes/i));
  clickNext();
  await screen.findByRole("heading", { name: "Redes y cámara" });

  fireEvent.click(screen.getByRole("button", { name: "Añadir otra" }));
  const input = screen.getByLabelText(/añadir otra: ¿algo que no quieras ver nunca\?/i);
  fireEvent.change(input, { target: { value: "gritos" } });
  fireEvent.click(screen.getByRole("button", { name: "Añadir" }));
  expect(chip("gritos")).toHaveFocus();

  fireEvent.click(screen.getByRole("button", { name: "Añadir otra" }));
  fireEvent.keyDown(screen.getByLabelText(/añadir otra: ¿algo que no quieras ver nunca\?/i), { key: "Escape" });
  expect(screen.getByRole("button", { name: "Añadir otra" })).toHaveFocus();
});

it("explains the goals limit to assistive technology and keeps the chips reachable", async () => {
  render(<OnboardingFlow />);
  fillBusiness("Fuoco Lento");
  fireEvent.click(screen.getByRole("button", { name: /saltar la investigación/i }));
  await screen.findByRole("heading", { name: "Qué haces" });
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  for (const goal of [/conseguir más clientes/i, /llenar las horas flojas/i, /dar a conocer el negocio/i]) fireEvent.click(chip(goal));

  const blocked = chip(/fidelizar a los clientes/i);
  expect(blocked).not.toBeDisabled();
  expect(blocked).toHaveAttribute("aria-disabled", "true");
  expect(blocked).toHaveAccessibleDescription(/máximo 3/i);
  expect(screen.getAllByText(/máximo 3: quita una ficha/i).length).toBeGreaterThan(0);
});
