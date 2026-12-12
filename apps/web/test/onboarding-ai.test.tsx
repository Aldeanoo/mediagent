import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OnboardingWizard } from "../components/onboarding/onboarding-wizard.tsx";
import { buildLocalDemoResult, streamOnboardingResearch } from "../components/onboarding/research-types.ts";
import { createInitialMockState } from "../lib/mock-data.ts";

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

function sseResponse(events: Array<{ event: string; data: unknown }>) {
  const payload = events.map((e) => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`).join("");
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  isMockMode.mockReturnValue(true);
  getAuthHeaders.mockResolvedValue({});
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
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

it("never saves during AI research or inline editing, requires explicit confirmation, and saves edited values", async () => {
  const demo = buildLocalDemoResult();
  const realResult = {
    ...demo,
    isExample: false,
    searchMethod: "minimax_web_search" as const,
    querySummary: "Restaurante El Horno · Madrid",
    profile: {
      ...demo.profile,
      name: { value: "Restaurante El Horno", confidence: "high" as const, sourceUrl: "https://elhorno.example", sourceLabel: "elhorno.example (JSON-LD)" },
      email: { value: null, confidence: null, sourceUrl: null, sourceLabel: null },
    },
  };

  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValueOnce(
    sseResponse([
      { event: "progress", data: { step: "searching_web", label: "Buscando…", progress: 50 } },
      { event: "result", data: realResult },
    ]),
  ));

  const { business } = createInitialMockState().businesses[0]!;
  createBusiness.mockResolvedValueOnce({ business });

  render(<OnboardingWizard />);

  // Enter AI onboarding path
  fireEvent.click(screen.getByRole("button", { name: /rellenar con ia/i }));
  fireEvent.change(screen.getByLabelText(/háblame de tu negocio/i), {
    target: { value: "Tengo un restaurante en Madrid llamado El Horno" },
  });
  fireEvent.click(screen.getByRole("button", { name: /investigar mi negocio/i }));

  // Verification banner appears, sources and confidence shown, unfound field empty
  expect(await screen.findByText(/¿esta información es correcta\?/i)).toBeVisible();
  expect(screen.getByText(/la ia puede equivocarse\. revisa antes de guardar/i)).toBeVisible();
  expect(screen.getByRole("link", { name: /elhorno\.example/i })).toHaveAttribute("href", "https://elhorno.example");
  expect(screen.getAllByText(/confianza alta/i).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/no encontrado/i).length).toBeGreaterThan(0);

  // CRITICAL: Nothing saved yet!
  expect(createBusiness).not.toHaveBeenCalled();

  // Inline editing via "Corregir"
  fireEvent.click(screen.getAllByRole("button", { name: /^corregir$/i })[0]!);
  const nameInput = screen.getByLabelText(/nombre del negocio/i);
  fireEvent.change(nameInput, { target: { value: "El Horno de Mario" } });
  expect(screen.getByText(/editado por ti/i)).toBeVisible();

  // Still NOT saved while editing!
  expect(createBusiness).not.toHaveBeenCalled();

  // Explicit confirmation saves
  fireEvent.click(screen.getByRole("button", { name: /sí, es correcto — guardar/i }));
  await waitFor(() => expect(createBusiness).toHaveBeenCalledTimes(1));
  expect(createBusiness.mock.calls[0]?.[0].business).toMatchObject({
    name: "El Horno de Mario",
    slug: "el-horno-de-mario",
  });
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/app"));
});

it("handles homonym disambiguation before showing the verification form", async () => {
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
    .mockResolvedValueOnce(
      sseResponse([
        {
          event: "result",
          data: {
            ...demo,
            status: "ready",
            isExample: false,
            profile: {
              ...demo.profile,
              city: { value: "Sevilla", confidence: "high", sourceUrl: "https://sevilla.example", sourceLabel: "sevilla.example" },
            },
          },
        },
      ]),
    );
  vi.stubGlobal("fetch", fetchMock);

  render(<OnboardingWizard />);
  fireEvent.click(screen.getByRole("button", { name: /rellenar con ia/i }));
  fireEvent.change(screen.getByLabelText(/háblame de tu negocio/i), {
    target: { value: "Tengo un restaurante que se llama La Fonda de Mario" },
  });
  fireEvent.click(screen.getByRole("button", { name: /investigar mi negocio/i }));

  expect(await screen.findByText(/encontramos varios negocios parecidos/i)).toBeVisible();
  expect(createBusiness).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("radio", { name: /sevilla/i }));
  fireEvent.click(screen.getByRole("button", { name: /investigar este negocio/i }));

  expect(await screen.findByText(/¿esta información es correcta\?/i)).toBeVisible();
  expect(screen.getByText("Sevilla")).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const secondBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
  expect(secondBody.selectedCandidate).toMatchObject({ name: "La Fonda de Mario", city: "Sevilla" });
  expect(createBusiness).not.toHaveBeenCalled();
});

it("shows clear error when MINIMAX_API_KEY is missing and lets user run the fictional demo", async () => {
  const demo = buildLocalDemoResult();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({
        error: { code: "minimax_unavailable", message: "La clave MINIMAX_API_KEY no está configurada en el servidor." },
      }), { status: 503, headers: { "Content-Type": "application/json" } }),
    )
    .mockResolvedValueOnce(sseResponse([{ event: "result", data: demo }])));

  render(<OnboardingWizard />);
  fireEvent.click(screen.getByRole("button", { name: /rellenar con ia/i }));
  fireEvent.change(screen.getByLabelText(/háblame de tu negocio/i), {
    target: { value: "Mi panadería artesanal" },
  });
  fireEvent.click(screen.getByRole("button", { name: /investigar mi negocio/i }));

  expect(await screen.findByRole("alert")).toHaveTextContent(/MINIMAX_API_KEY/i);
  fireEvent.click(screen.getByRole("button", { name: /probar ejemplo «la fonda de mario»/i }));
  expect(await screen.findByText(/ejemplo ficticio · la fonda de mario/i)).toBeVisible();
  expect(createBusiness).not.toHaveBeenCalled();
});

it("supports Web Speech API dictation when available in the browser", () => {
  type SpeechResultPayload = {
    resultIndex: number;
    results: Array<{ isFinal: boolean; 0: { transcript: string } }>;
  };
  const holder: { current: MockSpeechRecognition | null } = { current: null };

  class MockSpeechRecognition {
    lang = "";
    continuous = false;
    interimResults = false;
    onresult: ((ev: SpeechResultPayload) => void) | null = null;
    onerror = null;
    onend: (() => void) | null = null;
    start = vi.fn();
    stop = vi.fn(() => { this.onend?.(); });
    abort = vi.fn();
    constructor() {
      holder.current = this;
    }
  }

  (window as unknown as { SpeechRecognition: typeof MockSpeechRecognition }).SpeechRecognition = MockSpeechRecognition;

  render(<OnboardingWizard />);
  fireEvent.click(screen.getByRole("button", { name: /rellenar con ia/i }));
  const micBtn = screen.getByRole("button", { name: /dictar por voz/i });
  fireEvent.click(micBtn);
  expect(holder.current?.start).toHaveBeenCalledTimes(1);

  act(() => {
    holder.current?.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: "Tengo un restaurante llamado La Fonda de Mario" } }],
    });
  });

  expect(screen.getByLabelText(/háblame de tu negocio/i)).toHaveValue("Tengo un restaurante llamado La Fonda de Mario");
  fireEvent.click(screen.getByRole("button", { name: /detener dictado/i }));
  expect(holder.current?.stop).toHaveBeenCalledTimes(1);
});
