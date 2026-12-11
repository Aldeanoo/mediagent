"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowRight, CheckCircle2 } from "lucide-react";
import { Brand } from "@/components/landing/site-chrome";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { isMockMode, isSupabaseConfigured } from "@/lib/env";
import { formatAuthError } from "@/lib/supabase/auth-errors";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { OAuthOptions } from "./oauth-options";
import { configuredProviders, type OAuthOption } from "./providers";
import { authCallback, safeNextPath } from "./redirect";

type Mode = "login" | "register";

function translatedError(message: string): string {
  const known = formatAuthError(message);
  if (known !== message) return known;
  if (/otp_expired|expired|invalid.*code/i.test(message)) return "El enlace ha caducado o ya se usó. Solicita otro.";
  if (/provider.*(disabled|not enabled|unsupported)/i.test(message)) return "Este proveedor no está disponible. Prueba otro método de acceso.";
  if (/email.*(not found|not allowed)|signups? not allowed/i.test(message)) return "No se pudo enviar el enlace. Comprueba el correo o crea una cuenta.";
  return "No se pudo completar el acceso. Inténtalo de nuevo.";
}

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
  const providers = ready ? configuredProviders() : [];
  const callbackError = searchParams.get("error");
  const [email, setEmail] = React.useState("");
  const [method, setMethod] = React.useState<"password" | "link">("password");
  const [busy, setBusy] = React.useState(false);
  const inFlight = React.useRef(false);
  const [feedback, setFeedback] = React.useState<{ kind: "error" | "notice"; text: string } | null>(
    callbackError === "cancelled" ? { kind: "error", text: "Cancelaste el acceso. Puedes intentarlo de nuevo." } :
    callbackError === "callback" ? { kind: "error", text: "El enlace o la autorización no se pudo validar. Vuelve a iniciar el acceso en este navegador." } : null,
  );
  const passwordMode = method === "password";

  async function authenticate(action: (auth: NonNullable<ReturnType<typeof getSupabaseBrowserClient>>["auth"]) => Promise<void>) {
    if (!ready || inFlight.current) return;
    const client = getSupabaseBrowserClient();
    if (!client) return;
    inFlight.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      await action(client.auth);
    } catch (error) {
      setFeedback({ kind: "error", text: translatedError(error instanceof Error ? error.message : "") });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function startOAuth(provider: OAuthOption) {
    void authenticate(async (auth) => {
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

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = String(fields.get("password") ?? "");
    if (register && passwordMode && password !== fields.get("confirmPassword")) {
      setFeedback({ kind: "error", text: "Las contraseñas no coinciden." });
      form.querySelector<HTMLInputElement>("#auth-confirm")?.focus();
      return;
    }

    void authenticate(async (auth) => {
      const emailAddress = email.trim();
      const emailRedirectTo = authCallback(window.location.origin, callbackNext, mode);

      if (!passwordMode) {
        const { error } = await auth.signInWithOtp({ email: emailAddress, options: { emailRedirectTo, shouldCreateUser: register } });
        if (error) throw error;
        setFeedback({ kind: "notice", text: "Revisa tu correo y abre el enlace en este mismo navegador." });
        return;
      }

      if (register) {
        const { data, error } = await auth.signUp({ email: emailAddress, password, options: { emailRedirectTo } });
        if (error) throw error;
        if (!data.session) {
          setFeedback({ kind: "notice", text: "Confirma tu correo con el enlace que te enviamos. Ábrelo en este mismo navegador." });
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
      <a href="#main-content" className="lp-skip">Saltar al contenido principal</a>
      <header className="auth-header">
        <Brand />
        <Link className="auth-switch" href={`/auth/${register ? "login" : "register"}${switchQuery}`}>
          {register ? "Iniciar sesión" : "Crear cuenta"} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </header>

      <main id="main-content" tabIndex={-1} className="auth-layout">
        <div className="auth-sheet">
          {!mock && (recovery === "request" || recovery === "update") ? (
            <PasswordRecovery key={recovery} updatePassword={recovery === "update"} />
          ) : (
            <>
              <h1>{register ? "Crea tu cuenta" : "Entra a tu estudio"}</h1>
              <p className="auth-description">{register ? "Configura tu negocio y prepara tu primer lote." : "Retoma tus montajes, revisiones y reglas de edición."}</p>

              {mock ? (
                <div className="auth-demo">
                  <p>Estás en modo demostración. Puedes explorar el estudio de Fuoco Lento o probar el alta.</p>
                  <div className="lp-actions">
                    <Link className="lp-button lp-button-dark" href="/app">Entrar al estudio demo</Link>
                    <Link className="lp-button lp-button-light" href="/onboarding">Probar alta</Link>
                  </div>
                </div>
              ) : !ready && <p className="auth-demo" role="status">El inicio de sesión no está configurado en este despliegue.</p>}

              {feedback && (
                <Alert variant={feedback.kind === "error" ? "destructive" : "success"} role={feedback.kind === "error" ? "alert" : "status"}>
                  {feedback.kind === "error" ? <AlertCircle aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
                  <AlertDescription>{feedback.text}</AlertDescription>
                </Alert>
              )}

              <OAuthOptions options={providers} busy={busy} onSelect={startOAuth} />
              {providers.length > 0 && <p className="auth-divider">o usa tu correo</p>}

              <form className="auth-fields" onSubmit={submit}>
                <Field>
                  <FieldLabel htmlFor="auth-email">Correo electrónico</FieldLabel>
                  <Input id="auth-email" name="email" type="email" autoComplete="email" placeholder="tu@negocio.com" disabled={!ready || busy} value={email} onChange={(event) => setEmail(event.target.value)} required />
                </Field>
                {passwordMode && (
                  <Field>
                    <div className="auth-password-label">
                      <FieldLabel htmlFor="auth-password">Contraseña</FieldLabel>
                      {!register && ready && <Link href="/auth/login?recovery=request">¿Olvidaste tu contraseña?</Link>}
                    </div>
                    <Input id="auth-password" name="password" type="password" autoComplete={register ? "new-password" : "current-password"} minLength={register ? 6 : undefined} disabled={!ready || busy} required />
                    {register && <p className="auth-help">Mínimo 6 caracteres.</p>}
                  </Field>
                )}
                {passwordMode && register && (
                  <Field>
                    <FieldLabel htmlFor="auth-confirm">Repite la contraseña</FieldLabel>
                    <Input id="auth-confirm" name="confirmPassword" type="password" autoComplete="new-password" minLength={6} disabled={!ready || busy} required />
                  </Field>
                )}
                <Button className="auth-submit" size="lg" type="submit" disabled={!ready || busy}>
                  {busy ? <><Spinner aria-hidden="true" /> Un momento…</> : passwordMode ? register ? "Crear cuenta" : "Entrar" : "Enviar enlace mágico"}
                </Button>
              </form>

              <Button className="auth-method" variant="ghost" type="button" disabled={!ready || busy} onClick={() => {
                setMethod(passwordMode ? "link" : "password");
                setFeedback(null);
              }}>{passwordMode ? "Usar un enlace mágico" : "Usar contraseña"}</Button>
              <p className="auth-legal">
                Al continuar, aceptas los <Link href="/legal/terminos">términos de uso</Link>. Consulta la <Link href="/legal/privacidad">política de privacidad</Link>.
              </p>
            </>
          )}
        </div>

        <aside aria-label="Vista del estudio" className="auth-visual">
          <div className="auth-visual-copy">
            <p className="auth-visual-title">Cada revisión deja <em>un criterio para la próxima.</em></p>
            <p>Revisa el montaje con tus propias tomas y guarda las indicaciones que definen cómo muestras tu negocio.</p>
          </div>
          <figure>
            {/* eslint-disable-next-line @next/next/no-img-element -- Pre-encoded product capture. */}
            <img src="/landing/studio-768.webp" width={1440} height={900} alt="Estudio de Marketing OS con la segunda revisión del reel de Fuoco Lento" />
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
          "Si existe una cuenta con ese correo, recibirás un enlace. Ábrelo en este navegador."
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
        err instanceof Error ? translatedError(err.message) : "No se pudo completar la recuperación."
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
    <React.Suspense fallback={<div className="min-h-dvh bg-background" />}>
      <AuthFormInner mode={mode} />
    </React.Suspense>
  );
}
