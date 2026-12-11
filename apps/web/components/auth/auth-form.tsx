"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { isMockMode, isSupabaseConfigured } from "@/lib/env";
import { formatAuthError } from "@/lib/supabase/auth-errors";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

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
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const mock = isMockMode();
  const supabaseReady = isSupabaseConfigured();
  const recovery = mode === "login" ? searchParams.get("recovery") : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (mock || submitting) return;
    setError(null);
    setNotice(null);

    if (!email.trim() || !password) {
      setError("Introduce tu correo electrónico y contraseña.");
      return;
    }

    if (mode === "register" && password.length < 6) {
      setError("La contraseña debe tener al menos 6 caracteres.");
      return;
    }

    if (mode === "register" && password !== confirmPassword) {
      setError("Las contraseñas no coinciden.");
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
    <div className="min-h-dvh flex flex-col bg-canvas text-ink">
      <header className="sticky top-0 z-20 border-b border-border bg-canvas/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/"
            className="flex items-center gap-2.5 font-display text-lg font-semibold tracking-tight text-ink"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-accent text-sm font-semibold text-canvas">
              M
            </span>
            <span>Marketing OS</span>
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm text-ink-muted transition-colors hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Volver al inicio</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-5 py-10 sm:px-8 sm:py-14">
        <div className="grid w-full max-w-4xl gap-10 lg:grid-cols-12 lg:items-center">
          {/* Quiet editorial context panel on desktop */}
          <aside className="hidden lg:col-span-5 lg:block space-y-6">
            <div className="space-y-3">
              <h1 className="font-display text-3xl font-semibold leading-[1.12] text-ink">
                {mode === "login"
                  ? "Vuelve a tus revisiones y reglas activas."
                  : "Configura tu estudio una sola vez."}
              </h1>
              <p className="text-sm leading-relaxed text-ink-muted">
                Tus archivos originales permanecen en solo lectura. Cada cambio queda guardado con
                su versión e identificador compartidos entre la web, tu repositorio y Deska.
              </p>
            </div>

            <div className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-panel p-3 shadow-panel">
              <div className="flex items-center gap-3.5">
                <img
                  src="/demo/landing/poster.webp"
                  alt="Fotograma real del horno de leña del negocio de ejemplo Pizzeria Fuoco Lento"
                  className="h-24 w-16 shrink-0 rounded-[var(--radius-sm)] border border-border object-cover"
                />
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-semibold text-ink">Pizzeria Fuoco Lento</p>
                    <Badge variant="warn">Ejemplo</Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    Dal banco al forno · v2 aprobada con regla de gancho aprendida en v1.
                  </p>
                  <p className="font-mono text-[11px] text-ok">rev_01M9HVV1… · final_ready</p>
                </div>
              </div>
            </div>
          </aside>

          {/* Main auth sheet */}
          <div className="mx-auto w-full max-w-md space-y-4 lg:col-span-7 lg:ml-auto lg:mr-0">
            {mock ? (
              <div className="rounded-[var(--radius-lg)] border border-[#e5c1b9] bg-accent-soft/80 p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="accent" className="bg-panel">
                    Datos de demostración
                  </Badge>
                  <span className="font-mono text-[11px] text-accent">NEXT_PUBLIC_API_MOCK=1</span>
                </div>
                <p className="text-sm leading-relaxed text-ink-muted">
                  Modo de prueba local activo. Entra directamente al estudio de{" "}
                  <strong className="font-medium text-ink">Pizzeria Fuoco Lento</strong> o prueba el
                  asistente de alta sin iniciar sesión en Supabase.
                </p>
                <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                  <Button variant="primary" size="md" className="flex-1" asChild>
                    <Link href="/app">
                      Entrar al estudio de demostración
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                  <Button variant="outline" size="md" asChild>
                    <Link href="/onboarding">Probar alta</Link>
                  </Button>
                </div>
              </div>
            ) : null}

            {!mock && (recovery === "request" || recovery === "update") ? (
              <PasswordRecovery key={recovery} updatePassword={recovery === "update"} />
            ) : (
              <Card>
                <CardHeader className="pb-4">
                  <CardTitle className="text-2xl">
                    {mode === "login" ? "Entra a tu estudio" : "Crea tu cuenta"}
                  </CardTitle>
                  <CardDescription>
                    {mode === "login"
                      ? "Accede con tu correo y contraseña para revisar campañas, reglas y renders."
                      : "Da de alta tu cuenta para configurar tu negocio y vincular tus carpetas locales."}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-4">
                  {!mock && !supabaseReady ? (
                    <div
                      role="status"
                      className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[#e6c993] bg-warn-soft p-3 text-xs leading-relaxed text-ink"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 text-warn mt-0.5" />
                      <span>
                        Faltan las credenciales de Supabase en{" "}
                        <code className="font-mono">.env</code> (
                        <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> y{" "}
                        <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>).
                      </span>
                    </div>
                  ) : null}

                  {error ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[#ecc0c0] bg-error-soft p-3 text-sm text-error"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  ) : null}

                  {notice ? (
                    <div
                      role="status"
                      className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[#bdd9ca] bg-ok-soft p-3 text-sm text-ok"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{notice}</span>
                    </div>
                  ) : null}

                  <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                    <div className="space-y-1.5">
                      <Label htmlFor="auth-email">Correo electrónico</Label>
                      <Input
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        placeholder="matteo@fuocolento.com"
                        value={email}
                        disabled={mock || submitting}
                        aria-invalid={Boolean(error)}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="auth-password">Contraseña</Label>
                        {mode === "login" && !mock && supabaseReady ? (
                          <Link
                            href="/auth/login?recovery=request"
                            className="text-xs font-medium text-accent transition-colors hover:text-accent-hover"
                          >
                            ¿Olvidaste tu contraseña?
                          </Link>
                        ) : null}
                      </div>
                      <Input
                        id="auth-password"
                        type="password"
                        autoComplete={mode === "login" ? "current-password" : "new-password"}
                        placeholder="••••••••"
                        value={password}
                        disabled={mock || submitting}
                        aria-invalid={Boolean(error)}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                      />
                      {mode === "register" ? (
                        <p className="text-xs text-ink-subtle">Mínimo 6 caracteres.</p>
                      ) : null}
                    </div>

                    {mode === "register" ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="auth-password-confirm">Repite la contraseña</Label>
                        <Input
                          id="auth-password-confirm"
                          type="password"
                          autoComplete="new-password"
                          placeholder="••••••••"
                          value={confirmPassword}
                          disabled={mock || submitting}
                          aria-invalid={Boolean(error)}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          required
                        />
                      </div>
                    ) : null}

                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      className="w-full"
                      disabled={mock || submitting || !supabaseReady}
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>
                            {mode === "login" ? "Entrando..." : "Creando cuenta..."}
                          </span>
                        </>
                      ) : mode === "login" ? (
                        "Entrar"
                      ) : (
                        "Crear cuenta"
                      )}
                    </Button>
                  </form>

                  <div className="border-t border-border pt-4 text-center text-sm text-ink-muted">
                    {mode === "login" ? (
                      <>
                        ¿Todavía no tienes cuenta?{" "}
                        <Link
                          href="/auth/register"
                          className="font-medium text-accent transition-colors hover:text-accent-hover"
                        >
                          Regístrate aquí
                        </Link>
                      </>
                    ) : (
                      <>
                        ¿Ya tienes cuenta?{" "}
                        <Link
                          href="/auth/login"
                          className="font-medium text-accent transition-colors hover:text-accent-hover"
                        >
                          Entrar
                        </Link>
                      </>
                    )}
                  </div>
                </CardContent>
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
    <Card>
      <CardHeader className="pb-4">
        <CardTitle className="text-2xl">
          {updatePassword ? "Elige una contraseña nueva" : "Recupera tu contraseña"}
        </CardTitle>
        <CardDescription>
          {updatePassword
            ? "Define una contraseña de al menos seis caracteres para volver a entrar."
            : "Te enviaremos un enlace seguro para restablecer tu acceso en este navegador."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[#ecc0c0] bg-error-soft p-3 text-sm text-error"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        ) : null}

        {notice ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[#bdd9ca] bg-ok-soft p-3 text-sm text-ok"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        ) : null}

        {updatePassword && notice ? (
          <Button variant="primary" size="lg" className="w-full" asChild>
            <Link href="/app">Entrar al estudio</Link>
          </Button>
        ) : updatePassword && !recoveryUser ? (
          recoveryUser === undefined ? (
            <p role="status" className="flex items-center gap-2 text-sm text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Comprobando enlace…</span>
            </p>
          ) : (
            <div
              role="alert"
              className="rounded-[var(--radius-md)] border border-[#ecc0c0] bg-error-soft p-3 text-sm text-error"
            >
              El enlace ya no está disponible en este navegador.{" "}
              <Link href={requestUrl} className="font-medium underline">
                Solicitar otro enlace
              </Link>
            </div>
          )
        ) : (
          <form onSubmit={submit} className="space-y-4">
            {updatePassword ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="recovery-password">Contraseña nueva</Label>
                  <Input
                    id="recovery-password"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    required
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="recovery-confirm">Repite la contraseña nueva</Label>
                  <Input
                    id="recovery-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={confirmation}
                    required
                    onChange={(e) => setConfirmation(e.target.value)}
                  />
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="recovery-email">Correo electrónico</Label>
                <Input
                  id="recovery-email"
                  type="email"
                  autoComplete="email"
                  placeholder="matteo@fuocolento.com"
                  value={email}
                  required
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            )}
            <Button type="submit" size="lg" className="w-full" disabled={busy}>
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Un momento…</span>
                </>
              ) : updatePassword ? (
                "Actualizar contraseña"
              ) : (
                "Enviar enlace"
              )}
            </Button>
          </form>
        )}

        <div className="border-t border-border pt-4 text-center">
          <Link
            href="/auth/login"
            className="text-sm font-medium text-accent transition-colors hover:text-accent-hover"
          >
            Volver a iniciar sesión
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  return (
    <React.Suspense fallback={<div className="min-h-dvh bg-canvas" />}>
      <AuthFormInner mode={mode} />
    </React.Suspense>
  );
}
