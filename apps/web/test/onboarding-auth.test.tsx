import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { AuthForm } from "../components/auth/auth-form.tsx";
import { OnboardingFlow } from "../components/onboarding/onboarding-flow.tsx";
import { createInitialMockState } from "../lib/mock-data.ts";

const { router, query, auth, isMockMode, createBusiness } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  query: new URLSearchParams(),
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
    signInWithPassword: vi.fn(),
  },
  isMockMode: vi.fn(),
  createBusiness: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: () => query }));
vi.mock("@/lib/env", () => ({ isMockMode, isSupabaseConfigured: () => true }));
vi.mock("@/lib/supabase/client", () => ({ getSupabaseBrowserClient: () => ({ auth }) }));
vi.mock("@/lib/api", async (load) => ({
  ...await load<typeof import("../lib/api.ts")>(),
  api: { createBusiness },
}));

beforeEach(() => {
  vi.resetAllMocks();
  query.delete("next");
  query.delete("recovery");
  localStorage.clear();
  isMockMode.mockReturnValue(false);
});

it("keeps the business draft after a failed create and creates an example only at the final screen", async () => {
  isMockMode.mockReturnValue(true);
  const { business } = createInitialMockState().businesses[0]!;
  createBusiness.mockRejectedValueOnce(new Error("Servicio temporalmente no disponible.")).mockResolvedValueOnce({ business });
  render(<OnboardingFlow />);
  fireEvent.change(screen.getByLabelText(/nombre del negocio/i), { target: { value: "Negocio de prueba" } });
  fireEvent.click(screen.getByRole("button", { name: /saltar la investigación/i }));
  expect(createBusiness).not.toHaveBeenCalled();
  expect(await screen.findByRole("heading", { name: "Qué haces" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
  fireEvent.click(screen.getByRole("button", { name: /conseguir más clientes/i }));
  fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
  fireEvent.click(screen.getByRole("button", { name: /alguien habla a cámara/i }));
  const submit = screen.getByRole("button", { name: "Crear negocio" });
  fireEvent.click(submit);
  expect(await screen.findByRole("alert")).toHaveTextContent("Servicio temporalmente no disponible.");
  fireEvent.click(submit);
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/app"));
  expect(createBusiness.mock.calls[0]).toEqual(createBusiness.mock.calls[1]);
  expect(createBusiness.mock.calls[0]?.[0].business).toMatchObject({
    name: "Negocio de prueba", isExample: true, location: { country: undefined },
  });
  expect(auth.getSession).not.toHaveBeenCalled();
}, 15_000);

it("sends a visitor without a session to the login page and opens the flow for one with a session", async () => {
  auth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
  const { unmount } = render(<OnboardingFlow />);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/auth/login?next=/onboarding"));
  expect(screen.queryByLabelText(/nombre del negocio/i)).not.toBeInTheDocument();
  unmount();

  auth.getSession.mockResolvedValueOnce({ data: { session: { access_token: "token" } }, error: null });
  render(<OnboardingFlow />);
  expect(await screen.findByLabelText(/nombre del negocio/i)).toBeVisible();
});

it("shows the session error and retries the check", async () => {
  auth.getSession.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ data: { session: { access_token: "token" } }, error: null });
  render(<OnboardingFlow />);
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo comprobar tu sesión");
  fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  expect(await screen.findByLabelText(/nombre del negocio/i)).toBeVisible();
});

it("requests a recovery link through the same origin and handles retry", async () => {
  query.set("recovery", "request");
  auth.resetPasswordForEmail.mockResolvedValueOnce({ error: new Error("Failed to fetch") })
    .mockResolvedValueOnce({ error: null });
  render(<AuthForm mode="login" />);
  fireEvent.change(screen.getByLabelText("Correo electrónico"), { target: { value: "fixture@example.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar enlace" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo conectar");
  fireEvent.click(screen.getByRole("button", { name: "Enviar enlace" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Si existe una cuenta");
  expect(auth.resetPasswordForEmail).toHaveBeenLastCalledWith("fixture@example.test", {
    redirectTo: window.location.origin + "/auth/login?recovery=update",
  });
});

it("requires a password recovery event before offering password updates", async () => {
  query.set("recovery", "update");
  const session = { user: { id: "fixture-user" } };
  let eventCallback!: (event: string, session: object) => void;
  auth.onAuthStateChange.mockImplementation((callback) => {
    eventCallback = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  auth.updateUser.mockResolvedValue({ error: null });
  render(<AuthForm mode="login" />);
  act(() => { eventCallback("INITIAL_SESSION", session); });
  expect(screen.queryByLabelText("Contraseña nueva", { exact: true })).not.toBeInTheDocument();
  act(() => { eventCallback("PASSWORD_RECOVERY", session); });
  fireEvent.change(screen.getByLabelText("Contraseña nueva", { exact: true }), { target: { value: "fixture-password" } });
  fireEvent.change(screen.getByLabelText("Repite la contraseña nueva"), { target: { value: "fixture-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Actualizar contraseña" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Contraseña actualizada");
  expect(auth.updateUser).toHaveBeenCalledWith({ password: "fixture-password" });
});

it("keeps sign-in redirects within Marketing OS", async () => {
  query.set("next", "/\\example.test");
  auth.signInWithPassword.mockResolvedValue({ error: null });
  render(<AuthForm mode="login" />);
  fireEvent.change(screen.getByLabelText("Correo electrónico"), { target: { value: "fixture@example.test" } });
  fireEvent.change(screen.getByLabelText("Contraseña", { exact: true }), { target: { value: "fixture-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/app"));
});
