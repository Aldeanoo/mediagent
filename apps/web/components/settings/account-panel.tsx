"use client";

import Link from "next/link";
import { Check, LogOut, Sparkles, UserRound } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ToneBadge } from "@/components/studio/ui-primitives";
import { formatDateShort } from "@/lib/utils";

function formatProvider(provider?: string | null, isMock?: boolean): string {
  if (isMock) return "Modo demostración";
  switch (provider?.toLowerCase()) {
    case "google":
      return "Google";
    case "github":
      return "GitHub";
    case "discord":
      return "Discord";
    case "apple":
      return "Apple";
    case "spotify":
      return "Spotify";
    case "email":
      return "Correo y contraseña";
    default:
      return provider ? provider.charAt(0).toUpperCase() + provider.slice(1) : "Supabase Auth";
  }
}

function initialsOf(name?: string | null, email?: string | null): string {
  const source = (name || email || "MO").trim();
  const words = source.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0]![0]}${words[1]![0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

const HACKATHON_PERKS = [
  "Equipos locales (CLI/worker) y renders ilimitados",
  "Asistente IA lateral con MiniMax M4",
  "Estudio web Astro + integración Umami",
  "Extensión Chrome / Edge para analíticas sociales",
];

export function AccountPanel({
  isMock,
  userEmail,
  userName,
  userProvider,
  userCreatedAt,
  businessName,
  onSignOut,
}: {
  isMock: boolean;
  userEmail: string | null;
  userName: string | null;
  userProvider?: string | null;
  userCreatedAt?: string | null;
  businessName: string;
  onSignOut: () => Promise<void>;
}) {
  const displayEmail = userEmail ?? (isMock ? "demo@fuocolento.example" : "Sin correo");
  const displayName = userName ?? (userEmail ? userEmail.split("@")[0] ?? "Usuario" : "Cuenta");
  const joinedLabel = userCreatedAt ? formatDateShort(userCreatedAt) : "Sesión actual";

  return (
    <div className="grid gap-4 @2xl:grid-cols-2 items-start">
      <Card className="py-4 gap-3">
        <CardHeader className="px-4">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar className="size-10 shrink-0 rounded-lg">
              <AvatarFallback className="rounded-lg bg-primary-soft text-primary font-semibold text-sm">
                {initialsOf(displayName, displayEmail)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <CardTitle as="h2" className="text-base font-semibold flex items-center gap-2">
                <UserRound aria-hidden="true" className="size-4 text-primary shrink-0" />
                Cuenta
              </CardTitle>
              <CardDescription translate="no" className="text-xs wrap-anywhere">
                {isMock ? "Espacio de demostración · " + displayEmail : displayEmail}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="px-4 flex flex-col gap-4">
          <dl className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3 rounded-lg border bg-muted/20 p-3 text-xs sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-muted-foreground">Correo electrónico</dt>
              <dd translate="no" className="font-medium text-foreground wrap-anywhere pt-0.5">{displayEmail}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-foreground">Proveedor de acceso</dt>
              <dd className="font-medium text-foreground wrap-anywhere pt-0.5">{formatProvider(userProvider, isMock)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-foreground">Fecha de alta</dt>
              <dd className="font-medium text-foreground pt-0.5 tabular-nums">{joinedLabel}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-foreground">Negocio activo</dt>
              <dd className="font-medium text-foreground wrap-anywhere pt-0.5">{businessName}</dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-2">
            {isMock ? (
              <Button asChild size="sm" variant="outline">
                <Link href="/auth/login">Iniciar sesión</Link>
              </Button>
            ) : (
              <Button type="button" size="sm" variant="outline" onClick={() => void onSignOut()}>
                <LogOut aria-hidden="true" data-icon="inline-start" />
                Cerrar sesión
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="py-4 gap-3">
        <CardHeader className="px-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle as="h2" className="text-base font-semibold flex items-center gap-2">
              <Sparkles aria-hidden="true" className="size-4 text-primary shrink-0" />
              Plan actual
            </CardTitle>
            <ToneBadge tone="primary" dot>
              Hackathon
            </ToneBadge>
          </div>
          <CardDescription className="text-xs">
            Tu cuenta utiliza el plan <strong>Hackathon</strong> con acceso completo al estudio, equipo local e integraciones.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 flex flex-col gap-3 text-xs">
          <ul className="grid gap-2 rounded-lg border bg-muted/20 p-3">
            {HACKATHON_PERKS.map((perk) => (
              <li key={perk} className="flex items-start gap-2 text-foreground">
                <Check aria-hidden="true" className="size-3.5 shrink-0 text-success mt-0.5" />
                <span>{perk}</span>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between rounded-md bg-primary-soft/60 px-3 py-2 text-xs">
            <span className="font-medium text-foreground">Edición Hackathon</span>
            <ToneBadge tone="success" dot>Activo</ToneBadge>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
