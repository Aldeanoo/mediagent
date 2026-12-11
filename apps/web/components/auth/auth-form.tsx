"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { isMockMode, isSupabaseConfigured } from "@/lib/env";
import { formatAuthError } from "@/lib/supabase/auth-errors";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

function getSafeNextPath(raw: string | null, fallback: string): string {
  if (!raw || !/^\/(?:app|onboarding)(?:[/?#]|$)/.test(raw) || /[\\\u0000-\u0020\u007f]/.test(raw)) return fallback;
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
      <header className="border-b border-border bg-canvas px-4 sm:px-6 h-16 flex items-center justify-between">
        <Link
          href="/"
          className="flex items-center gap-2.5 font-display text-lg font-semibold text-ink"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-sm font-bold text-white">
            M
          </span>
          Marketing OS
        </Link>
        <Link href="/" className="text-sm text-ink-muted hover:text-ink">
          Volver al inicio
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md space-y-5">
          {mock ? (
            <div className="rounded-xl border border-[#e5c1b9] bg-accent-soft/80 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Badge variant="accent" className="bg-panel">
                  Datos de demostración
                </Badge>
              </div>
              <p className="text-sm text-ink-muted leading-relaxed">
                Tienes activado el modo de prueba local. Puedes entrar directamente al estudio de{" "}
                <strong className="font-medium text-ink">Pizzeria Fuoco Lento</strong> sin iniciar
                sesión en Supabase.
              </p>
              <Button variant="primary" className="w-full" asChild>
                <Link href="/app">Entrar al estudio de demostración</Link>
              </Button>
            </div>
          ) : null}

          {mock ? null : recovery === "request" || recovery === "update" ? (
            <PasswordRecovery key={recovery} updatePassword={recovery === "update"} />
          ) : <Card>
            <CardHeader>
              <CardTitle className="text-2xl">
                {mode === "login" ? "Entra a tu estudio" : "Crea tu cuenta"}
              </CardTitle>
              <CardDescription>
                {mode === "login"
                  ? "Accede con tu correo y contraseña para revisar tus campañas, reglas y renders."
                  : "Configura tu cuenta para dar de alta tu negocio y vincular tus carpetas o tu web."}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              {!supabaseReady ? (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-lg border border-[#ebd2a2] bg-warn-soft p-3 text-xs text-ink"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-warn mt-0.5" />
                  <span>
                    Faltan las credenciales de Supabase en el archivo <code className="font-mono">.env</code>{" "}
                    de la raíz (<code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> y{" "}
                    <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>).
                  </span>
                </div>
              ) : null}

              {error ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-[#ecc0c0] bg-error-soft p-3 text-sm text-error"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              ) : null}

              {notice ? (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-lg border border-[#bdd9ca] bg-ok-soft p-3 text-sm text-ok"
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
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="auth-password">Contraseña</Label>
                  <Input
                    id="auth-password"
                    type="password"
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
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
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                    />
                  </div>
                ) : null}

                <Button
                  type="submit"
                  variant="primary"
                  className="w-full"
                  disabled={submitting || !supabaseReady}
                >
                  {submitting
                    ? mode === "login"
                      ? "Entrando..."
                      : "Creando cuenta..."
                    : mode === "login"
                      ? "Entrar"
                      : "Crear cuenta"}
                </Button>
              </form>

              {mode === "login" && supabaseReady ? (
                <Link href="/auth/login?recovery=request" className="text-sm font-medium text-accent">
                  ¿Olvidaste tu contraseña?
                </Link>
              ) : null}
              <p className="text-center text-sm text-ink-muted pt-2">
                {mode === "login" ? (
                  <>
                    ¿Todavía no tienes cuenta?{" "}
                    <Link
                      href="/auth/register"
                      className="font-medium text-accent hover:text-accent-hover"
                    >
                      Regístrate aquí
                    </Link>
                  </>
                ) : (
                  <>
                    ¿Ya tienes cuenta?{" "}
                    <Link
                      href="/auth/login"
                      className="font-medium text-accent hover:text-accent-hover"
                    >
                      Entrar
                    </Link>
                  </>
                )}
              </p>
            </CardContent>
          </Card>}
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

    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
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
        setNotice("Si existe una cuenta con ese correo, recibirás un enlace. Ábrelo en este navegador.");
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
      setError(err instanceof Error ? formatAuthError(err.message) : "No se pudo completar la recuperación.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{updatePassword ? "Elige una contraseña nueva" : "Recupera tu contraseña"}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? <p role="alert" className="text-sm text-error">{error}</p> : null}
        {notice ? <p role="status" className="text-sm text-ok">{notice}</p> : null}
        {updatePassword && notice ? (
          <Link href="/app" className="text-sm font-medium text-accent">Entrar al estudio</Link>
        ) : updatePassword && !recoveryUser ? (
          recoveryUser === undefined ? <p role="status">Comprobando enlace…</p> : (
            <p role="alert" className="text-sm text-error">
              El enlace ya no está disponible en este navegador.{" "}
              <Link href={requestUrl} className="font-medium underline">Solicitar otro enlace</Link>
            </p>
          )
        ) : (
          <form onSubmit={submit} className="space-y-3">
            {updatePassword ? (
              <>
                <Label htmlFor="recovery-password">Contraseña nueva</Label>
                <Input id="recovery-password" type="password" autoComplete="new-password" value={password}
                  required onChange={(e) => setPassword(e.target.value)} />
                <Label htmlFor="recovery-confirm">Repite la contraseña nueva</Label>
                <Input id="recovery-confirm" type="password" autoComplete="new-password" value={confirmation}
                  required onChange={(e) => setConfirmation(e.target.value)} />
              </>
            ) : (
              <>
                <Label htmlFor="recovery-email">Correo electrónico</Label>
                <Input id="recovery-email" type="email" autoComplete="email" value={email}
                  required onChange={(e) => setEmail(e.target.value)} />
              </>
            )}
            <Button type="submit" disabled={busy}>
              {busy ? "Un momento…" : updatePassword ? "Actualizar contraseña" : "Enviar enlace"}
            </Button>
          </form>
        )}
        <Link href="/auth/login" className="block text-sm font-medium text-accent">Volver a iniciar sesión</Link>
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
