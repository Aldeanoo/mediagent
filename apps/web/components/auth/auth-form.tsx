"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  Mail,
  RefreshCw,
  Sparkles,
  UserRound,
  Wallet,
} from "lucide-react";
import { Brand } from "@/components/landing/site-chrome";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { isMockMode, isSupabaseConfigured } from "@/lib/env";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { translateAuthError } from "./errors";
import { OAuthOptions } from "./oauth-options";
import {
  configuredAuthMethods,
  configuredProviders,
  upcomingProviders,
  type OAuthOption,
} from "./providers";
import { authCallback, safeNextPath } from "./redirect";

type Mode = "login" | "register";
type EmailMethod = "password" | "email_otp" | "magic_link";

type Web3Window = Window & {
  ethereum?: unknown;
  solana?: unknown;
};

const EMAIL_METHOD_META: Record<EmailMethod, { label: string; icon: typeof KeyRound }> = {
  password: { label: "Contraseña", icon: KeyRound },
  email_otp: { label: "Código (6 dígitos)", icon: Mail },
  magic_link: { label: "Enlace mágico", icon: Sparkles },
};

function AuthFormInner({ mode }: { mode: Mode }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const register = mode === "register";
  const nextPath = safeNextPath(searchParams.get("next"), register ? "/onboarding" : "/app");
  const callbackNext = safeNextPath(searchParams.get("next"), "/onboarding");
  const recovery = register ? null : searchParams.get("recovery");
  const switchMode = new URLSearchParams();
  if (searchParams.has("next")) switchMode.set("next", callbackNext);
  const switchQuery = switchMode.size ? `?${switchMode}` : "";
  const mock = isMockMode();
  const ready = !mock && isSupabaseConfigured();

  const authMethods = configuredAuthMethods();
  const hasPasskey = authMethods.includes("passkey");
  const hasAnonymous = authMethods.includes("anonymous");
  const hasWeb3Ethereum = authMethods.includes("web3_ethereum");
  const hasWeb3Solana = authMethods.includes("web3_solana");
  const emailMethods = (["password", "email_otp", "magic_link"] as const).filter((item) =>
    authMethods.includes(item),
  );
  const defaultEmailMethod: EmailMethod = emailMethods[0] ?? "password";

  const providers = ready ? configuredProviders() : [];
  const upcoming = ready ? upcomingProviders() : [];
  const hasExternalSection = providers.length > 0 || upcoming.length > 0;
  const hasNativeMethods =
    (!register && hasPasskey) ||
    emailMethods.length > 0 ||
    hasAnonymous ||
    hasWeb3Ethereum ||
    hasWeb3Solana;

  const callbackError = searchParams.get("error");
  const [email, setEmail] = React.useState("");
  const [emailMethod, setEmailMethod] = React.useState<EmailMethod>(defaultEmailMethod);
  const [otpSent, setOtpSent] = React.useState(false);
  const [otpEmail, setOtpEmail] = React.useState("");
  const [otpCode, setOtpCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [activeAction, setActiveAction] = React.useState<string | null>(null);
  const inFlight = React.useRef(false);
  const otpInputRef = React.useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = React.useState<{ kind: "error" | "notice"; text: string } | null>(
    callbackError === "cancelled"
      ? { kind: "error", text: "Cancelaste el acceso. Puedes intentarlo de nuevo." }
      : callbackError === "callback"
        ? {
            kind: "error",
            text: "El enlace o la autorización no se pudo validar. Vuelve a iniciar el acceso en este navegador.",
          }
        : null,
  );

  const activeEmailMethod: EmailMethod = emailMethods.includes(emailMethod)
    ? emailMethod
    : defaultEmailMethod;

  function selectEmailMethod(next: EmailMethod) {
    setEmailMethod(next);
    setOtpSent(false);
    setOtpCode("");
    setFeedback(null);
  }

  async function authenticate(
    actionId: string,
    action: (auth: NonNullable<ReturnType<typeof getSupabaseBrowserClient>>["auth"]) => Promise<void>,
  ) {
    if (!ready || inFlight.current) return;
    const client = getSupabaseBrowserClient();
    if (!client) return;
    inFlight.current = true;
    setBusy(true);
    setActiveAction(actionId);
    setFeedback(null);
    try {
      await action(client.auth);
    } catch (error) {
      setFeedback({ kind: "error", text: translateAuthError(error) });
    } finally {
      inFlight.current = false;
      setBusy(false);
      setActiveAction(null);
    }
  }

  function startPasskey() {
    void authenticate("passkey", async (auth) => {
      if (typeof window === "undefined" || typeof window.PublicKeyCredential === "undefined") {
        throw new Error("Browser does not support WebAuthn");
      }
      const { data, error } = await auth.signInWithPasskey();
      if (error) throw error;
      if (!data?.session) {
        throw new Error("No se pudo iniciar la sesión con passkey.");
      }
      router.replace(nextPath);
      router.refresh();
    });
  }

  function startAnonymous() {
    void authenticate("anonymous", async (auth) => {
      const { data, error } = await auth.signInAnonymously();
      if (error) throw error;
      if (!data?.session) {
        throw new Error("No se pudo iniciar la sesión de invitado.");
      }
      router.replace(nextPath);
      router.refresh();
    });
  }

  function startWeb3(chain: "ethereum" | "solana") {
    void authenticate(`web3_${chain}`, async (auth) => {
      const win = typeof window !== "undefined" ? (window as Web3Window) : null;
      if (chain === "ethereum" && !win?.ethereum) {
        throw new Error("No Ethereum wallet found");
      }
      if (chain === "solana" && !win?.solana) {
        throw new Error("No Solana wallet found");
      }
      const statement = "Inicia sesión en Marketing OS";
      const { data, error } = await auth.signInWithWeb3(
        chain === "ethereum" ? { chain: "ethereum", statement } : { chain: "solana", statement },
      );
      if (error) throw error;
      if (!data?.session) {
        throw new Error("No se pudo iniciar sesión con la cartera.");
      }
      router.replace(nextPath);
      router.refresh();
    });
  }

  function startOAuth(provider: OAuthOption) {
    void authenticate(`oauth_${provider.id}`, async (auth) => {
      const connection = process.env.NEXT_PUBLIC_AUTH_WORKOS_CONNECTION;
      const { error } = await auth.signInWithOAuth({
        // Snapchat is supported by self-hosted Auth, although the JS union omits it.
        provider: provider.id as Parameters<typeof auth.signInWithOAuth>[0]["provider"],
        options: {
          redirectTo: authCallback(window.location.origin, callbackNext, mode),
          scopes: provider.scopes,
          queryParams: provider.id === "workos" && connection ? { connection } : undefined,
        },
      });
      if (error) throw error;
    });
  }

  function resendOtpCode() {
    if (!otpEmail) return;
    void authenticate("resend_otp", async (auth) => {
      const { error } = await auth.signInWithOtp({
        email: otpEmail,
        options: { shouldCreateUser: register },
      });
      if (error) throw error;
      setFeedback({
        kind: "notice",
        text: `Hemos enviado un nuevo código de 6 dígitos a ${otpEmail}.`,
      });
      otpInputRef.current?.focus();
    });
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = String(fields.get("password") ?? "");

    if (activeEmailMethod === "password" && register && password !== fields.get("confirmPassword")) {
      setFeedback({ kind: "error", text: "Las contraseñas no coinciden." });
      form.querySelector<HTMLInputElement>("#auth-confirm")?.focus();
      return;
    }

    if (activeEmailMethod === "email_otp" && otpSent) {
      const cleanToken = otpCode.replace(/\D/g, "");
      if (cleanToken.length !== 6) {
        setFeedback({ kind: "error", text: "Introduce los 6 dígitos del código enviado a tu correo." });
        otpInputRef.current?.focus();
        return;
      }
      void authenticate("verify_otp", async (auth) => {
        const { data, error } = await auth.verifyOtp({
          email: otpEmail,
          token: cleanToken,
          type: "email",
        });
        if (error) throw error;
        if (!data?.session) {
          throw new Error("invalid otp");
        }
        router.replace(nextPath);
        router.refresh();
      });
      return;
    }

    void authenticate("email_submit", async (auth) => {
      const emailAddress = email.trim().toLowerCase();
      const emailRedirectTo = authCallback(window.location.origin, callbackNext, mode);

      if (activeEmailMethod === "email_otp") {
        const { error } = await auth.signInWithOtp({
          email: emailAddress,
          options: { shouldCreateUser: register },
        });
        if (error) throw error;
        setOtpEmail(emailAddress);
        setOtpCode("");
        setOtpSent(true);
        setFeedback({
          kind: "notice",
          text: `Te enviamos un código de 6 dígitos a ${emailAddress}. Introdúcelo aquí abajo.`,
        });
        requestAnimationFrame(() => otpInputRef.current?.focus());
        return;
      }

      if (activeEmailMethod === "magic_link") {
        const { error } = await auth.signInWithOtp({
          email: emailAddress,
          options: { emailRedirectTo, shouldCreateUser: register },
        });
        if (error) throw error;
        setFeedback({
          kind: "notice",
          text: "Revisa tu correo y abre el enlace en este mismo navegador.",
        });
        return;
      }

      if (register) {
        const { data, error } = await auth.signUp({
          email: emailAddress,
          password,
          options: { emailRedirectTo },
        });
        if (error) throw error;
        if (!data.session) {
          setFeedback({
            kind: "notice",
            text: "Confirma tu correo con el enlace que te enviamos. Ábrelo en este mismo navegador.",
          });
          return;
        }
      } else {
        const { error } = await auth.signInWithPassword({ email: emailAddress, password });
        if (error) throw error;
      }

      router.replace(nextPath);
      router.refresh();
    });
  }

  return (
    <div className="lp-root auth-page">
      <a href="#main-content" className="lp-skip">
        Saltar al contenido principal
      </a>
      <header className="auth-header">
        <Brand />
        <Link className="auth-switch" href={`/auth/${register ? "login" : "register"}${switchQuery}`}>
          {register ? "Iniciar sesión" : "Crear cuenta"} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </header>

      <main id="main-content" tabIndex={-1} className="auth-layout">
        <div className="auth-form-column">
          <div className="auth-sheet">
          {!mock && (recovery === "request" || recovery === "update") ? (
            <PasswordRecovery key={recovery} updatePassword={recovery === "update"} />
          ) : (
            <>
              <h1>{register ? "Crea tu cuenta" : "Entra a tu estudio"}</h1>
              <p className="auth-description">
                {register
                  ? "Configura tu negocio y prepara tu primer lote."
                  : "Retoma tus montajes, revisiones y reglas de edición."}
              </p>

              {mock ? (
                <div className="auth-demo">
                  <p>
                    Estás en modo demostración. Puedes explorar el estudio de Fuoco Lento o probar el alta.
                  </p>
                  <div className="lp-actions">
                    <Link className="lp-button lp-button-dark" href="/app">
                      Entrar al estudio demo
                    </Link>
                    <Link className="lp-button lp-button-light" href="/onboarding">
                      Probar alta
                    </Link>
                  </div>
                </div>
              ) : (
                !ready && (
                  <p className="auth-demo" role="status">
                    El inicio de sesión no está configurado en este despliegue.
                  </p>
                )
              )}

              <div className="auth-feedback-slot" data-has-feedback={feedback ? "true" : "false"}>
                {feedback && (
                  <Alert
                    className="auth-feedback-alert"
                    variant={feedback.kind === "error" ? "destructive" : "success"}
                    role={feedback.kind === "error" ? "alert" : "status"}
                    aria-live={feedback.kind === "error" ? "assertive" : "polite"}
                  >
                    {feedback.kind === "error" ? (
                      <AlertCircle aria-hidden="true" />
                    ) : (
                      <CheckCircle2 aria-hidden="true" />
                    )}
                    <AlertDescription>{feedback.text}</AlertDescription>
                  </Alert>
                )}
              </div>

              {/* 1. Zero-third-party methods first: Passkey -> Email (password / 6-digit OTP / magic link) -> Guest -> Web3 */}
              {hasNativeMethods && (
                <section aria-label="Métodos de acceso directos" data-testid="auth-native-methods">
                  {!register && hasPasskey && (
                    <div className="auth-passkey-block">
                      <Button
                        type="button"
                        variant="outline"
                        size="lg"
                        className="auth-passkey-button"
                        disabled={!ready || busy}
                        aria-describedby="auth-passkey-hint"
                        onClick={startPasskey}
                      >
                        {activeAction === "passkey" ? (
                          <>
                            <Spinner aria-hidden="true" /> Verificando passkey…
                          </>
                        ) : (
                          <>
                            <Fingerprint size={18} aria-hidden="true" /> Continuar con passkey
                          </>
                        )}
                      </Button>
                      <p id="auth-passkey-hint" className="auth-help">
                        Usa tu huella, Face ID, Windows Hello o llave de seguridad.
                      </p>
                    </div>
                  )}

                  {emailMethods.length > 0 && (
                    <div className="auth-email-block">
                      {emailMethods.length > 1 && (
                        <div
                          className="auth-mode-tabs"
                          role="group"
                          aria-label="Modo de acceso por correo"
                        >
                          {emailMethods.map((methodId) => {
                            const Icon = EMAIL_METHOD_META[methodId].icon;
                            const selected = activeEmailMethod === methodId;
                            return (
                              <button
                                key={methodId}
                                type="button"
                                className={`auth-mode-tab${selected ? " is-active" : ""}`}
                                aria-pressed={selected}
                                disabled={!ready || busy}
                                onClick={() => selectEmailMethod(methodId)}
                              >
                                <Icon size={14} aria-hidden="true" />
                                <span>{EMAIL_METHOD_META[methodId].label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <form className="auth-fields" data-mode={mode} onSubmit={submit}>
                        {activeEmailMethod === "email_otp" && otpSent ? (
                          <>
                            <div className="auth-otp-target">
                              <span>
                                Código enviado a <strong>{otpEmail}</strong>
                              </span>
                              <button
                                type="button"
                                className="auth-inline-link"
                                disabled={busy}
                                onClick={() => {
                                  setOtpSent(false);
                                  setOtpCode("");
                                  setFeedback(null);
                                }}
                              >
                                Cambiar correo
                              </button>
                            </div>
                            <Field>
                              <FieldLabel htmlFor="auth-otp">Código de 6 dígitos</FieldLabel>
                              <Input
                                ref={otpInputRef}
                                id="auth-otp"
                                name="otp"
                                type="text"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                maxLength={6}
                                placeholder="000000"
                                className="auth-otp-input"
                                disabled={!ready || busy}
                                value={otpCode}
                                onChange={(event) =>
                                  setOtpCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                                }
                                required
                              />
                              <p className="auth-help">
                                Copia el código de 6 dígitos que llegó a tu bandeja de entrada.
                              </p>
                            </Field>
                            <Button className="auth-submit" size="lg" type="submit" disabled={!ready || busy}>
                              {activeAction === "verify_otp" ? (
                                <>
                                  <Spinner aria-hidden="true" /> Verificando…
                                </>
                              ) : (
                                "Verificar código"
                              )}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              className="auth-method"
                              disabled={!ready || busy}
                              onClick={resendOtpCode}
                            >
                              <RefreshCw size={15} aria-hidden="true" /> Reenviar código
                            </Button>
                          </>
                        ) : (
                          <>
                            <Field>
                              <FieldLabel htmlFor="auth-email">Correo electrónico</FieldLabel>
                              <Input
                                id="auth-email"
                                name="email"
                                type="email"
                                autoComplete={!register && hasPasskey ? "username webauthn" : "email"}
                                placeholder="tu@negocio.com"
                                disabled={!ready || busy}
                                value={email}
                                onChange={(event) => setEmail(event.target.value)}
                                required
                              />
                            </Field>

                            {activeEmailMethod === "password" && (
                              <Field>
                                <div className="auth-password-label">
                                  <FieldLabel htmlFor="auth-password">Contraseña</FieldLabel>
                                  {!register && ready && (
                                    <Link href="/auth/login?recovery=request">
                                      ¿Olvidaste tu contraseña?
                                    </Link>
                                  )}
                                  {register && (
                                    <span className="auth-password-hint">Mínimo 6 caracteres</span>
                                  )}
                                </div>
                                <Input
                                  id="auth-password"
                                  name="password"
                                  type="password"
                                  autoComplete={register ? "new-password" : "current-password"}
                                  minLength={register ? 6 : undefined}
                                  disabled={!ready || busy}
                                  required
                                />
                              </Field>
                            )}

                            {activeEmailMethod === "password" && register && (
                              <Field>
                                <FieldLabel htmlFor="auth-confirm">Repite la contraseña</FieldLabel>
                                <Input
                                  id="auth-confirm"
                                  name="confirmPassword"
                                  type="password"
                                  autoComplete="new-password"
                                  minLength={6}
                                  disabled={!ready || busy}
                                  required
                                />
                              </Field>
                            )}

                            {activeEmailMethod === "email_otp" && (
                              <p className="auth-help">
                                Te enviaremos un código de 6 dígitos a tu correo para acceder sin contraseña.
                              </p>
                            )}

                            {activeEmailMethod === "magic_link" && (
                              <p className="auth-help">
                                Te enviaremos un enlace de acceso directo para abrir en este mismo navegador.
                              </p>
                            )}

                            <Button className="auth-submit" size="lg" type="submit" disabled={!ready || busy}>
                              {activeAction === "email_submit" ? (
                                <>
                                  <Spinner aria-hidden="true" /> Un momento…
                                </>
                              ) : activeEmailMethod === "password" ? (
                                register ? (
                                  "Crear cuenta"
                                ) : (
                                  "Entrar"
                                )
                              ) : activeEmailMethod === "email_otp" ? (
                                "Enviar código de 6 dígitos"
                              ) : (
                                "Enviar enlace mágico"
                              )}
                            </Button>
                          </>
                        )}
                      </form>

                      {register && hasPasskey && (
                        <p className="auth-help auth-passkey-register-note">
                          Podrás añadir una passkey desde tu perfil al crear tu cuenta.
                        </p>
                      )}
                    </div>
                  )}

                  {hasAnonymous && (
                    <div className="auth-guest" data-testid="auth-guest-section">
                      <Button
                        type="button"
                        variant="outline"
                        className="auth-guest-button"
                        disabled={!ready || busy}
                        aria-describedby="auth-guest-hint"
                        onClick={startAnonymous}
                      >
                        {activeAction === "anonymous" ? (
                          <>
                            <Spinner aria-hidden="true" /> Creando sesión de invitado…
                          </>
                        ) : (
                          <>
                            <UserRound size={17} aria-hidden="true" /> Continuar como invitado
                          </>
                        )}
                      </Button>
                      <p id="auth-guest-hint" className="auth-help">
                        Sin registro · Podrás convertir tu cuenta después.
                      </p>
                    </div>
                  )}

                  {(hasWeb3Ethereum || hasWeb3Solana) && (
                    <div className="auth-web3" data-testid="auth-web3-section">
                      <p className="auth-subheading">Cartera Web3 (sin registro externo)</p>
                      <div
                        className={`auth-provider-grid${
                          hasWeb3Ethereum !== hasWeb3Solana ? " auth-provider-grid-single" : ""
                        }`}
                      >
                        {hasWeb3Ethereum && (
                          <Button
                            type="button"
                            variant="outline"
                            className="auth-provider"
                            aria-label="Continuar con Ethereum"
                            disabled={!ready || busy}
                            onClick={() => startWeb3("ethereum")}
                          >
                            <Wallet size={17} aria-hidden="true" />
                            <span>Ethereum</span>
                          </Button>
                        )}
                        {hasWeb3Solana && (
                          <Button
                            type="button"
                            variant="outline"
                            className="auth-provider"
                            aria-label="Continuar con Solana"
                            disabled={!ready || busy}
                            onClick={() => startWeb3("solana")}
                          >
                            <Wallet size={17} aria-hidden="true" />
                            <span>Solana</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* 2. Active external OAuth providers + "Más opciones" (and optional upcoming catalog) */}
              {hasExternalSection && (
                <section aria-label="Proveedores externos">
                  {hasNativeMethods && (
                    <p className="auth-divider">o continúa con un proveedor externo</p>
                  )}
                  <OAuthOptions
                    options={providers}
                    upcoming={upcoming}
                    busy={busy}
                    onSelect={startOAuth}
                  />
                </section>
              )}

              <p className="auth-legal">
                Aceptas los <Link href="/legal/terminos">términos de uso</Link> y la{" "}
                <Link href="/legal/privacidad">política de privacidad</Link>.
              </p>
            </>
          )}
          </div>
        </div>

        <aside aria-label="Vista del estudio" className="auth-visual">
          <div className="auth-visual-copy">
            <p className="auth-visual-title">
              Cada revisión deja <em>un criterio para la próxima.</em>
            </p>
            <p>
              Revisa el montaje con tus propias tomas y guarda las indicaciones que definen cómo
              muestras tu negocio.
            </p>
          </div>
          <figure>
            <div className="auth-visual-frame">
              {/* eslint-disable-next-line @next/next/no-img-element -- Pre-encoded product capture. */}
              <img
                src="/landing/studio-768.webp"
                width={1440}
                height={900}
                alt="Estudio de Marketing OS con la segunda revisión del reel de Fuoco Lento"
              />
            </div>
            <figcaption>Del banco al horno · Pizzeria Fuoco Lento</figcaption>
          </figure>
        </aside>
      </main>
    </div>
  );
}

function PasswordRecovery({ updatePassword }: { updatePassword: boolean }) {
  const requestUrl = "/auth/login?recovery=request";
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmation, setConfirmation] = React.useState("");
  const [recoveryUser, setRecoveryUser] = React.useState<string | null | undefined>(undefined);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!updatePassword) return;
    const client = getSupabaseBrowserClient();
    if (!client) {
      setRecoveryUser(null);
      return;
    }

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" && session) setRecoveryUser(session.user.id);
      if (event === "INITIAL_SESSION") setRecoveryUser((current) => current ?? null);
      if (event === "SIGNED_OUT") setRecoveryUser(null);
    });
    return () => subscription.unsubscribe();
  }, [updatePassword]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    const client = getSupabaseBrowserClient();
    if (!client) {
      setError("Supabase Auth todavía no está configurado.");
      return;
    }
    if (updatePassword && (password.length < 6 || password !== confirmation)) {
      setError("Introduce una contraseña de al menos seis caracteres y repítela igual.");
      return;
    }

    setBusy(true);
    try {
      if (!updatePassword) {
        const { error: requestError } = await client.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: new URL("/auth/login?recovery=update", window.location.origin).href,
        });
        if (requestError) throw requestError;
        setNotice(
          "Si existe una cuenta con ese correo, recibirás un enlace. Ábrelo en este navegador.",
        );
        return;
      }

      const { data, error: sessionError } = await client.auth.getSession();
      if (sessionError || !recoveryUser || data.session?.user.id !== recoveryUser) {
        setRecoveryUser(null);
        return;
      }
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError) throw updateError;
      setPassword("");
      setConfirmation("");
      setRecoveryUser(null);
      setNotice("Contraseña actualizada. Ya puedes entrar al estudio.");
    } catch (err) {
      setError(
        err instanceof Error
          ? translateAuthError(err)
          : "No se pudo completar la recuperación.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="gap-5">
      <CardHeader className="pb-0">
        <CardTitle as="h1" className="text-xl">
          {updatePassword ? "Elige una contraseña nueva" : "Recupera tu contraseña"}
        </CardTitle>
        <CardDescription>
          {updatePassword
            ? "Define una contraseña de al menos seis caracteres para volver a entrar."
            : "Te enviaremos un enlace seguro para restablecer tu acceso en este navegador."}
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {error ? (
          <Alert variant="destructive" role="alert" aria-live="assertive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {notice ? (
          <Alert variant="success" role="status" aria-live="polite">
            <CheckCircle2 aria-hidden="true" />
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        ) : null}

        {updatePassword && notice ? (
          <Button size="lg" className="w-full" asChild>
            <Link href="/app">Entrar al estudio</Link>
          </Button>
        ) : updatePassword && !recoveryUser ? (
          recoveryUser === undefined ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner aria-hidden="true" />
              <span>Comprobando enlace…</span>
            </p>
          ) : (
            <Alert variant="destructive" role="alert">
              <AlertCircle aria-hidden="true" />
              <AlertDescription>
                <span>
                  El enlace ya no está disponible en este navegador.{" "}
                  <Link href={requestUrl} className="font-medium underline underline-offset-4">
                    Solicitar otro enlace
                  </Link>
                </span>
              </AlertDescription>
            </Alert>
          )
        ) : (
          <form onSubmit={submit}>
            <FieldGroup className="gap-4">
              {updatePassword ? (
                <>
                  <Field data-invalid={Boolean(error) || undefined}>
                    <FieldLabel htmlFor="recovery-password">Contraseña nueva</FieldLabel>
                    <Input
                      id="recovery-password"
                      name="newPassword"
                      type="password"
                      autoComplete="new-password"
                      value={password}
                      aria-invalid={Boolean(error)}
                      required
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </Field>
                  <Field data-invalid={Boolean(error) || undefined}>
                    <FieldLabel htmlFor="recovery-confirm">Repite la contraseña nueva</FieldLabel>
                    <Input
                      id="recovery-confirm"
                      name="confirmNewPassword"
                      type="password"
                      autoComplete="new-password"
                      value={confirmation}
                      aria-invalid={Boolean(error)}
                      required
                      onChange={(e) => setConfirmation(e.target.value)}
                    />
                  </Field>
                </>
              ) : (
                <Field data-invalid={Boolean(error) || undefined}>
                  <FieldLabel htmlFor="recovery-email">Correo electrónico</FieldLabel>
                  <Input
                    id="recovery-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    spellCheck={false}
                    placeholder="matteo@fuocolento.example…"
                    value={email}
                    aria-invalid={Boolean(error)}
                    required
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Field>
              )}

              <Button type="submit" size="lg" className="w-full" disabled={busy}>
                {busy ? (
                  <>
                    <Spinner data-icon="inline-start" aria-hidden="true" />
                    <span>Un momento…</span>
                  </>
                ) : updatePassword ? (
                  "Actualizar contraseña"
                ) : (
                  "Enviar enlace"
                )}
              </Button>
            </FieldGroup>
          </form>
        )}
      </CardContent>

      <CardFooter className="flex-col gap-4 pt-0">
        <Separator />
        <Link
          href="/auth/login"
          className="text-sm font-medium text-primary underline-offset-4 transition-colors duration-150 ease-[var(--ease-out)] hover:text-primary-hover hover:underline"
        >
          Volver a iniciar sesión
        </Link>
      </CardFooter>
    </Card>
  );
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  return (
    <React.Suspense fallback={<div className="h-dvh overflow-hidden bg-background" />}>
      <AuthFormInner mode={mode} />
    </React.Suspense>
  );
}
