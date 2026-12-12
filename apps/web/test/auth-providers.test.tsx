import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthForm } from "../components/auth/auth-form.tsx";
import { translateAuthError } from "../components/auth/errors.ts";
import {
  configuredAuthMethods,
  configuredProviders,
  DEFAULT_AUTH_METHODS,
  shouldShowUpcomingProviders,
  upcomingProviders,
} from "../components/auth/providers.ts";

const { router, query, auth, isMockMode } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  query: new URLSearchParams(),
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    signInWithOtp: vi.fn(),
    verifyOtp: vi.fn(),
    signInAnonymously: vi.fn(),
    signInWithPasskey: vi.fn(),
    signInWithWeb3: vi.fn(),
    signInWithOAuth: vi.fn(),
  },
  isMockMode: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: () => query }));
vi.mock("@/lib/env", () => ({ isMockMode, isSupabaseConfigured: () => true }));
vi.mock("@/lib/supabase/client", () => ({ getSupabaseBrowserClient: () => ({ auth }) }));

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.resetAllMocks();
  query.delete("next");
  query.delete("recovery");
  query.delete("error");
  isMockMode.mockReturnValue(false);
  delete process.env.NEXT_PUBLIC_AUTH_METHODS;
  delete process.env.NEXT_PUBLIC_AUTH_PROVIDERS;
  delete process.env.NEXT_PUBLIC_AUTH_SHOW_UPCOMING;
});

afterEach(() => {
  cleanup();
  process.env = { ...originalEnv };
  Reflect.deleteProperty(window, "PublicKeyCredential");
  Reflect.deleteProperty(window, "ethereum");
  Reflect.deleteProperty(window, "solana");
});

describe("auth method and provider configuration", () => {
  it("uses sensible zero-third-party defaults when NEXT_PUBLIC_AUTH_METHODS is unset", () => {
    expect(configuredAuthMethods(undefined)).toEqual([...DEFAULT_AUTH_METHODS]);
    expect(configuredAuthMethods("   ")).toEqual([...DEFAULT_AUTH_METHODS]);
  });

  it("parses custom NEXT_PUBLIC_AUTH_METHODS, expands web3 alias, and supports none", () => {
    expect(configuredAuthMethods("anonymous, password, email_otp")).toEqual([
      "password",
      "email_otp",
      "anonymous",
    ]);
    expect(configuredAuthMethods("passkey,web3")).toEqual([
      "passkey",
      "web3_ethereum",
      "web3_solana",
    ]);
    expect(configuredAuthMethods("none")).toEqual([]);
  });

  it("hides upcoming OAuth providers unless NEXT_PUBLIC_AUTH_SHOW_UPCOMING=1 and puts Apple last", () => {
    expect(shouldShowUpcomingProviders(undefined)).toBe(false);
    expect(shouldShowUpcomingProviders("0")).toBe(false);
    expect(shouldShowUpcomingProviders("1")).toBe(true);
    expect(upcomingProviders("github", undefined)).toEqual([]);

    const upcoming = upcomingProviders("github", "1");
    expect(upcoming.some((provider) => provider.id === "github")).toBe(false);
    expect(upcoming.some((provider) => provider.id === "google")).toBe(true);
    expect(upcoming.at(-1)).toMatchObject({
      id: "apple",
      name: "Apple",
      note: "Requiere cuenta Apple Developer",
    });
  });

  it("orders active OAuth providers with Apple last among built-in providers", () => {
    const active = configuredProviders("apple,github,google,discord");
    expect(active.map((provider) => provider.id)).toEqual(["google", "discord", "github", "apple"]);
  });
});

describe("auth error translation", () => {
  it("translates passkey, anonymous, OTP, and Web3 errors into Spanish", () => {
    expect(translateAuthError(new Error("Browser does not support WebAuthn"))).toContain("WebAuthn");
    expect(translateAuthError({ code: "ERROR_CEREMONY_ABORTED", message: "aborted" })).toContain(
      "Cancelaste la verificación de passkey",
    );
    expect(translateAuthError({ code: "webauthn_challenge_expired", message: "expired" })).toContain(
      "solicitud de passkey ha caducado",
    );
    expect(translateAuthError(new Error("Anonymous sign-ins are disabled"))).toContain("invitado");
    expect(translateAuthError(new Error("Token has expired or is invalid"))).toContain("caducado");
    expect(translateAuthError(new Error("No Ethereum wallet found"))).toContain("cartera");
    expect(translateAuthError({ code: "4001", message: "User rejected the request" })).toContain(
      "Rechazaste la firma",
    );
  });
});

describe("AuthForm zero-third-party ordering and flows", () => {
  it("renders zero-third-party methods before active OAuth providers and upcoming catalog", () => {
    process.env.NEXT_PUBLIC_AUTH_PROVIDERS = "github";
    process.env.NEXT_PUBLIC_AUTH_SHOW_UPCOMING = "1";

    render(<AuthForm mode="login" />);

    const passkeyButton = screen.getByRole("button", { name: /continuar con passkey/i });
    const emailInput = screen.getByLabelText("Correo electrónico");
    const guestButton = screen.getByRole("button", { name: /continuar como invitado/i });
    const githubButton = screen.getByRole("button", { name: "Continuar con GitHub" });
    const moreSummary = screen.getByText("Más opciones");

    expect(passkeyButton.compareDocumentPosition(emailInput) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(emailInput.compareDocumentPosition(guestButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(guestButton.compareDocumentPosition(githubButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(githubButton.compareDocumentPosition(moreSummary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(moreSummary);
    const upcomingButtons = screen.getAllByRole("button", { name: /próximamente/i });
    expect(upcomingButtons.length).toBeGreaterThan(5);
    for (const btn of upcomingButtons) {
      expect(btn).toBeDisabled();
    }
    const lastUpcoming = upcomingButtons.at(-1)!;
    expect(lastUpcoming).toHaveTextContent("Apple");
    expect(lastUpcoming).toHaveTextContent("Requiere cuenta Apple Developer");
  });

  it("completes the 6-digit email OTP flow and verifies the code", async () => {
    auth.signInWithOtp.mockResolvedValue({ data: {}, error: null });
    auth.verifyOtp.mockResolvedValue({
      data: { session: { access_token: "tok", user: { id: "u1" } }, user: { id: "u1" } },
      error: null,
    });

    render(<AuthForm mode="login" />);

    fireEvent.click(screen.getByRole("button", { name: /código \(6 dígitos\)/i }));
    fireEvent.change(screen.getByLabelText("Correo electrónico"), {
      target: { value: "Chef@FuocoLento.example " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar código de 6 dígitos" }));

    await waitFor(() =>
      expect(auth.signInWithOtp).toHaveBeenCalledWith({
        email: "chef@fuocolento.example",
        options: { shouldCreateUser: false },
      }),
    );

    const otpInput = await screen.findByLabelText("Código de 6 dígitos");
    fireEvent.change(otpInput, { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Verificar código" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("6 dígitos");
    expect(auth.verifyOtp).not.toHaveBeenCalled();

    fireEvent.change(otpInput, { target: { value: "123 456" } });
    expect(otpInput).toHaveValue("123456");
    fireEvent.click(screen.getByRole("button", { name: "Verificar código" }));

    await waitFor(() =>
      expect(auth.verifyOtp).toHaveBeenCalledWith({
        email: "chef@fuocolento.example",
        token: "123456",
        type: "email",
      }),
    );
    expect(router.replace).toHaveBeenCalledWith("/app");
  });

  it("signs in anonymously as a guest with conversion notice and handles disabled error", async () => {
    auth.signInAnonymously
      .mockResolvedValueOnce({ data: null, error: new Error("Anonymous sign-ins are disabled") })
      .mockResolvedValueOnce({
        data: { session: { access_token: "anon-tok", user: { id: "anon-1", is_anonymous: true } } },
        error: null,
      });

    render(<AuthForm mode="login" />);

    expect(screen.getByText(/convertir tu cuenta después/i)).toBeVisible();
    const guestBtn = screen.getByRole("button", { name: /continuar como invitado/i });

    fireEvent.click(guestBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent("acceso como invitado no está activado");

    fireEvent.click(guestBtn);
    await waitFor(() => expect(auth.signInAnonymously).toHaveBeenCalledTimes(2));
    expect(router.replace).toHaveBeenCalledWith("/app");
  });

  it("authenticates with passkey on login and omits passkey login button on register", async () => {
    Object.defineProperty(window, "PublicKeyCredential", { value: class {}, configurable: true });
    auth.signInWithPasskey.mockResolvedValue({
      data: { session: { access_token: "pk-tok", user: { id: "pk-1" } }, user: { id: "pk-1" } },
      error: null,
    });

    const { unmount } = render(<AuthForm mode="login" />);
    fireEvent.click(screen.getByRole("button", { name: /continuar con passkey/i }));
    await waitFor(() => expect(auth.signInWithPasskey).toHaveBeenCalledTimes(1));
    expect(router.replace).toHaveBeenCalledWith("/app");
    unmount();

    render(<AuthForm mode="register" />);
    expect(screen.queryByRole("button", { name: /continuar con passkey/i })).not.toBeInTheDocument();
    expect(screen.getByText(/podrás añadir una passkey/i)).toBeVisible();
  });

  it("supports Web3 Ethereum and Solana methods when configured in NEXT_PUBLIC_AUTH_METHODS", async () => {
    process.env.NEXT_PUBLIC_AUTH_METHODS = "password,web3";
    auth.signInWithWeb3.mockResolvedValue({
      data: { session: { access_token: "eth-tok", user: { id: "eth-1" } }, user: { id: "eth-1" } },
      error: null,
    });

    render(<AuthForm mode="login" />);
    const ethButton = screen.getByRole("button", { name: "Continuar con Ethereum" });
    expect(screen.getByRole("button", { name: "Continuar con Solana" })).toBeVisible();

    // Without wallet extension installed
    fireEvent.click(ethButton);
    expect(await screen.findByRole("alert")).toHaveTextContent("No se detectó ninguna cartera");
    expect(auth.signInWithWeb3).not.toHaveBeenCalled();

    // With wallet extension available
    Object.defineProperty(window, "ethereum", { value: {}, configurable: true });
    fireEvent.click(ethButton);
    await waitFor(() =>
      expect(auth.signInWithWeb3).toHaveBeenCalledWith({
        chain: "ethereum",
        statement: "Inicia sesión en Marketing OS",
      }),
    );
    expect(router.replace).toHaveBeenCalledWith("/app");
  });
});
