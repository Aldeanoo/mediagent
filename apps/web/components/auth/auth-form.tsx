"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { isMockMode, isSupabaseConfigured } from "@/lib/env";
import { formatAuthError } from "@/lib/supabase/auth-errors";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { CONTENT_STATUS_LABELS } from "@/lib/utils";

function getSafeNextPath(raw: string | null, fallback: string): string {
  if (!raw || !/^\/(?:app|onboarding)(?:[/?#]|$)/.test(raw) || /[\\\u0000-\u0020\u007f]/.test(raw)) {
    return fallback;
  }
  return raw;
}

function AuthFormInner({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = getSafeNextPath(
    searchParams.get("next"),
    mode === "login" ? "/app" : "/onboarding"
  );
  const emailRef = React.useRef<HTMLInputElement | null>(null);
  const passwordRef = React.useRef<HTMLInputElement | null>(null);
  const confirmRef = React.useRef<HTMLInputElement | null>(null);

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [invalidField, setInvalidField] = React.useState<"email" | "password" | "confirm" | "all" | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const mock = isMockMode();
  const supabaseReady = isSupabaseConfigured();
  const recovery = mode === "login" ? searchParams.get("recovery") : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (mock || submitting) return;
    setError(null);
    setInvalidField(null);
    setNotice(null);

    if (!email.trim()) {
      setError("Introduce tu correo electrónico y contraseña.");
      setInvalidField("email");
      emailRef.current?.focus();
      return;
    }

    if (!password) {
      setError("Introduce tu correo electrónico y contraseña.");
      setInvalidField("password");
      passwordRef.current?.focus();
      return;
    }

    if (mode === "register" && password.length < 6) {
      setError("La contraseña debe tener al menos 6 caracteres.");
      setInvalidField("password");
      passwordRef.current?.focus();
      return;
    }

    if (mode === "register" && password !== confirmPassword) {
      setError("Las contraseñas no coinciden.");
      setInvalidField("confirm");
      confirmRef.current?.focus();
      return;
    }

    const client = getSupabaseBrowserClient();
    if (!client) {
      setError(
        "Supabase Auth todavía no está configurado en .env (faltan NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY)."
      );
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "login") {
        const { error: signInError } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) {
          setError(formatAuthError(signInError.message));
          setInvalidField("all");
          return;
        }
        router.replace(nextPath);
        router.refresh();
      } else {
        const { data, error: signUpError } = await client.auth.signUp({
          email: email.trim(),
          password,
        });
        if (signUpError) {
          setError(formatAuthError(signUpError.message));
          setInvalidField("all");
          return;
        }
        if (data.session) {
          router.push(nextPath);
          router.refresh();
        } else {
          setNotice(
            "Cuenta creada. Revisa tu correo electrónico para confirmar la dirección antes de entrar."
          );
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? formatAuthError(err.message)
          : "No se pudo completar la autenticación."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Saltar al contenido principal
      </a>
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/"
            translate="no"
            className="flex items-center gap-2.5 font-serif text-lg font-semibold tracking-tight text-foreground"
          >
            <span className="flex size-7 items-center justify-center rounded-sm bg-primary text-sm font-semibold text-primary-foreground">
              M
            </span>
            <span>Marketing OS</span>
          </Link>

          <Button variant="ghost" size="sm" asChild>
            <Link href="/">
              <ArrowLeft data-icon="inline-start" aria-hidden="true" />
              Volver al inicio
            </Link>
          </Button>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-5 py-10 sm:px-8 sm:py-14 outline-none"
      >
        <div className="grid w-full max-w-4xl gap-10 lg:grid-cols-12 lg:items-center">
          {/* Quiet editorial context panel on desktop */}
          <aside className="hidden flex-col gap-6 lg:col-span-5 lg:flex">
            <div className="flex flex-col gap-3">
              <p className="type-page-title text-foreground">
                {mode === "login"
                  ? "Vuelve a tus revisiones y reglas activas."
                  : "Configura tu estudio una sola vez."}
              </p>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Tus archivos originales permanecen en solo lectura. Cada cambio queda guardado con
                su versión e identificador compartidos entre la web, tu repositorio y{" "}
                <span translate="no">Deska</span>.
              </p>
            </div>

            <Card className="gap-0 p-3.5">
              <div className="flex items-center gap-3.5">
                <img
                  src="/demo/landing/poster.webp"
                  alt="Fotograma real del horno de leña del negocio de ejemplo Pizzeria Fuoco Lento"
                  width={64}
                  height={96}
                  className="h-24 w-16 shrink-0 rounded-md border border-border object-cover"
                />
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <p translate="no" className="truncate text-sm font-semibold text-foreground">
                      Pizzeria Fuoco Lento
                    </p>
                    <Badge variant="warning">Ejemplo</Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    <span translate="no">Dal banco al forno</span> · v2 aprobada con regla de
                    gancho aprendida en v1.
                  </p>
                  <p className="font-mono text-xs font-medium text-success">
                    <span translate="no">rev_01M9HVV1…</span> · {CONTENT_STATUS_LABELS.final_ready}
                  </p>
                </div>
              </div>
            </Card>
          </aside>

          {/* Main auth sheet */}
          <div className="mx-auto flex w-full max-w-md flex-col gap-4 lg:col-span-7 lg:ml-auto lg:mr-0">
            {mock ? (
              <Card className="gap-3 border-primary/25 bg-primary-soft/75 py-4">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 px-5 py-0">
                  <Badge variant="accent" className="bg-card">
                    Datos de demostración
                  </Badge>
                  <span translate="no" className="font-mono text-xs text-primary">
                    API_MOCK=1
                  </span>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 px-5 py-0">
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    Modo de prueba local activo. Entra directamente al estudio de{" "}
                    <strong translate="no" className="font-medium text-foreground">
                      Pizzeria Fuoco Lento
                    </strong>{" "}
                    o prueba el asistente de alta sin iniciar sesión en Supabase.
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-2.5">
                    <Button size="default" className="w-full sm:flex-1" asChild>
                      <Link href="/app">
                        Entrar al estudio demo
                        <ArrowRight data-icon="inline-end" aria-hidden="true" />
                      </Link>
                    </Button>
                    <Button variant="outline" size="default" className="w-full sm:w-auto" asChild>
                      <Link href="/onboarding">Probar alta</Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : null}

            {!mock && (recovery === "request" || recovery === "update") ? (
              <PasswordRecovery key={recovery} updatePassword={recovery === "update"} />
            ) : (
              <Card className="gap-5">
                <CardHeader className="pb-0">
                  <CardTitle as="h1" className="text-xl">
                    {mode === "login" ? "Entra a tu estudio" : "Crea tu cuenta"}
                  </CardTitle>
                  <CardDescription>
                    {mode === "login"
                      ? "Accede con tu correo y contraseña para revisar campañas, reglas y renders."
                      : "Da de alta tu cuenta para configurar tu negocio y vincular tus carpetas locales."}
                  </CardDescription>
                </CardHeader>

                <CardContent className="flex flex-col gap-4">
                  {!mock && !supabaseReady ? (
                    <Alert variant="warning" role="status" aria-live="polite">
                      <AlertCircle aria-hidden="true" />
                      <AlertTitle>Supabase pendiente</AlertTitle>
                      <AlertDescription className="text-xs">
                        <span>
                          Faltan las credenciales en <code translate="no" className="font-mono">.env</code>{" "}
                          (<code translate="no" className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> y{" "}
                          <code translate="no" className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>).
                        </span>
                      </AlertDescription>
                    </Alert>
                  ) : null}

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

                  <form onSubmit={handleSubmit} noValidate>
                    <FieldGroup className="gap-4">
                      <Field data-invalid={invalidField === "email" || invalidField === "all" || undefined}>
                        <FieldLabel htmlFor="auth-email">Correo electrónico</FieldLabel>
                        <Input
                          ref={emailRef}
                          id="auth-email"
                          name="email"
                          type="email"
                          autoComplete="email"
                          spellCheck={false}
                          placeholder="matteo@fuocolento.example…"
                          value={email}
                          disabled={mock || submitting}
                          aria-invalid={invalidField === "email" || invalidField === "all"}
                          onChange={(e) => setEmail(e.target.value)}
                          required
                        />
                      </Field>

                      <Field data-invalid={invalidField === "password" || invalidField === "all" || undefined}>
                        <div className="flex items-center justify-between gap-2">
                          <FieldLabel htmlFor="auth-password">Contraseña</FieldLabel>
                          {mode === "login" && !mock && supabaseReady ? (
                            <Link
                              href="/auth/login?recovery=request"
                              className="text-xs font-medium text-primary underline-offset-4 transition-colors duration-150 ease-[var(--ease-out)] hover:text-primary-hover hover:underline"
                            >
                              ¿Olvidaste tu contraseña?
                            </Link>
                          ) : null}
                        </div>
                        <Input
                          ref={passwordRef}
                          id="auth-password"
                          name="password"
                          type="password"
                          autoComplete={mode === "login" ? "current-password" : "new-password"}
                          placeholder="••••••••"
                          value={password}
                          disabled={mock || submitting}
                          aria-invalid={invalidField === "password" || invalidField === "all"}
                          onChange={(e) => setPassword(e.target.value)}
                          required
                        />
                        {mode === "register" ? (
                          <FieldDescription className="text-xs">
                            Mínimo 6 caracteres.
                          </FieldDescription>
                        ) : null}
                      </Field>

                      {mode === "register" ? (
                        <Field data-invalid={invalidField === "confirm" || invalidField === "all" || undefined}>
                          <FieldLabel htmlFor="auth-password-confirm">
                            Repite la contraseña
                          </FieldLabel>
                          <Input
                            ref={confirmRef}
                            id="auth-password-confirm"
                            name="confirmPassword"
                            type="password"
                            autoComplete="new-password"
                            placeholder="••••••••"
                            value={confirmPassword}
                            disabled={mock || submitting}
                            aria-invalid={invalidField === "confirm" || invalidField === "all"}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            required
                          />
                        </Field>
                      ) : null}

                      <Button
                        type="submit"
                        size="lg"
                        className="w-full"
                        disabled={mock || submitting || !supabaseReady}
                      >
                        {submitting ? (
                          <>
                            <Spinner data-icon="inline-start" aria-hidden="true" />
                            <span>
                              {mode === "login" ? "Entrando…" : "Creando cuenta…"}
                            </span>
                          </>
                        ) : mode === "login" ? (
                          "Entrar"
                        ) : (
                          "Crear cuenta"
                        )}
                      </Button>
                    </FieldGroup>
                  </form>
                </CardContent>

                <CardFooter className="flex-col gap-4 pt-0">
                  <Separator />
                  <p className="text-center text-sm text-muted-foreground">
                    {mode === "login" ? (
                      <>
                        ¿Todavía no tienes cuenta?{" "}
                        <Link
                          href="/auth/register"
                          className="font-medium text-primary underline-offset-4 transition-colors duration-150 ease-[var(--ease-out)] hover:text-primary-hover hover:underline"
                        >
                          Regístrate aquí
                        </Link>
                      </>
                    ) : (
                      <>
                        ¿Ya tienes cuenta?{" "}
                        <Link
                          href="/auth/login"
                          className="font-medium text-primary underline-offset-4 transition-colors duration-150 ease-[var(--ease-out)] hover:text-primary-hover hover:underline"
                        >
                          Entrar
                        </Link>
                      </>
                    )}
                  </p>
                </CardFooter>
              </Card>
            )}
          </div>
        </div>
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
        err instanceof Error ? formatAuthError(err.message) : "No se pudo completar la recuperación."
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
