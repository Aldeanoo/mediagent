import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OnboardingFlow } from "../components/onboarding/onboarding-flow.tsx";
import { buildLocalDemoResult, streamOnboardingResearch } from "../components/onboarding/research-types.ts";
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
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("reads CRLF research events even when the frame separator spans chunks", async () => {
  const result = buildLocalDemoResult();
  const encoder = new TextEncoder();
  const response = new Response(new ReadableStream({
    start(controller) {
      const progress = { step: "verifying", label: "Verificando…", progress: 95 };
      controller.enqueue(encoder.encode(`event: progress\r\ndata: ${JSON.stringify(progress)}\r\n\r`));
      controller.enqueue(encoder.encode(`\nevent: result\r\ndata: ${JSON.stringify(result)}\r\n\r\n`));
      controller.close();
    },
  }));
  const onProgress = vi.fn();
  await expect(streamOnboardingResearch({ demo: true }, {
    fetchImpl: async () => response,
    onProgress,
    onSource: vi.fn(),
  })).resolves.toEqual(result);
  expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({ step: "verifying" }));
});

it("reports an interrupted stream before the terminal event", async () => {
  const response = new Response(new ReadableStream({
    pull(controller) {
      controller.error(new TypeError("Connection closed"));
    },
  }));
  await expect(streamOnboardingResearch({ demo: true }, {
    fetchImpl: async () => response,
    onProgress: vi.fn(),
    onSource: vi.fn(),
  })).rejects.toMatchObject({ code: "incomplete_stream" });
});

it("never saves while the research runs or the AI chips are edited, only on the final screen", async () => {
  const demo = buildLocalDemoResult();
  const realResult = {
    ...demo,
    isExample: false,
    searchMethod: "minimax_web_search" as const,
    profile: {
      ...demo.profile,
      name: { value: "Restaurante El Horno", confidence: "high" as const, sourceUrl: "https://elhorno.example", sourceLabel: "elhorno.example (JSON-LD)" },
    },
  };
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
    sseResponse([
      { event: "progress", data: { step: "searching_web", label: "Buscando…", progress: 50 } },
      { event: "result", data: realResult },
    ]),
  );
  vi.stubGlobal("fetch", fetchMock);
  createBusiness.mockResolvedValueOnce({ business: { id: "biz_1" } });

  render(<OnboardingFlow />);
  fillBusiness("Restaurante El Horno", "Madrid");
  clickNext();

  expect(await screen.findByRole("heading", { name: "Qué haces" })).toBeVisible();
  expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ description: "Restaurante El Horno", city: "Madrid" });
  expect(createBusiness).not.toHaveBeenCalled();

  clickNext();
  expect(await screen.findByRole("heading", { name: "A quién le hablas" })).toBeVisible();
  clickNext();
  expect(await screen.findByRole("heading", { name: "Redes y cámara" })).toBeVisible();
  expect(createBusiness).not.toHaveBeenCalled();

  fireEvent.click(chip(/alguien habla a cámara/i));
  fireEvent.click(screen.getByRole("button", { name: "Crear negocio" }));
  await waitFor(() => expect(createBusiness).toHaveBeenCalledTimes(1));
  expect(createBusiness.mock.calls[0]?.[0].business).toMatchObject({ name: "Restaurante El Horno", slug: "restaurante-el-horno" });
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/app"));
});

it("asks which homonym is the owner's before reading any data", async () => {
  const demo = buildLocalDemoResult();
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(
      sseResponse([
        {
          event: "result",
          data: {
            ...demo,
            status: "needs_disambiguation",
            isExample: false,
            candidates: [
              { id: "c1", name: "La Fonda de Mario", city: "Madrid", sector: "Restaurante", url: "https://madrid.example", snippet: "En el centro" },
              { id: "c2", name: "La Fonda de Mario", city: "Sevilla", sector: "Restaurante", url: "https://sevilla.example", snippet: "En Triana" },
            ],
          },
        },
      ]),
    )
    .mockResolvedValueOnce(sseResponse([{ event: "result", data: { ...demo, status: "ready", isExample: false } }]));
  vi.stubGlobal("fetch", fetchMock);

  render(<OnboardingFlow />);
  fillBusiness("La Fonda de Mario");
  clickNext();

  expect(await screen.findByText(/encontramos varios negocios parecidos/i)).toBeVisible();
  expect(createBusiness).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("radio", { name: /sevilla/i }));
  fireEvent.click(screen.getByRole("button", { name: /investigar este negocio/i }));

  expect(await screen.findByRole("heading", { name: "Qué haces" })).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const secondBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
  expect(secondBody.selectedCandidate).toMatchObject({ name: "La Fonda de Mario", city: "Sevilla" });
  expect(createBusiness).not.toHaveBeenCalled();
});

it("shows the missing-key error, keeps the owner on screen 1 and still offers the fictional example", async () => {
  const demo = buildLocalDemoResult();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({
        error: { code: "minimax_unavailable", message: "La clave MINIMAX_API_KEY no está configurada en el servidor." },
      }), { status: 503, headers: { "Content-Type": "application/json" } }),
    )
    .mockResolvedValueOnce(sseResponse([{ event: "result", data: demo }])));

  render(<OnboardingFlow />);
  fillBusiness("Mi panadería artesanal");
  clickNext();

  expect(await screen.findByRole("alert")).toHaveTextContent(/MINIMAX_API_KEY/i);
  expect(screen.getByRole("heading", { name: "Tu negocio" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /probar ejemplo «la fonda de mario»/i }));

  expect(await screen.findByRole("heading", { name: "Qué haces" })).toBeVisible();
  expect(createBusiness).not.toHaveBeenCalled();
});
