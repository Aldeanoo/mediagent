"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Cloud, Copy, Globe, HelpCircle, Puzzle, RefreshCw, ShieldOff } from "lucide-react";
import {
  ANALYTICS_EXTENSION_ID,
  ANALYTICS_EXTENSION_NAME,
  type AnalyticsReading,
  type Device,
  type ExtensionStatusResponse,
} from "@mos/schemas";
import { api, type LinkStartResult } from "@/lib/api";
import * as env from "@/lib/env";
import {
  queryExtensionStatus,
  triggerExtensionSync,
  type ExtensionBridgeStatus,
} from "@/lib/extension-bridge";
import { Button } from "@/components/ui/button";
import { useProfileGate } from "@/components/workspace/missing-profile-notice";
import { PAGE_SUBNAV_SCROLL_MARGIN } from "@/components/workspace/page-subnav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ToneBadge } from "@/components/studio/ui-primitives";
import { dateLabel } from "./report-format";

export const networkLabels = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", youtube: "YouTube" };

const readingStatus = {
  ok: "Lectura completada",
  login_wall: "Inicio de sesión o límite de la red",
  captcha: "Captcha",
  not_found: "Perfil no disponible",
  error: "Error de lectura",
  skipped: "Omitida",
} as const;

export function sourceLabel(source: string) {
  if (source === "csv_import" || source === "csv") return "Importado";
  if (source === "extension") return "Extensión";
  if (source === "oauth_api") return "Registro anterior";
  return "Público";
}

function ageLabel(when: string) {
  const diffMs = Math.max(0, Date.now() - Date.parse(when));
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes === 0) return "ahora mismo";
  const format = new Intl.RelativeTimeFormat("es", { numeric: "always" });
  if (minutes < 60) return format.format(-minutes, "minute");
  if (minutes < 1440) return format.format(-Math.floor(minutes / 60), "hour");
  return format.format(-Math.floor(minutes / 1440), "day");
}

function configuredExtensionId(): string {
  try {
    if (typeof env.getExtensionId === "function") return env.getExtensionId();
  } catch {
    // Partial @/lib/env mocks in unit tests may omit getExtensionId.
  }
  return ANALYTICS_EXTENSION_ID;
}

function formatBrowserOs(browser?: string, browserVersion?: string, os?: string): string | null {
  const parts: string[] = [];
  if (browser) parts.push(browserVersion ? `${browser} ${browserVersion}` : browser);
  if (os) parts.push(os);
  return parts.length ? parts.join(" · ") : null;
}

export function ReadingLog({ readings }: { readings: AnalyticsReading[] }) {
  if (!readings.length) return <p className="text-sm text-muted-foreground">Todavía no hay lecturas.</p>;
  return (
    <details className="rounded-lg border">
      <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm font-medium">Registro de lecturas</summary>
      <ul className="divide-y border-t">
        {readings.slice(0, 15).map((reading, index) => (
          <li key={reading.profileUrl + reading.collectedAt + index} className="flex flex-col gap-1 px-3 py-2 text-sm">
            <span className="break-all font-medium">{networkLabels[reading.platform]} · {reading.handle}</span>
            <span className="text-xs text-muted-foreground">{readingStatus[reading.status]} · {sourceLabel(reading.source)} · {dateLabel(reading.collectedAt)}</span>
            {reading.accountInsights && reading.status === "ok" && (
              <div className="text-xs text-muted-foreground">
                {reading.accountInsights.periodStart.slice(0, 10)} a {reading.accountInsights.periodEnd.slice(0, 10)}
                {([
                  ["reach", "Alcance"], ["impressions", "Impresiones"], ["views", "Vistas"],
                  ["profileVisits", "Visitas al perfil"], ["newFollowers", "Nuevos seguidores"], ["interactions", "Interacciones"],
                ] as const).map(([field, label]) => {
                  const value = reading.accountInsights?.[field];
                  return value === undefined ? null : <span key={field}> · {label} {value.toLocaleString("es")}</span>;
                })}
              </div>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ExtensionSettings({
  businessId,
  isMock,
  readings = [],
  settings = false,
  onSyncStarted,
  onStatusChange,
}: {
  businessId: string;
  isMock: boolean;
  readings?: AnalyticsReading[];
  settings?: boolean;
  onSyncStarted?: () => void;
  onStatusChange?: () => void;
}) {
  const [devices, setDevices] = useState<Device[]>();
  const [serverStatus, setServerStatus] = useState<ExtensionStatusResponse | null>(null);
  const [code, setCode] = useState<LinkStartResult>();
  const [busy, setBusy] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const profileGate = useProfileGate("sync-analytics", businessId);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [extensionStatus, setExtensionStatus] = useState<ExtensionBridgeStatus>(() => ({
    state: "checking",
    extensionId: configuredExtensionId(),
  }));

  const refreshBridge = useCallback(async () => {
    const status = await queryExtensionStatus();
    setExtensionStatus(status);
    return status;
  }, []);

  const refreshServer = useCallback(async () => {
    const [nextDevices, nextServer] = await Promise.all([
      api.listDevices?.(businessId).catch(() => undefined),
      api.extensionStatus?.(businessId).catch(() => null),
    ]);
    if (nextDevices !== undefined) setDevices(nextDevices);
    if (nextServer !== undefined) setServerStatus(nextServer);
    return { nextDevices, nextServer };
  }, [businessId]);

  useEffect(() => {
    let active = true;
    void api.listDevices?.(businessId)?.then((result) => {
      if (active) setDevices(result);
    }, () => {
      if (active) setError("No se pudo consultar el emparejamiento.");
    });
    void api.extensionStatus?.(businessId)?.then((result) => {
      if (active) setServerStatus(result);
    }, () => {
      // Fallback gracefully to listDevices + bridge when extensionStatus isn't available.
    });
    void queryExtensionStatus().then((status) => {
      if (active) setExtensionStatus(status);
    });
    return () => { active = false; };
  }, [businessId]);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo completar la acción.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncNow() {
    setSyncingNow(true);
    setError("");
    setMessage("");
    try {
      const result = await triggerExtensionSync(businessId);
      if (result.ok) {
        setMessage("Lectura iniciada en la extensión. Los datos aparecerán aquí al terminar.");
        void refreshBridge();
        void refreshServer();
        onSyncStarted?.();
      } else {
        setError(result.message);
        if (result.reason === "not_installed" || result.reason === "unpaired") {
          void refreshBridge();
        }
      }
    } finally {
      setSyncingNow(false);
    }
  }

  const active = devices?.filter(
    (device) => (device.kind === "extension" || device.name === ANALYTICS_EXTENSION_NAME) && !device.revokedAt,
  ) ?? [];
  const extensionReadings = readings.filter((reading) => reading.source === "extension");
  const latest = new Map<string, AnalyticsReading>();
  for (const reading of extensionReadings) if (!latest.has(reading.profileUrl)) latest.set(reading.profileUrl, reading);
  const attention = [...latest.values()].filter((reading) => reading.status === "login_wall" || reading.status === "captcha");

  // Dual-source connection state: combine server status (active tokens / recent ingests) + chrome.runtime bridge.
  const serverPaired = Boolean(serverStatus?.paired || active.length > 0);
  const serverConnected = Boolean(
    serverStatus?.connected
    || active.some((d) => d.workerOnline)
    || (serverStatus?.recentReadingsCount ?? 0) > 0,
  );
  const bridgeInstalled = extensionStatus.state === "installed";
  const bridgePaired = bridgeInstalled && extensionStatus.paired;
  const isConnected = serverConnected || bridgePaired;

  const primaryBadge: { label: string; tone: "success" | "primary" | "neutral" } | null = (() => {
    if (isConnected) {
      return {
        label: bridgePaired ? "Conectada" : "Conectada (servidor)",
        tone: "success",
      };
    }
    if (serverPaired) {
      return { label: "Emparejada", tone: "primary" };
    }
    if (bridgeInstalled) {
      return { label: "Instalada", tone: "primary" };
    }
    if (extensionStatus.state === "not_detected") {
      return { label: "No detectada", tone: "neutral" };
    }
    return null;
  })();

  const serverBrowserOs = formatBrowserOs(
    serverStatus?.browser ?? active[0]?.metadata?.browser,
    serverStatus?.browserVersion ?? active[0]?.metadata?.browserVersion,
    serverStatus?.os ?? active[0]?.metadata?.os,
  );
  const serverVersion = serverStatus?.extensionVersion ?? active[0]?.metadata?.extensionVersion;
  const serverLastIngest = serverStatus?.lastIngestAt ?? active[0]?.metadata?.lastIngestAt ?? extensionReadings[0]?.collectedAt;
  const serverLastRead = serverStatus?.lastReadAt ?? active[0]?.metadata?.lastReadAt ?? active[0]?.lastSeenAt;
  const serverPairedAt = serverStatus?.pairedAt ?? active[0]?.pairedAt;
  const canShowSyncButton = !settings || bridgePaired;

  const handleRevoke = (deviceId: string) =>
    void act(async () => {
      const revoked = await api.revokeDevice(deviceId);
      setDevices((items) => items?.map((item) => (item.id === revoked.id ? revoked : item)));
      await refreshServer();
      onStatusChange?.();
      setMessage("Extensión desvinculada de este negocio.");
    });

  if (settings) {
    return (
      <div className="grid min-w-0 items-start gap-3 @3xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Card id="extension-navegador" className={`${PAGE_SUBNAV_SCROLL_MARGIN} min-w-0 py-4 gap-3`}>
          <CardHeader className="px-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <Puzzle aria-hidden="true" className="size-4 shrink-0 text-primary" />
                <CardTitle as="h2" className="text-base font-semibold">Extensión del navegador</CardTitle>
                {primaryBadge ? (
                  <ToneBadge tone={primaryBadge.tone} dot={primaryBadge.tone !== "neutral"}>
                    {primaryBadge.label}
                  </ToneBadge>
                ) : null}
                {isMock ? <ToneBadge tone="warning">Ejemplo</ToneBadge> : null}
              </div>
              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground">
                    <HelpCircle aria-hidden="true" data-icon="inline-start" />
                    Ayuda
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 text-xs flex flex-col gap-2">
                  <p className="font-semibold text-foreground">¿Cómo detectamos la extensión?</p>
                  <p className="text-muted-foreground leading-relaxed">
                    Combinamos dos fuentes: la actividad registrada en el servidor (tokens activos e ingestas) y el puente directo del navegador (<code className="font-mono">chrome.runtime</code>).
                  </p>
                  <p className="text-muted-foreground leading-relaxed">
                    Si abres la web en otro navegador, perfil o puerto distinto de <code className="font-mono">localhost:3000</code>, el puente local no responderá pero el estado seguirá mostrando <strong>Conectada</strong> si hay actividad reciente en el servidor.
                  </p>
                </PopoverContent>
              </Popover>
            </div>
            <CardDescription className="text-xs">
              Recoge estadísticas de tus perfiles y de la competencia desde Chrome o Edge.
            </CardDescription>
          </CardHeader>

          <CardContent className="px-4 flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              {canShowSyncButton ? (
                <Button
                  size="sm"
                  variant="default"
                  disabled={busy || syncingNow}
                  onClick={() => profileGate.guard(() => void handleSyncNow())}
                >
                  <RefreshCw aria-hidden="true" data-icon="inline-start" className={syncingNow ? "animate-spin" : undefined} />
                  {syncingNow ? "Sincronizando…" : "Sincronizar ahora"}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                disabled={busy || syncingNow}
                onClick={() => void act(async () => setCode(await api.extensionLinkStart(businessId)))}
              >
                Generar código
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || syncingNow}
                onClick={() => void act(async () => {
                  await Promise.all([refreshServer(), refreshBridge()]);
                  setMessage("Estado de la extensión actualizado.");
                })}
              >
                <RefreshCw aria-hidden="true" data-icon="inline-start" /> Comprobar estado
              </Button>
            </div>

            {code ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-secondary/40 px-3 py-2" role="status">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{isMock ? "Código de ejemplo" : "Código de emparejamiento"}</span>
                  <code className="font-mono text-sm font-semibold tracking-widest">{code.code}</code>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs"
                  aria-label="Copiar código"
                  onClick={() => void act(async () => {
                    await navigator.clipboard.writeText(code.code);
                    setMessage("Código copiado.");
                  })}
                >
                  <Copy aria-hidden="true" data-icon="inline-start" /> Copiar
                </Button>
              </div>
            ) : null}

            {message ? (
              <p role="status" className="flex items-center gap-1.5 rounded-md border border-success/25 bg-success-soft px-2.5 py-1.5 text-xs text-foreground">
                <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0 text-success" />
                <span>{message}</span>
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-xs text-destructive">
                {error}
              </p>
            ) : null}

            {/* Dual-source status cards */}
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/20 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Cloud aria-hidden="true" className="size-3.5 text-primary" />
                    Servidor (API)
                  </span>
                  <ToneBadge tone={serverConnected ? "success" : serverPaired ? "primary" : "neutral"} dot={serverPaired}>
                    {serverConnected ? "Conectada" : serverPaired ? "Emparejada" : "Sin emparejar"}
                  </ToneBadge>
                </div>
                <dl className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,0.9fr)] gap-x-2 gap-y-1 text-xs pt-0.5">
                  <div>
                    <dt className="text-muted-foreground">Navegador / SO</dt>
                    <dd className="font-medium text-foreground truncate">{serverBrowserOs ?? "Sin datos"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Versión</dt>
                    <dd className="font-mono text-foreground">{serverVersion ? `v${serverVersion}` : "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Última lectura</dt>
                    <dd className="text-foreground">{serverLastRead ? ageLabel(serverLastRead) : "Sin lecturas"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Última ingesta</dt>
                    <dd className="text-foreground">
                      {serverLastIngest ? ageLabel(serverLastIngest) : "Sin ingestas"}
                    </dd>
                  </div>
                </dl>
                {serverPairedAt ? (
                  <p className="text-[11px] text-muted-foreground pt-0.5">
                    Emparejada el {dateLabel(serverPairedAt)}
                    {serverStatus?.recentReadingsCount ? ` · ${serverStatus.recentReadingsCount} lecturas en 24 h` : ""}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/20 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Globe aria-hidden="true" className="size-3.5 text-primary" />
                    Este navegador
                  </span>
                  <ToneBadge
                    tone={bridgePaired ? "success" : bridgeInstalled ? "primary" : "neutral"}
                    dot={bridgeInstalled}
                  >
                    {bridgePaired ? "En línea" : bridgeInstalled ? "Instalada" : "Sin puente"}
                  </ToneBadge>
                </div>
                <p className="text-xs font-medium text-foreground">
                  {extensionStatus.state === "checking" && "Comprobando extensión en este navegador…"}
                  {extensionStatus.state === "not_detected" && "Extensión no detectada en este navegador"}
                  {extensionStatus.state === "installed" && (
                    extensionStatus.paired
                      ? "Extensión detectada · Emparejada en este navegador"
                      : "Extensión detectada · Sin emparejar en este navegador"
                  )}
                </p>
                {extensionStatus.state === "installed" ? (
                  <p className="text-[11px] text-muted-foreground">
                    {extensionStatus.lastRunAt
                      ? `Última lectura local: ${ageLabel(extensionStatus.lastRunAt)}`
                      : "Sin lecturas locales todavía."}
                    {extensionStatus.lastResults.length > 0
                      ? ` · ${extensionStatus.lastResults.map((item) => `${networkLabels[item.platform]}: ${readingStatus[item.status]}`).join(" · ")}`
                      : ""}
                  </p>
                ) : null}
                {extensionStatus.state === "not_detected" ? (
                  <p className="text-[11px] text-muted-foreground leading-snug">
                    {serverConnected
                      ? "Funciona vía servidor. Para sincronizar desde esta pestaña usa Chrome/Edge en localhost:3000."
                      : "Carga extension/marketing-os en Chrome o Edge y abre desde localhost:3000."}
                  </p>
                ) : null}
                <p className="text-[11px] text-muted-foreground">
                  ID fijo: <code className="font-mono break-all">{extensionStatus.extensionId}</code>
                </p>
              </div>
            </div>

            {attention.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {attention.map((reading) => (
                  <ToneBadge key={reading.profileUrl} tone="warning">
                    {networkLabels[reading.platform]} · {readingStatus[reading.status]}
                  </ToneBadge>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-3 min-w-0">
          <Card className="py-4 gap-2.5">
            <CardHeader className="px-4">
              <CardTitle as="h3" className="text-sm font-semibold">Conexiones emparejadas</CardTitle>
              <CardDescription className="text-xs">
                {active.length > 0
                  ? `${active.length} ${active.length === 1 ? "extensión activa" : "extensiones activas"} en este negocio.`
                  : "Ninguna extensión vinculada todavía."}
              </CardDescription>
            </CardHeader>
            <CardContent className="px-4">
              {active.length > 0 ? (
                <ul className="flex flex-col gap-2">
                  {active.slice(0, 3).map((device) => {
                    const info = formatBrowserOs(device.metadata?.browser, device.metadata?.browserVersion, device.metadata?.os);
                    return (
                      <li key={device.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-xs">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <span className="font-medium text-foreground truncate">
                            {info ?? device.name}
                            {device.metadata?.extensionVersion ? ` · v${device.metadata.extensionVersion}` : ""}
                          </span>
                          <span className="text-muted-foreground">
                            {device.lastSeenAt ? `Última actividad ${ageLabel(device.lastSeenAt)}` : "Acceso activo"}
                          </span>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          disabled={busy || syncingNow}
                          onClick={() => handleRevoke(device.id)}
                        >
                          <ShieldOff aria-hidden="true" data-icon="inline-start" />
                          Desvincular
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Pulsa <strong>Generar código</strong> y pégalo en el popup de la extensión para emparejarla.
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="py-4 gap-2.5">
            <CardHeader className="px-4">
              <CardTitle as="h3" className="text-sm font-semibold">Instalación en Chrome / Edge</CardTitle>
            </CardHeader>
            <CardContent className="px-4">
              <ol className="ml-4 flex list-decimal flex-col gap-1 text-xs text-muted-foreground leading-relaxed">
                <li>Ejecuta <code className="font-mono text-foreground">pnpm extension:release</code> en la raíz del repo.</li>
                <li>Abre <code className="font-mono text-foreground">chrome://extensions</code> o <code className="font-mono text-foreground">edge://extensions</code> y activa el modo desarrollador.</li>
                <li>Pulsa <strong>Cargar descomprimida</strong> y elige <code className="font-mono text-foreground">extension/marketing-os</code>.</li>
                <li>Genera un código aquí e introdúcelo en la extensión (caduca en 10 min).</li>
              </ol>
            </CardContent>
          </Card>
        </div>
        {profileGate.dialog}
      </div>
    );
  }

  return (
    <Card id="extension-navegador" className={`${PAGE_SUBNAV_SCROLL_MARGIN} min-w-0`}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Puzzle aria-hidden="true" className="size-4 shrink-0 text-primary" />
          <CardTitle as="h2" className="text-base font-semibold">Extensión para Chrome/Edge</CardTitle>
          {primaryBadge ? (
            <ToneBadge tone={primaryBadge.tone} dot={primaryBadge.tone !== "neutral"}>
              {primaryBadge.label}
            </ToneBadge>
          ) : null}
        </div>
        <CardDescription>Recoge estadísticas de tus perfiles y de la competencia desde el navegador.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <ol className="ml-5 flex list-decimal flex-col gap-1 text-muted-foreground">
          <li>Ejecuta <code className="break-all">pnpm extension:release</code> en la raíz del repositorio.</li>
          <li>Abre <code>chrome://extensions</code> en Chrome o <code>edge://extensions</code> en Edge y activa el modo de desarrollador.</li>
          <li>Elige <strong>Cargar descomprimida</strong> y selecciona <code className="break-all">extension/marketing-os</code>.</li>
          <li>Genera un código y escríbelo en la extensión. Caduca en 10 minutos y se puede usar una vez.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="default"
            disabled={busy || syncingNow}
            onClick={() => profileGate.guard(() => void handleSyncNow())}
          >
            <RefreshCw aria-hidden="true" data-icon="inline-start" className={syncingNow ? "animate-spin" : undefined} />
            {syncingNow ? "Sincronizando…" : "Sincronizar ahora"}
          </Button>
          <Button size="sm" variant="outline" disabled={busy || syncingNow} onClick={() => void act(async () => setCode(await api.extensionLinkStart(businessId)))}>Generar código</Button>
          <Button size="sm" variant="ghost" asChild><Link href="/app/settings?tab=extension">Configuración de la extensión</Link></Button>
        </div>
        {code && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3" role="status">
            <span className="text-xs text-muted-foreground">{isMock ? "Código de ejemplo" : "Código de emparejamiento"}</span>
            <code className="font-mono font-semibold tracking-widest">{code.code}</code>
            <Button size="icon-sm" variant="ghost" aria-label="Copiar código" onClick={() => void act(async () => {
              await navigator.clipboard.writeText(code.code);
              setMessage("Código copiado.");
            })}><Copy aria-hidden="true" /></Button>
          </div>
        )}
        {message && <p role="status">{message}</p>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/20 p-3">
          <p className="font-medium">
            {extensionStatus.state === "checking" && "Comprobando extensión en este navegador…"}
            {extensionStatus.state === "not_detected" && "Extensión no detectada en este navegador"}
            {extensionStatus.state === "installed" && (
              extensionStatus.paired
                ? "Extensión detectada · Emparejada en este navegador"
                : "Extensión detectada · Sin emparejar en este navegador"
            )}
          </p>
          {extensionStatus.state === "installed" && (
            <>
              <p className="text-xs text-muted-foreground">
                {extensionStatus.lastRunAt
                  ? `Última lectura en este navegador: ${ageLabel(extensionStatus.lastRunAt)} (${dateLabel(extensionStatus.lastRunAt)})`
                  : "Todavía no hay lecturas completadas en este navegador."}
              </p>
              {extensionStatus.lastResults.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {extensionStatus.lastResults
                    .map((item) => `${networkLabels[item.platform]}: ${readingStatus[item.status]}`)
                    .join(" · ")}
                </p>
              )}
            </>
          )}
          {extensionStatus.state === "not_detected" && (
            <p className="text-xs text-muted-foreground">
              {serverConnected
                ? "Conectada mediante el servidor. Para lanzar lecturas desde esta pestaña abre Chrome o Edge en localhost:3000."
                : "Carga la carpeta extension/marketing-os en Chrome o Edge y abre la web desde http://localhost:3000 o http://127.0.0.1:3000."}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            ID fijo: <code className="font-mono break-all">{extensionStatus.extensionId}</code>
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <p>
            <span className="font-medium">
              {serverConnected ? "Conectada en la API" : serverPaired ? "Emparejada en la API" : devices ? "Pendiente de emparejar" : "Estado de emparejamiento"}
            </span>
            {serverLastIngest && <span className="text-muted-foreground"> · Última lectura {ageLabel(serverLastIngest)}</span>}
          </p>
          {attention.map((reading) => <p key={reading.profileUrl} className="text-warning-foreground">Necesita atención · {networkLabels[reading.platform]} · {readingStatus[reading.status]}</p>)}
        </div>
        <ReadingLog readings={extensionReadings} />
      </CardContent>
      {profileGate.dialog}
    </Card>
  );
}
