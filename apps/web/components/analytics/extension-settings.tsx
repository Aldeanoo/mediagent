"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Copy, Puzzle, RefreshCw } from "lucide-react";
import {
  ANALYTICS_EXTENSION_ID,
  ANALYTICS_EXTENSION_NAME,
  type AnalyticsReading,
  type Device,
} from "@mos/schemas";
import { api, type LinkStartResult } from "@/lib/api";
import * as env from "@/lib/env";
import {
  queryExtensionStatus,
  triggerExtensionSync,
  type ExtensionBridgeStatus,
} from "@/lib/extension-bridge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(when)) / 60_000));
  if (minutes === 0) return "ahora mismo";
  const format = new Intl.RelativeTimeFormat("es", { numeric: "always" });
  if (minutes < 60) return format.format(-minutes, "minute");
  if (minutes < 1440) return format.format(-Math.floor(minutes / 60), "hour");
  return format.format(-Math.floor(minutes / 1440), "day");
}

function configuredExtensionId(): string {
  return typeof env.getExtensionId === "function" ? env.getExtensionId() : ANALYTICS_EXTENSION_ID;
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

export function ExtensionSettings({ businessId, isMock, readings = [], settings = false, onSyncStarted }: {
  businessId: string;
  isMock: boolean;
  readings?: AnalyticsReading[];
  settings?: boolean;
  onSyncStarted?: () => void;
}) {
  const [devices, setDevices] = useState<Device[]>();
  const [code, setCode] = useState<LinkStartResult>();
  const [busy, setBusy] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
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

  useEffect(() => {
    let active = true;
    void api.listDevices?.(businessId)?.then((result) => {
      if (active) setDevices(result);
    }, () => {
      if (active) setError("No se pudo consultar el emparejamiento.");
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

  const active = devices?.filter((device) => device.name === ANALYTICS_EXTENSION_NAME && !device.revokedAt) ?? [];
  const extensionReadings = readings.filter((reading) => reading.source === "extension");
  const latest = new Map<string, AnalyticsReading>();
  for (const reading of extensionReadings) if (!latest.has(reading.profileUrl)) latest.set(reading.profileUrl, reading);
  const attention = [...latest.values()].filter((reading) => reading.status === "login_wall" || reading.status === "captcha");
  const canShowSyncButton = !settings || (extensionStatus.state === "installed" && extensionStatus.paired);

  return (
    <Card id="extension-navegador" className="scroll-mt-20 min-w-0">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Puzzle aria-hidden="true" className="size-4 shrink-0 text-primary" />
          <CardTitle as="h2" className="text-base font-semibold">{settings ? "Extensión del navegador" : "Extensión para Chrome/Edge"}</CardTitle>
          {extensionStatus.state === "installed" && (
            <ToneBadge tone={extensionStatus.paired ? "success" : "primary"} dot>
              {extensionStatus.paired ? "Instalada y emparejada" : "Instalada"}
            </ToneBadge>
          )}
          {extensionStatus.state === "not_detected" && (
            <ToneBadge tone="neutral">No detectada</ToneBadge>
          )}
          {isMock && settings && <ToneBadge tone="warning">Ejemplo</ToneBadge>}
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
          {canShowSyncButton && (
            <Button
              size="sm"
              variant="default"
              disabled={busy || syncingNow}
              onClick={() => void handleSyncNow()}
            >
              <RefreshCw aria-hidden="true" data-icon="inline-start" className={syncingNow ? "animate-spin" : undefined} />
              {syncingNow ? "Sincronizando…" : "Sincronizar ahora"}
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={busy || syncingNow} onClick={() => void act(async () => setCode(await api.extensionLinkStart(businessId)))}>Generar código</Button>
          {settings ? (
            <Button size="sm" variant="ghost" disabled={busy || syncingNow} onClick={() => void act(async () => {
              const [nextDevices] = await Promise.all([
                api.listDevices(businessId),
                refreshBridge(),
              ]);
              setDevices(nextDevices);
            })}>
              <RefreshCw aria-hidden="true" data-icon="inline-start" /> Comprobar estado
            </Button>
          ) : (
            <Button size="sm" variant="ghost" asChild><Link href="/app/settings?tab=extension">Configuración de la extensión</Link></Button>
          )}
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
              Carga la carpeta <code>extension/marketing-os</code> en Chrome o Edge y abre la web desde <code>http://localhost:3000</code> o <code>http://127.0.0.1:3000</code>.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            ID fijo: <code className="font-mono break-all">{extensionStatus.extensionId}</code>
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <p>
            <span className="font-medium">{active.length ? "Emparejada en la API" : devices ? "Pendiente de emparejar" : "Estado de emparejamiento"}</span>
            {extensionReadings[0] && <span className="text-muted-foreground"> · Última lectura {ageLabel(extensionReadings[0].collectedAt)}</span>}
          </p>
          {attention.map((reading) => <p key={reading.profileUrl} className="text-warning-foreground">Necesita atención · {networkLabels[reading.platform]} · {readingStatus[reading.status]}</p>)}
        </div>
        {settings && active.length > 0 && (
          <ul className="flex flex-col gap-2">
            {active.map((device) => <li key={device.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2">
              <span>{device.lastSeenAt ? "Último acceso " + dateLabel(device.lastSeenAt) : "Acceso activo"}</span>
              <Button size="sm" variant="outline" disabled={busy || syncingNow} onClick={() => void act(async () => {
                const revoked = await api.revokeDevice(device.id);
                setDevices((items) => items?.map((item) => item.id === revoked.id ? revoked : item));
              })}>Revocar acceso</Button>
            </li>)}
          </ul>
        )}
        {!settings && <ReadingLog readings={extensionReadings} />}
      </CardContent>
    </Card>
  );
}
