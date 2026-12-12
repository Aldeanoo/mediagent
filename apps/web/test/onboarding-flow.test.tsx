import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CreateBusinessBody } from "@mos/schemas";
import { ONBOARDING_QUESTIONS } from "../components/onboarding/options.ts";
import { OnboardingFlow } from "../components/onboarding/onboarding-flow.tsx";
import { buildLocalDemoResult, classifyLink } from "../components/onboarding/research-types.ts";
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

async function skipToOffering(name = "Fuoco Lento", city = "Valencia") {
  fillBusiness(name, city);
  fireEvent.click(screen.getByRole("button", { name: /saltar la investigación/i }));
  expect(await screen.findByRole("heading", { name: "Qué haces" })).toBeVisible();
}

it("asks nine questions in four screens, in a fixed order", () => {
  expect(ONBOARDING_QUESTIONS).toHaveLength(9);
  expect(ONBOARDING_QUESTIONS.map((q) => q.screen)).toEqual([1, 1, 2, 2, 3, 3, 3, 4, 4]);
  expect(ONBOARDING_QUESTIONS.map((q) => q.id)).toEqual([
    "name", "city", "sector", "language", "audience", "goals", "tone", "socials", "camera",
  ]);
});

it("walks the four screens and requires a name before the first one is left", async () => {
  render(<OnboardingFlow />);
  expect(screen.getByText("Paso 1 de 4")).toBeVisible();

  clickNext();
  const name = screen.getByLabelText(/nombre del negocio/i);
  expect(name).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("heading", { name: "Tu negocio" })).toBeVisible();

  await skipToOffering();
  expect(screen.getByText("Paso 2 de 4")).toBeVisible();
  clickNext();
  expect(await screen.findByRole("heading", { name: "A quién le hablas" })).toBeVisible();
  fireEvent.click(chip(/conseguir más clientes/i));
  clickNext();
  expect(await screen.findByRole("heading", { name: "Redes y cámara" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /atrás/i }));
  expect(await screen.findByRole("heading", { name: "A quién le hablas" })).toBeVisible();
});

it("requires between one and three goals", async () => {
  render(<OnboardingFlow />);
  await skipToOffering();
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });

  clickNext();
  expect(screen.getByRole("alert")).toHaveTextContent(/entre 1 y 3 objetivos/i);
  expect(screen.getByRole("heading", { name: "A quién le hablas" })).toBeVisible();

  fireEvent.click(chip(/conseguir más clientes/i));
  fireEvent.click(chip(/llenar las horas flojas/i));
  fireEvent.click(chip(/dar a conocer el negocio/i));
  // Past the limit the chips stay reachable and say why, instead of dropping out of the tab order.
  const blocked = chip(/fidelizar a los clientes/i);
  expect(blocked).toHaveAttribute("aria-disabled", "true");
  expect(blocked).toHaveAccessibleDescription(/máximo 3/i);
  fireEvent.click(blocked);
  expect(pressed(/fidelizar a los clientes/i)).toBe(false);

  clickNext();
  expect(await screen.findByRole("heading", { name: "Redes y cámara" })).toBeVisible();
});

it.each([
  ["a missing key (503)", () => new Response(JSON.stringify({ error: { code: "minimax_unavailable", message: "La clave MINIMAX_API_KEY no está configurada." } }), { status: 503, headers: { "Content-Type": "application/json" } }), /MINIMAX_API_KEY/],
  ["a stream error", () => sseResponse([{ event: "error", data: { code: "research_failed", message: "La investigación falló en el servidor." } }]), /falló en el servidor/],
  ["a network failure", () => Promise.reject(new TypeError("Failed to fetch")), /no se pudo conectar/i],
])("shows %s, never moves on by itself and lets the owner write by hand with the base chips", async (_label, respond, message) => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async () => respond()));
  render(<OnboardingFlow />);
  fillBusiness("Fuoco Lento");
  clickNext();

  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(screen.getByRole("heading", { name: "Tu negocio" })).toBeVisible();
  expect(screen.getByRole("button", { name: /reintentar/i })).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: /escribir a mano/i }));
  expect(await screen.findByRole("heading", { name: "Qué haces" })).toBeVisible();
  expect(screen.getByText(/sin sugerencias de ia/i)).toBeVisible();
  expect(chip(/restaurante o pizzería/i)).toBeVisible();
  expect(pressed(/restaurante o pizzería/i)).toBe(false);
});

it("preselects what the AI found, marks it and shows where it came from", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(sseResponse([{ event: "result", data: buildLocalDemoResult() }])));
  render(<OnboardingFlow />);
  fillBusiness("La Fonda de Mario");
  clickNext();

  expect(await screen.findByRole("heading", { name: "Qué haces" })).toBeVisible();
  const sector = chip(/restaurante de cocina tradicional a la brasa/i);
  expect(sector).toHaveAttribute("aria-pressed", "true");
  expect(sector).toHaveAccessibleName(/sugerido por la ia/i);
  expect(screen.getByRole("link", { name: /ejemplo ficticio · web/i })).toHaveAttribute("href", expect.stringContaining("lafondademario"));
  expect((screen.getByLabelText(/qué vendes o qué ofreces/i) as HTMLTextAreaElement).value).toContain("Casa de comidas familiar");

  // The owner can change the AI's pick for a base chip.
  fireEvent.click(chip(/cafetería o panadería/i));
  expect(pressed(/cafetería o panadería/i)).toBe(true);
  expect(pressed(/restaurante de cocina tradicional/i)).toBe(false);

  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  expect(pressed(/llenar cenas de martes a jueves/i)).toBe(true);
  expect(pressed(/mostrar el plato del día/i)).toBe(true);
});

it("sends the exact payload: nine answers, derived channels, deferred groups pending", async () => {
  render(<OnboardingFlow />);
  await skipToOffering("Fuoco Lento", "Valencia");
  fireEvent.click(chip(/restaurante o pizzería/i));
  fireEvent.change(screen.getByLabelText(/qué vendes o qué ofreces/i), { target: { value: "Pizza al horno de leña" } });
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  fireEvent.click(chip(/familias/i));
  fireEvent.click(chip(/conseguir más clientes/i));
  fireEvent.click(chip(/cercano/i));
  clickNext();
  await screen.findByRole("heading", { name: "Redes y cámara" });
  fireEvent.change(screen.getByLabelText("Instagram"), { target: { value: "@fuocolento" } });
  fireEvent.click(chip(/alguien habla a cámara/i));
  fireEvent.click(chip(/precios en pantalla/i));
  fireEvent.click(chip(/música genérica de stock/i));
  fireEvent.click(screen.getByRole("button", { name: "Crear negocio" }));

  await waitFor(() => expect(createBusiness).toHaveBeenCalledTimes(1));
  expect(createBusiness.mock.calls[0]?.[0]).toEqual({
    business: {
      slug: "fuoco-lento",
      name: "Fuoco Lento",
      isExample: true,
      sector: "Restaurante o pizzería",
      offering: "Pizza al horno de leña",
      audience: "Familias",
      location: { city: "Valencia" },
      languages: { ui: "es", content: "es" },
      goals: ["Conseguir más clientes"],
      channels: ["instagram"],
      contact: { social: {} },
      socialLinks: { instagram: "https://instagram.com/fuocolento" },
      pending: [
        "contact.phone", "contact.email", "contact.hours", "location.address", "brand.colors",
        "brand.fonts", "brand.logoPath", "brand.protagonists", "preferences.subtitles",
        "preferences.closingCard", "preferences.music", "preferences.colorProfile",
      ],
    },
    brand: { tone: "Cercano" },
    preferences: {
      editing: { dialogueLed: true },
      rules: [
        {
          id: expect.stringMatching(/^rul_/),
          text: "No quiero ver nunca: precios en pantalla; música genérica de stock.",
          scope: "all",
          source: { kind: "onboarding" },
          attachments: [],
          active: true,
          createdAt: expect.any(String),
        },
      ],
    },
  });
  const sent = createBusiness.mock.calls[0]?.[0];
  // What the API will parse: the payload must be a valid `POST /v1/businesses` body as it is.
  expect(CreateBusinessBody.parse(sent)).toMatchObject({ business: { name: "Fuoco Lento", channels: ["instagram"] } });
  expect(sent.business.contact).not.toHaveProperty("website");
  expect(sent.preferences.editing).toEqual({ dialogueLed: true });
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/app"));
});

it("gives the rule the scope its chips share and sends no rule when nothing is picked", async () => {
  render(<OnboardingFlow />);
  await skipToOffering();
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  fireEvent.click(chip(/conseguir más clientes/i));
  clickNext();
  await screen.findByRole("heading", { name: "Redes y cámara" });

  fireEvent.click(chip(/solo ambiente y música/i));
  fireEvent.click(chip(/zooms digitales exagerados/i));
  fireEvent.click(chip(/música genérica de stock/i));
  fireEvent.click(screen.getByRole("button", { name: "Crear negocio" }));
  await waitFor(() => expect(createBusiness).toHaveBeenCalledTimes(1));
  const first = createBusiness.mock.calls[0]?.[0];
  expect(first.preferences.editing).toEqual({ dialogueLed: false });
  expect(first.preferences.rules).toHaveLength(1);
  expect(first.preferences.rules[0]).toMatchObject({ scope: "video", source: { kind: "onboarding" } });
});

it("lets the owner skip the networks and the research: no channels, a pending group, an empty rule list", async () => {
  render(<OnboardingFlow />);
  await skipToOffering();
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  fireEvent.click(chip(/conseguir más clientes/i));
  clickNext();
  await screen.findByRole("heading", { name: "Redes y cámara" });

  fireEvent.click(screen.getByRole("button", { name: "Crear negocio" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/habla a cámara/i);
  expect(createBusiness).not.toHaveBeenCalled();

  fireEvent.click(chip(/alguien habla a cámara/i));
  fireEvent.click(screen.getByRole("button", { name: /saltar redes/i }));
  fireEvent.click(screen.getByRole("button", { name: "Crear negocio" }));
  await waitFor(() => expect(createBusiness).toHaveBeenCalledTimes(1));
  const { business, preferences } = createBusiness.mock.calls[0]![0];
  expect(business.channels).toEqual([]);
  expect(business.pending).toContain("socialLinks");
  expect(preferences.rules).toEqual([]);
});

it("keeps the draft and the error when the create call fails, then retries with the same payload", async () => {
  createBusiness.mockReset();
  createBusiness.mockRejectedValueOnce(new Error("Servicio temporalmente no disponible.")).mockResolvedValueOnce({ business: { id: "biz_1" } });
  render(<OnboardingFlow />);
  await skipToOffering();
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  fireEvent.click(chip(/conseguir más clientes/i));
  clickNext();
  await screen.findByRole("heading", { name: "Redes y cámara" });
  fireEvent.click(chip(/alguien habla a cámara/i));

  const submit = screen.getByRole("button", { name: "Crear negocio" });
  fireEvent.click(submit);
  expect(await screen.findByRole("alert")).toHaveTextContent("Servicio temporalmente no disponible.");
  fireEvent.click(submit);
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/app"));
  expect(createBusiness.mock.calls[0]?.[0].business.slug).toBe(createBusiness.mock.calls[1]?.[0].business.slug);
  expect(createBusiness.mock.calls[0]?.[0].business.name).toBe("Fuoco Lento");
});

it("reuses the pasted link as the owner's profile and as research input", async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
    new Response(JSON.stringify({ error: { code: "x", message: "falla" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<OnboardingFlow />);
  fillBusiness("Fuoco Lento");
  fireEvent.change(screen.getByLabelText(/tu web o instagram/i), { target: { value: "instagram.com/fuocolento" } });
  clickNext();
  await screen.findByRole("alert");
  expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ instagramUrl: "https://instagram.com/fuocolento" });

  fireEvent.click(screen.getByRole("button", { name: /escribir a mano/i }));
  await screen.findByRole("heading", { name: "Qué haces" });
  clickNext();
  await screen.findByRole("heading", { name: "A quién le hablas" });
  clickNext(); // blocked: goals
  fireEvent.click(chip(/conseguir más clientes/i));
  clickNext();
  await screen.findByRole("heading", { name: "Redes y cámara" });
  expect(screen.getByLabelText("Instagram")).toHaveValue("https://instagram.com/fuocolento");
});

it("classifies a pasted link by its domain", () => {
  expect(classifyLink("https://www.tiktok.com/@fuoco")).toEqual({ key: "tiktokUrl", url: "https://www.tiktok.com/@fuoco" });
  expect(classifyLink("@fuoco")).toEqual({ key: "instagramUrl", url: "https://instagram.com/fuoco" });
  expect(classifyLink("fuocolento.com")?.key).toBe("websiteUrl");
  expect(classifyLink("https://www.google.com/maps/place/Fuoco")?.key).toBe("googleBusinessUrl");
  expect(classifyLink("no es un enlace")).toBeNull();
  expect(classifyLink("  ")).toBeNull();
});

it("shows the chips of a group by their name so keyboard users can reach them", async () => {
  render(<OnboardingFlow />);
  await skipToOffering();
  const sectorGroup = screen.getByRole("group", { name: /¿qué haces\?/i });
  expect(within(sectorGroup).getAllByRole("button").length).toBeGreaterThan(5);
});
