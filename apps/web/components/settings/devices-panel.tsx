"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  Clock3,
  Copy,
  FolderOpen,
  History,
  Laptop,
  Link2,
  Monitor,
  Puzzle,
  RefreshCw,
  Server,
  ShieldOff,
  Smartphone,
  Terminal,
} from "lucide-react";
import { toast } from "sonner";
import { ANALYTICS_EXTENSION_NAME, type Device, type ExtensionStatusResponse } from "@mos/schemas";
import type { ExtensionBridgeStatus } from "@/lib/extension-bridge";
import { api, type LinkStartResult } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/env";
import { isExpired } from "@/lib/signed-media";
import { CopyableId, ToneBadge } from "@/components/studio/ui-primitives";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateShort } from "@/lib/utils";

function isExtensionDevice(device: Device): boolean {
  return device.kind === "extension" || device.name === ANALYTICS_EXTENSION_NAME;
}

function DeviceIcon({ device }: { device: Device }) {
  if (isExtensionDevice(device)) {
    return <Puzzle aria-hidden="true" className="size-4 text-primary" />;
  }
  const Icon = /server|servidor|nas/i.test(device.name)
    ? Server
    : /iphone|ipad|android|móvil|mobile|pixel/i.test(device.name)
      ? Smartphone
      : /laptop|macbook|portátil|notebook/i.test(device.name)
        ? Laptop
        : Monitor;
  return <Icon aria-hidden="true" className="size-4 text-primary" />;
}

export function relativeMinutesLabel(iso?: string): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const minutes = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (minutes < 1) return "ahora mismo";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return `hace ${days} d`;
}

export function workerOfflineLabel(device: Device): string {
  if (device.revokedAt) return "Revocado";
  if (device.workerOnline) return "En línea";
  const age = relativeMinutesLabel(device.lastSeenAt);
  return age ? `Sin conexión ${age}` : "Sin conexión";
}

function deviceCapabilityBadges(
  capabilities: Device["capabilities"],
): Array<{ label: string; tone: "success" | "neutral" | "warning" }> {
  if (!capabilities) {
    return [
      { label: "GPU · Sin datos", tone: "neutral" },
      { label: "FFmpeg · Sin datos", tone: "neutral" },
      { label: "Whisper · Sin datos", tone: "neutral" },
    ];
  }
  const verifiedGpu = capabilities.encoders.find((encoder) => encoder.kind === "gpu" && encoder.verified);
  const gpuShort = capabilities.gpus[0]?.replace(/^NVIDIA\s+GeForce\s+/i, "").trim();
  const gpuLabel = verifiedGpu
    ? `${verifiedGpu.name.replace(/^h264_/, "").toUpperCase()} · ${gpuShort || "GPU"}`
    : "CPU (libx264)";

  const ffmpegMatch = capabilities.ffmpegVersion.match(/ffmpeg\s+version\s+([^\s]+)/i);
  const ffmpegLabel = `FFmpeg ${ffmpegMatch?.[1] ?? "OK"}`;

  const whisperBadge = capabilities.hasCudaWhisper
    ? { label: "Whisper CUDA", tone: "success" as const }
    : capabilities.hasWhisper === true
      ? { label: "Whisper CPU", tone: "success" as const }
      : capabilities.hasWhisper === false
        ? { label: "Sin Whisper", tone: "warning" as const }
        : { label: "Whisper · —", tone: "neutral" as const };

  return [
    { label: gpuLabel, tone: verifiedGpu ? "success" : "neutral" },
    { label: ffmpegLabel, tone: "success" },
    whisperBadge,
  ];
}

export function DevicesPanel({
  businessId,
  businessName,
  isMock,
  devices,
  loading,
  error,
  extensionBridge,
  extensionServer,
  onRefresh,
  onRevoke,
}: {
  businessId: string;
  businessName: string;
  isMock: boolean;
  devices: Device[];
  loading: boolean;
  error: string | null;
  extensionBridge: ExtensionBridgeStatus;
  extensionServer: ExtensionStatusResponse | null;
  onRefresh: () => Promise<void>;
  onRevoke: (deviceId: string) => Promise<void>;
}) {
  const [revokingId, setRevokingId] = React.useState<string | null>(null);
  const [deviceToRevoke, setDeviceToRevoke] = React.useState<Device | null>(null);
  const [linkDialogOpen, setLinkDialogOpen] = React.useState(false);
  const [linkTicket, setLinkTicket] = React.useState<LinkStartResult | null>(null);
  const [linking, setLinking] = React.useState(false);
  const [linkErr, setLinkErr] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const activeDevices = React.useMemo(
    () =>
      devices
        .filter((d) => !d.revokedAt)
        .sort((a, b) => {
          const aOnline = a.workerOnline ? 1 : 0;
          const bOnline = b.workerOnline ? 1 : 0;
          if (aOnline !== bOnline) return bOnline - aOnline;
          const aExt = isExtensionDevice(a) ? 1 : 0;
          const bExt = isExtensionDevice(b) ? 1 : 0;
          return aExt - bExt;
        }),
    [devices],
  );
  const revokedDevices = React.useMemo(() => devices.filter((d) => Boolean(d.revokedAt)), [devices]);
  const activeWorkers = activeDevices.filter((d) => !isExtensionDevice(d));
  const activeExtensions = activeDevices.filter((d) => isExtensionDevice(d));

  const cliApiUrl = getApiBaseUrl();
  const linkCommand =
    linkTicket &&
    /^[A-Z0-9]{8}$/i.test(linkTicket.code) &&
    /^https?:\/\/[\w.:[\]-]+(?:\/[\w./-]*)?$/.test(cliApiUrl)
      ? `pnpm --filter @mos/cli start --api-url "${cliApiUrl}" link --code ${linkTicket.code}`
      : null;

  const handleStartLink = async () => {
    if (isMock || linking) return;
    setLinking(true);
    setLinkErr(null);
    setCopied(false);
    try {
      const res = await api.linkStart(businessId);
      setLinkTicket(res);
      toast.success("Código temporal de vinculación generado");
    } catch (err) {
      setLinkErr(err instanceof Error ? err.message : "No se pudo generar el código de vinculación.");
    } finally {
      setLinking(false);
    }
  };

  const handleCopyCommand = async () => {
    if (!linkCommand || !linkTicket || isExpired(linkTicket.expiresAt)) return;
    try {
      await navigator.clipboard.writeText(linkCommand);
      setCopied(true);
      toast.success("Comando copiado al portapapeles");
    } catch {
      setLinkErr("No se pudo copiar. Selecciona el comando manualmente.");
    }
  };

  const confirmRevoke = async () => {
    if (!deviceToRevoke) return;
    setRevokingId(deviceToRevoke.id);
    try {
      await onRevoke(deviceToRevoke.id);
      setDeviceToRevoke(null);
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <Card className="py-4 gap-3">
      <CardHeader className="px-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-0.5">
          <CardTitle as="h2" className="flex flex-wrap items-center gap-2 text-base font-semibold">
            <Laptop aria-hidden="true" className="size-4 shrink-0 text-primary" />
            Dispositivos vinculados
            <ToneBadge tone={activeDevices.length > 0 ? "success" : "neutral"} dot={activeDevices.length > 0}>
              {activeDevices.length} {activeDevices.length === 1 ? "activo" : "activos"}
            </ToneBadge>
          </CardTitle>
          <CardDescription className="text-xs">
            Equipos locales (worker/CLI) y extensión del navegador conectados a {businessName}.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="default"
            size="sm"
            className="h-8 text-xs"
            onClick={() => {
              setLinkDialogOpen(true);
              if (!isMock && !linkTicket) void handleStartLink();
            }}
          >
            <Link2 aria-hidden="true" data-icon="inline-start" />
            Vincular equipo
          </Button>
          {revokedDevices.length > 0 ? (
            <Popover>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs">
                  <History aria-hidden="true" data-icon="inline-start" />
                  Revocados ({revokedDevices.length})
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 p-3">
                <p className="text-xs font-semibold text-foreground mb-2">Dispositivos revocados</p>
                <ul className="flex flex-col gap-1.5 max-h-56 overflow-y-auto">
                  {revokedDevices.map((dev) => (
                    <li key={dev.id} className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-foreground truncate">{dev.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          Revocado {dev.revokedAt ? formatDateShort(dev.revokedAt) : ""}
                        </p>
                      </div>
                      <ToneBadge tone="destructive">Revocado</ToneBadge>
                    </li>
                  ))}
                </ul>
              </PopoverContent>
            </Popover>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            disabled={loading || revokingId !== null}
            onClick={() => void onRefresh()}
          >
            <RefreshCw aria-hidden="true" data-icon="inline-start" className={loading ? "animate-spin" : undefined} />
            Actualizar
          </Button>
        </div>
      </CardHeader>

      <CardContent className="px-4 flex flex-col gap-3">
        {error ? (
          <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs text-destructive">{error}</AlertDescription>
          </Alert>
        ) : null}

        {loading && devices.length === 0 ? (
          <div className="grid gap-3 @2xl:grid-cols-2">
            <Skeleton className="h-44 w-full rounded-lg" />
            <Skeleton className="h-44 w-full rounded-lg" />
          </div>
        ) : activeDevices.length === 0 && !error ? (
          <div className="rounded-lg border border-dashed border-border bg-secondary/30 p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-foreground">No hay equipos ni extensiones vinculadas</p>
              <p className="text-xs text-muted-foreground max-w-xl">
                Vincula tu equipo local con la CLI para renderizar vídeos y sincronizar carpetas fuente, o empareja la extensión Chrome/Edge para recoger estadísticas.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setLinkDialogOpen(true);
                if (!isMock && !linkTicket) void handleStartLink();
              }}
            >
              <Terminal aria-hidden="true" data-icon="inline-start" />
              Vincular equipo local
            </Button>
          </div>
        ) : (
          <div className="grid gap-3 @2xl:grid-cols-2 max-h-[530px] overflow-y-auto pr-0.5">
            {activeDevices.map((dev) => {
              const ext = isExtensionDevice(dev);
              if (ext) {
                const bridgePaired = extensionBridge.state === "installed" && extensionBridge.paired;
                const serverMatch = extensionServer?.devices.find((item) => item.deviceId === dev.id);
                const online = Boolean(dev.workerOnline || serverMatch?.online || bridgePaired);
                const browser = dev.metadata?.browser ?? serverMatch?.browser ?? (bridgePaired ? extensionBridge.browser : undefined);
                const browserVersion = dev.metadata?.browserVersion ?? serverMatch?.browserVersion;
                const os = dev.metadata?.os ?? serverMatch?.os ?? (bridgePaired ? extensionBridge.os : undefined);
                const extVersion = dev.metadata?.extensionVersion ?? serverMatch?.extensionVersion ?? (bridgePaired ? extensionBridge.version : undefined);
                const lastRead = dev.metadata?.lastReadAt ?? serverMatch?.lastReadAt ?? dev.lastSeenAt;
                const lastIngest = dev.metadata?.lastIngestAt ?? serverMatch?.lastIngestAt;
                const pairedAt = dev.pairedAt ?? serverMatch?.pairedAt;

                return (
                  <div
                    key={dev.id}
                    data-device-kind="extension"
                    className="flex flex-col justify-between gap-2.5 rounded-lg border border-border bg-background p-3.5 min-w-0"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-soft">
                          <DeviceIcon device={dev} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="text-sm font-semibold text-foreground truncate">{dev.name}</h3>
                          </div>
                          <p className="text-[11px] text-muted-foreground">Extensión del navegador</p>
                        </div>
                      </div>
                      <ToneBadge tone={online ? "success" : "neutral"} dot>
                        {online ? "Conectada" : "Sin conexión"}
                      </ToneBadge>
                    </div>

                    <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs rounded-md bg-muted/30 px-2.5 py-2">
                      <div>
                        <dt className="text-[11px] text-muted-foreground">Navegador</dt>
                        <dd className="font-medium text-foreground truncate">
                          {browser ? (browserVersion ? `${browser} ${browserVersion}` : browser) : "Chrome / Edge"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-muted-foreground">Sistema operativo</dt>
                        <dd className="font-medium text-foreground truncate">{os ?? "Sin datos"}</dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-muted-foreground">Versión</dt>
                        <dd className="font-mono text-foreground">{extVersion ? `v${extVersion}` : "v1.0.0"}</dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-muted-foreground">Emparejada el</dt>
                        <dd className="text-foreground">{pairedAt ? formatDateShort(pairedAt) : "—"}</dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-muted-foreground">Última lectura</dt>
                        <dd className="text-foreground">{lastRead ? relativeMinutesLabel(lastRead) : "Sin lecturas"}</dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-muted-foreground">Última ingesta</dt>
                        <dd className="text-foreground">{lastIngest ? relativeMinutesLabel(lastIngest) : "Sin ingestas"}</dd>
                      </div>
                    </dl>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <CopyableId label="ID extensión" value={dev.id} compact />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        disabled={revokingId !== null || loading}
                        onClick={() => setDeviceToRevoke(dev)}
                      >
                        <ShieldOff aria-hidden="true" data-icon="inline-start" />
                        {revokingId === dev.id ? "Desvinculando…" : "Desvincular"}
                      </Button>
                    </div>
                  </div>
                );
              }

              const sourceFolders = dev.metadata?.sourceFolders ?? [];
              return (
                <div
                  key={dev.id}
                  data-device-kind="worker"
                  className="flex flex-col justify-between gap-2.5 rounded-lg border border-border bg-background p-3.5 min-w-0"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-soft">
                        <DeviceIcon device={dev} />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-foreground truncate">{dev.name}</h3>
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                          <Clock3 aria-hidden="true" className="size-3 shrink-0" />
                          {dev.lastSeenAt
                            ? `Heartbeat ${relativeMinutesLabel(dev.lastSeenAt)} · ${formatDateShort(dev.lastSeenAt)}`
                            : "Sin heartbeat registrado"}
                        </p>
                      </div>
                    </div>
                    <ToneBadge tone={dev.workerOnline ? "success" : "warning"} dot>
                      {workerOfflineLabel(dev)}
                    </ToneBadge>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {deviceCapabilityBadges(dev.capabilities).map(({ label, tone }) => (
                      <ToneBadge key={label} tone={tone}>{label}</ToneBadge>
                    ))}
                    {dev.metadata?.os ? (
                      <ToneBadge tone="neutral">{dev.metadata.os}</ToneBadge>
                    ) : null}
                  </div>

                  <div className="rounded-md bg-muted/30 px-2.5 py-1.5 text-xs flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground min-w-0">
                      <FolderOpen aria-hidden="true" className="size-3.5 shrink-0" />
                      <span className="truncate">
                        {sourceFolders.length > 0
                          ? `Carpetas fuente: ${sourceFolders[0]}${sourceFolders.length > 1 ? ` (+${sourceFolders.length - 1})` : ""}`
                          : dev.metadata?.workspaceDir
                            ? `Espacio: ${dev.metadata.workspaceDir}`
                            : "Carpetas fuente: configuradas en el equipo local"}
                      </span>
                    </span>
                    {sourceFolders.length > 1 ? (
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]">
                            Ver todas
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent align="end" className="w-72 p-2.5 text-xs">
                          <p className="font-semibold mb-1.5">Carpetas fuente autorizadas</p>
                          <ul className="flex flex-col gap-1 font-mono text-[11px] text-muted-foreground">
                            {sourceFolders.map((folder) => (
                              <li key={folder} className="truncate">{folder}</li>
                            ))}
                          </ul>
                        </PopoverContent>
                      </Popover>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <CopyableId label="ID dispositivo" value={dev.id} compact />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2.5 text-xs"
                      disabled={revokingId !== null || loading}
                      onClick={() => setDeviceToRevoke(dev)}
                    >
                      <ShieldOff aria-hidden="true" data-icon="inline-start" />
                      {revokingId === dev.id ? "Revocando…" : "Revocar acceso"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Helpful compact hint when missing either worker or extension */}
        {activeDevices.length > 0 && (activeWorkers.length === 0 || activeExtensions.length === 0) ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed bg-secondary/25 px-3 py-2 text-xs text-muted-foreground">
            <span>
              {activeWorkers.length === 0
                ? "Todavía no hay un equipo local (CLI/worker) vinculado para renderizar vídeos."
                : "Todavía no hay ninguna extensión del navegador vinculada para analíticas."}
            </span>
            {activeWorkers.length === 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => {
                  setLinkDialogOpen(true);
                  if (!isMock && !linkTicket) void handleStartLink();
                }}
              >
                Vincular equipo
              </Button>
            ) : null}
          </div>
        ) : null}
      </CardContent>

      {/* Link local worker dialog */}
      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-sans text-base flex items-center gap-2">
              <Terminal aria-hidden="true" className="size-4 text-primary" />
              Vincular equipo local (CLI / worker)
            </DialogTitle>
            <DialogDescription className="text-xs">
              Conecta tu ordenador para sincronizar carpetas fuente y ejecutar renders locales con FFmpeg/NVENC.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            {linkErr ? (
              <Alert variant="destructive" className="py-2">
                <AlertCircle aria-hidden="true" />
                <AlertDescription className="text-xs">{linkErr}</AlertDescription>
              </Alert>
            ) : null}
            {isMock ? (
              <p className="rounded-lg border bg-secondary/40 p-3 text-xs text-muted-foreground">
                En modo demostración no se emiten tokens reales. Al conectar la API real, aquí aparecerá tu código de 8 caracteres y el comando exacto de la CLI.
              </p>
            ) : linkTicket ? (
              <div className="rounded-lg border bg-secondary/40 p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Código de un solo uso</span>
                  <span className="tabular-nums">
                    Caduca a las {new Date(linkTicket.expiresAt).toLocaleTimeString("es")}
                  </span>
                </div>
                <p translate="no" className="font-mono text-2xl font-semibold tracking-[0.22em] text-foreground">
                  {linkTicket.code}
                </p>
                {linkCommand ? (
                  <div className="flex items-center justify-between gap-2 rounded-md border bg-foreground px-3 py-2 text-background">
                    <code translate="no" className="font-mono text-xs overflow-x-auto">
                      {linkCommand}
                    </code>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-7 shrink-0 text-xs"
                      onClick={() => void handleCopyCommand()}
                    >
                      {copied ? <Check aria-hidden="true" data-icon="inline-start" /> : <Copy aria-hidden="true" data-icon="inline-start" />}
                      {copied ? "Copiado" : "Copiar"}
                    </Button>
                  </div>
                ) : null}
                <p className="text-[11px] text-muted-foreground">
                  Después arranca el worker con <code className="font-mono text-foreground">pnpm --filter @mos/cli start worker</code>.
                </p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Genera un código temporal de 8 caracteres para vincular tu terminal.
              </p>
            )}
          </div>
          <DialogFooter className="gap-2">
            {!isMock ? (
              <Button type="button" size="sm" variant="outline" disabled={linking} onClick={() => void handleStartLink()}>
                <RefreshCw aria-hidden="true" data-icon="inline-start" className={linking ? "animate-spin" : undefined} />
                {linking ? "Generando…" : "Nuevo código"}
              </Button>
            ) : null}
            <Button type="button" size="sm" onClick={() => setLinkDialogOpen(false)}>
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Destructive revoke confirmation dialog */}
      <Dialog
        open={Boolean(deviceToRevoke)}
        onOpenChange={(open) => {
          if (!open) setDeviceToRevoke(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-sans text-base">
              {deviceToRevoke && isExtensionDevice(deviceToRevoke)
                ? "¿Desvincular la extensión del navegador?"
                : `¿Revocar acceso de «${deviceToRevoke?.name}»?`}
            </DialogTitle>
            <DialogDescription>
              {deviceToRevoke && isExtensionDevice(deviceToRevoke)
                ? "El token de la extensión dejará de aceptar ingestas de analíticas hasta que vuelvas a emparejarla con un código nuevo."
                : "El token de este equipo dejará de funcionar de inmediato y no podrá sincronizar archivos ni ejecutar renders hasta vincularse de nuevo."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setDeviceToRevoke(null)}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={revokingId !== null}
              onClick={() => void confirmRevoke()}
            >
              <ShieldOff aria-hidden="true" data-icon="inline-start" />
              {deviceToRevoke && isExtensionDevice(deviceToRevoke) ? "Desvincular" : "Confirmar revocación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
