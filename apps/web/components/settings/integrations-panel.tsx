"use client";

import * as React from "react";
import {
  AlertCircle,
  BarChart3,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Link2,
  Puzzle,
  RefreshCw,
  Settings2,
  Terminal,
} from "lucide-react";
import { toast } from "sonner";
import type {
  Device,
  ExtensionStatusResponse,
  IntegrationSummary,
  SystemStatusResponse,
  WebAnalyticsResponse,
} from "@mos/schemas";
import { api, type LinkStartResult } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/env";
import type { ExtensionBridgeStatus } from "@/lib/extension-bridge";
import { isExpired } from "@/lib/signed-media";
import { relativeMinutesLabel, workerOfflineLabel } from "./devices-panel";
import { ToneBadge } from "@/components/studio/ui-primitives";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

interface ChatStatus {
  available: boolean;
  label: string;
  maxInputChars: number;
}

export function IntegrationsPanel({
  businessId,
  businessWebsite,
  isMock,
  devices,
  extensionBridge,
  extensionServer,
  onRefreshAllStatus,
  onOpenTab,
}: {
  businessId: string;
  businessWebsite?: string;
  isMock: boolean;
  devices: Device[];
  extensionBridge: ExtensionBridgeStatus;
  extensionServer: ExtensionStatusResponse | null;
  onRefreshAllStatus: () => Promise<void>;
  onOpenTab: (tab: "devices" | "extension") => void;
}) {
  // Repo / CLI link state
  const [linkTicket, setLinkTicket] = React.useState<LinkStartResult | null>(null);
  const [linking, setLinking] = React.useState(false);
  const [linkErr, setLinkErr] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [linkDialogOpen, setLinkDialogOpen] = React.useState(false);

  // System / Supabase state
  const [systemStatus, setSystemStatus] = React.useState<SystemStatusResponse | null>(null);
  const [systemLatencyMs, setSystemLatencyMs] = React.useState<number | null>(null);
  const [testingSupabase, setTestingSupabase] = React.useState(false);
  const [supabaseErr, setSupabaseErr] = React.useState<string | null>(null);

  // MiniMax state
  const [chatStatus, setChatStatus] = React.useState<ChatStatus | null>(null);
  const [testingMinimax, setTestingMinimax] = React.useState(false);
  const [minimaxErr, setMinimaxErr] = React.useState<string | null>(null);

  // Umami state
  const [umamiSummary, setUmamiSummary] = React.useState<IntegrationSummary | null>(null);
  const [umamiCheck, setUmamiCheck] = React.useState<WebAnalyticsResponse | null>(null);
  const [testingUmami, setTestingUmami] = React.useState(false);
  const [umamiErr, setUmamiErr] = React.useState<string | null>(null);
  const [umamiDialogOpen, setUmamiDialogOpen] = React.useState(false);
  const [umamiMode, setUmamiMode] = React.useState<"cloud" | "self_hosted">("cloud");
  const [umamiEnabled, setUmamiEnabled] = React.useState(true);
  const [umamiWebsiteId, setUmamiWebsiteId] = React.useState("");
  const [umamiApiBase, setUmamiApiBase] = React.useState("");
  const [umamiApiKey, setUmamiApiKey] = React.useState("");
  const [umamiDomain, setUmamiDomain] = React.useState(businessWebsite ?? "");
  const [savingUmami, setSavingUmami] = React.useState(false);

  // Extension test state
  const [testingExtension, setTestingExtension] = React.useState(false);
  const [extensionTestNote, setExtensionTestNote] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    const start = performance.now();
    void Promise.allSettled([
      api.systemStatus?.(),
      api.chatStatus?.(),
      api.listIntegrations?.(businessId),
    ]).then(([sysRes, chatRes, intsRes]) => {
      if (!active) return;
      if (sysRes.status === "fulfilled" && sysRes.value) {
        setSystemStatus(sysRes.value);
        setSystemLatencyMs(Math.max(1, Math.round(performance.now() - start)));
        setSupabaseErr(null);
      }
      if (chatRes.status === "fulfilled" && chatRes.value) {
        setChatStatus(chatRes.value);
        setMinimaxErr(null);
      }
      if (intsRes.status === "fulfilled" && intsRes.value) {
        const umami = intsRes.value.find((item) => item.provider === "umami") ?? null;
        setUmamiSummary(umami);
        if (umami) {
          setUmamiMode(umami.mode === "umami_self_hosted" ? "self_hosted" : "cloud");
          setUmamiEnabled(umami.status === "connected");
          setUmamiWebsiteId(umami.websiteId ?? "");
          setUmamiApiBase(umami.apiBaseUrl ?? "");
          setUmamiDomain(umami.domain ?? businessWebsite ?? "");
        }
      }
    });
    return () => {
      active = false;
    };
  }, [businessId, businessWebsite]);

  React.useEffect(() => {
    if (!linkTicket) return;
    const timer = setTimeout(() => {
      setLinkTicket(null);
      setLinkErr("El código ha caducado. Genera uno nuevo para vincular el equipo.");
    }, Math.max(0, Date.parse(linkTicket.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [linkTicket]);

  const handleTestSupabase = async () => {
    setTestingSupabase(true);
    setSupabaseErr(null);
    const t0 = performance.now();
    try {
      const res = await api.systemStatus();
      setSystemStatus(res);
      setSystemLatencyMs(Math.max(1, Math.round(performance.now() - t0)));
      toast.success(res.supabaseConnected ? "Supabase responde correctamente" : "API operativa");
    } catch (err) {
      setSupabaseErr(err instanceof Error ? err.message : "No se pudo comprobar Supabase.");
    } finally {
      setTestingSupabase(false);
    }
  };

  const handleTestMinimax = async () => {
    setTestingMinimax(true);
    setMinimaxErr(null);
    try {
      const res = await api.chatStatus();
      setChatStatus(res);
      toast.success(res.available ? `${res.label} disponible` : "MiniMax sin configurar en el servidor");
    } catch (err) {
      setMinimaxErr(err instanceof Error ? err.message : "No se pudo consultar MiniMax.");
    } finally {
      setTestingMinimax(false);
    }
  };

  const handleTestUmami = async () => {
    setTestingUmami(true);
    setUmamiErr(null);
    try {
      const [web, ints] = await Promise.all([
        api.webAnalytics(businessId, "7"),
        api.listIntegrations(businessId),
      ]);
      setUmamiCheck(web);
      setUmamiSummary(ints.find((item) => item.provider === "umami") ?? null);
      if (web.status === "ready" || web.status === "empty") {
        toast.success("Umami responde correctamente");
      } else if (web.status === "disconnected") {
        toast.message("Umami todavía no está configurado");
      } else {
        const reasonLabels: Record<string, string> = {
          configuration: "Revisa el Website ID o la URL de Umami.",
          access: "Credenciales de Umami rechazadas (API Key o token).",
          unavailable: "No se pudo conectar con el servidor de Umami.",
          invalid_response: "Umami devolvió una respuesta inesperada.",
        };
        setUmamiErr((web.reason && reasonLabels[web.reason]) || "Umami devolvió un error de conexión.");
      }
    } catch (err) {
      setUmamiErr(err instanceof Error ? err.message : "No se pudo probar Umami.");
    } finally {
      setTestingUmami(false);
    }
  };

  const handleSaveUmami = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUmami(true);
    setUmamiErr(null);
    try {
      const res = await api.saveUmamiConfig(businessId, {
        enabled: umamiEnabled,
        mode: umamiMode,
        websiteId: umamiWebsiteId.trim() || undefined,
        apiBaseUrl: umamiMode === "self_hosted" ? umamiApiBase.trim() || undefined : undefined,
        apiKey: umamiMode === "cloud" ? umamiApiKey.trim() || undefined : undefined,
        token: umamiMode === "self_hosted" ? umamiApiKey.trim() || undefined : undefined,
        domain: umamiDomain.trim() || undefined,
        createWebsite: false,
        rebuild: false,
      });
      setUmamiSummary(res.integration);
      setUmamiApiKey("");
      setUmamiDialogOpen(false);
      toast.success(res.message);
    } catch (err) {
      setUmamiErr(err instanceof Error ? err.message : "No se pudo guardar la configuración de Umami.");
    } finally {
      setSavingUmami(false);
    }
  };

  const handleTestExtension = async () => {
    setTestingExtension(true);
    setExtensionTestNote(null);
    try {
      await onRefreshAllStatus();
      setExtensionTestNote("Comprobación completada.");
      toast.success("Estado de la extensión actualizado");
    } finally {
      setTestingExtension(false);
    }
  };

  const handleStartLink = async () => {
    if (isMock || linking) return;
    setLinkTicket(null);
    setLinking(true);
    setLinkErr(null);
    setCopied(false);
    try {
      const res = await api.linkStart(businessId);
      setLinkTicket(res);
      setLinkDialogOpen(true);
      toast.success("Código temporal de vinculación generado");
    } catch (err) {
      setLinkErr(err instanceof Error ? err.message : "No se pudo generar el código de vinculación.");
    } finally {
      setLinking(false);
    }
  };

  const cliApiUrl = getApiBaseUrl();
  const linkCommand =
    linkTicket &&
    /^[A-Z0-9]{8}$/i.test(linkTicket.code) &&
    /^https?:\/\/[\w.:[\]-]+(?:\/[\w./-]*)?$/.test(cliApiUrl)
      ? `pnpm --filter @mos/cli start --api-url "${cliApiUrl}" link --code ${linkTicket.code}`
      : null;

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

  const activeWorkers = devices.filter((d) => !d.revokedAt && d.kind !== "extension");
  const onlineWorker = activeWorkers.find((d) => d.workerOnline);
  const latestWorker = onlineWorker ?? activeWorkers[0];

  const extConnected = Boolean(
    extensionServer?.connected || (extensionBridge.state === "installed" && extensionBridge.paired),
  );
  const extPaired = Boolean(extensionServer?.paired || extConnected);

  const umamiConnected = umamiSummary?.status === "connected" || umamiCheck?.status === "ready" || umamiCheck?.status === "empty";

  return (
    <div className="flex flex-col gap-3 min-w-0">
      {/* Compact Local Repository / CLI bar */}
      <Card className="py-3 gap-0">
        <CardContent className="px-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
              <Link2 aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">Repositorio local y CLI</h2>
                <ToneBadge
                  tone={onlineWorker ? "success" : latestWorker ? "warning" : "neutral"}
                  dot={Boolean(latestWorker)}
                >
                  {onlineWorker
                    ? `En línea · ${onlineWorker.name}`
                    : latestWorker
                      ? workerOfflineLabel(latestWorker)
                      : "Sin equipo vinculado"}
                </ToneBadge>
              </div>
              <p className="text-xs text-muted-foreground truncate">
                {latestWorker?.lastSeenAt
                  ? `Último heartbeat ${relativeMinutesLabel(latestWorker.lastSeenAt)} · Sincronización y render local sin subir originales.`
                  : "Vincula tu equipo para sincronizar proxies, carpetas fuente y renderizar finales."}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              className="h-8 text-xs"
              disabled={linking || isMock}
              onClick={() => void handleStartLink()}
            >
              <Terminal aria-hidden="true" data-icon="inline-start" />
              {linking ? "Generando…" : "Generar código de vinculación"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => onOpenTab("devices")}
            >
              Ver dispositivos
            </Button>
          </div>
        </CardContent>
        {linkErr ? (
          <div className="px-4 pt-2">
            <Alert variant="destructive" className="py-1.5">
              <AlertCircle aria-hidden="true" />
              <AlertDescription className="text-xs">{linkErr}</AlertDescription>
            </Alert>
          </div>
        ) : null}
      </Card>

      {/* 2x2 Integrations grid: Supabase, MiniMax, Umami, Extension */}
      <div className="grid gap-3 @2xl:grid-cols-2">
        {/* 1. Supabase */}
        <Card className="py-3.5 gap-2.5">
          <CardHeader className="px-4 flex flex-row items-start justify-between gap-2 space-y-0">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
                <Database aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0">
                <CardTitle as="h3" className="text-sm font-semibold">Supabase</CardTitle>
                <CardDescription className="text-xs">Base de datos, autenticación y almacenamiento.</CardDescription>
              </div>
            </div>
            <ToneBadge
              tone={supabaseErr ? "destructive" : systemStatus?.supabaseConnected ? "success" : systemStatus?.apiOk ? "primary" : "neutral"}
              dot={!supabaseErr && Boolean(systemStatus?.apiOk)}
            >
              {supabaseErr
                ? "Error"
                : isMock
                  ? "Demostración"
                  : systemStatus?.supabaseConnected
                    ? "Conectado"
                    : systemStatus?.apiOk
                      ? `API (${systemStatus.database})`
                      : "Comprobando"}
            </ToneBadge>
          </CardHeader>
          <CardContent className="px-4 flex flex-col gap-2.5 text-xs">
            <dl className="grid grid-cols-2 gap-2 rounded-md bg-muted/30 px-2.5 py-2">
              <div>
                <dt className="text-[11px] text-muted-foreground">Motor</dt>
                <dd className="font-medium text-foreground">
                  {isMock
                    ? "Almacenamiento demo"
                    : systemStatus?.database === "supabase"
                      ? "Supabase Cloud"
                      : systemStatus?.database === "postgres"
                        ? "PostgreSQL"
                        : "Memoria local"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">Storage</dt>
                <dd className="font-medium text-foreground">
                  {systemStatus?.storageConfigured ? "Configurado" : isMock ? "Local demo" : "Sin configurar"}
                </dd>
              </div>
            </dl>
            {supabaseErr ? (
              <p role="alert" className="text-destructive">{supabaseErr}</p>
            ) : systemLatencyMs !== null ? (
              <p className="text-muted-foreground flex items-center gap-1">
                <CheckCircle2 aria-hidden="true" className="size-3.5 text-success shrink-0" />
                Última prueba correcta · {systemLatencyMs} ms
              </p>
            ) : null}
            <div className="flex items-center gap-2 pt-0.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={testingSupabase}
                onClick={() => void handleTestSupabase()}
              >
                <RefreshCw aria-hidden="true" data-icon="inline-start" className={testingSupabase ? "animate-spin" : undefined} />
                Probar Supabase
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* 2. MiniMax */}
        <Card className="py-3.5 gap-2.5">
          <CardHeader className="px-4 flex flex-row items-start justify-between gap-2 space-y-0">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
                <Bot aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0">
                <CardTitle as="h3" className="text-sm font-semibold">MiniMax</CardTitle>
                <CardDescription className="text-xs">Asistente lateral y planificación de revisiones.</CardDescription>
              </div>
            </div>
            <ToneBadge
              tone={minimaxErr ? "destructive" : chatStatus?.available ? "success" : "neutral"}
              dot={Boolean(chatStatus?.available)}
            >
              {minimaxErr ? "Error" : chatStatus?.available ? "Disponible" : chatStatus ? "Sin configurar" : "Comprobando"}
            </ToneBadge>
          </CardHeader>
          <CardContent className="px-4 flex flex-col gap-2.5 text-xs">
            <dl className="grid grid-cols-2 gap-2 rounded-md bg-muted/30 px-2.5 py-2">
              <div>
                <dt className="text-[11px] text-muted-foreground">Modelo</dt>
                <dd className="font-medium text-foreground">{chatStatus?.label ?? "MiniMax M4"}</dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">Clave en servidor</dt>
                <dd className="font-medium text-foreground">
                  {chatStatus?.available ? "Activa (solo servidor)" : "No configurada"}
                </dd>
              </div>
            </dl>
            {minimaxErr ? (
              <p role="alert" className="text-destructive">{minimaxErr}</p>
            ) : chatStatus ? (
              <p className="text-muted-foreground">
                Límite por mensaje: {chatStatus.maxInputChars.toLocaleString("es")} caracteres.
              </p>
            ) : null}
            <div className="flex items-center gap-2 pt-0.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={testingMinimax}
                onClick={() => void handleTestMinimax()}
              >
                <RefreshCw aria-hidden="true" data-icon="inline-start" className={testingMinimax ? "animate-spin" : undefined} />
                Probar MiniMax
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* 3. Umami */}
        <Card className="py-3.5 gap-2.5">
          <CardHeader className="px-4 flex flex-row items-start justify-between gap-2 space-y-0">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
                <BarChart3 aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0">
                <CardTitle as="h3" className="text-sm font-semibold">Umami</CardTitle>
                <CardDescription className="text-xs">Analítica web sin cookies para el sitio del negocio.</CardDescription>
              </div>
            </div>
            <ToneBadge
              tone={umamiErr || umamiCheck?.status === "error" ? "destructive" : umamiConnected ? "success" : "neutral"}
              dot={umamiConnected}
            >
              {umamiErr || umamiCheck?.status === "error"
                ? "Error"
                : umamiConnected
                  ? "Conectado"
                  : "Sin conectar"}
            </ToneBadge>
          </CardHeader>
          <CardContent className="px-4 flex flex-col gap-2.5 text-xs">
            <dl className="grid grid-cols-2 gap-2 rounded-md bg-muted/30 px-2.5 py-2">
              <div>
                <dt className="text-[11px] text-muted-foreground">Modo</dt>
                <dd className="font-medium text-foreground">
                  {umamiSummary?.mode === "umami_self_hosted" ? "Autoalojado" : "Umami Cloud"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">Sitio / ID</dt>
                <dd className="font-mono text-foreground truncate">
                  {umamiSummary?.websiteId ? umamiSummary.websiteId.slice(0, 13) + "…" : umamiSummary?.domain ?? "Sin asignar"}
                </dd>
              </div>
            </dl>
            {umamiErr ? (
              <p role="alert" className="text-destructive">{umamiErr}</p>
            ) : umamiCheck ? (
              <p className="text-muted-foreground">
                {umamiCheck.status === "ready" && umamiCheck.metrics
                  ? `7 días: ${umamiCheck.metrics.visitors} visitantes · ${umamiCheck.metrics.pageviews} vistas`
                  : umamiCheck.status === "empty"
                    ? "Conectado · Todavía sin visitas registradas en los últimos 7 días."
                    : umamiCheck.status === "disconnected"
                      ? "Configura tu Website ID y clave API de Umami para ver métricas."
                      : "Error al consultar Umami."}
              </p>
            ) : (
              <p className="text-muted-foreground truncate">
                {umamiConnected ? "Seguimiento activo. Pulsa Probar Umami para comprobar lecturas." : "Sin Website ID activo todavía."}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={testingUmami}
                onClick={() => void handleTestUmami()}
              >
                <RefreshCw aria-hidden="true" data-icon="inline-start" className={testingUmami ? "animate-spin" : undefined} />
                Probar Umami
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => setUmamiDialogOpen(true)}
              >
                <Settings2 aria-hidden="true" data-icon="inline-start" />
                Configurar
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* 4. Extension */}
        <Card className="py-3.5 gap-2.5">
          <CardHeader className="px-4 flex flex-row items-start justify-between gap-2 space-y-0">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
                <Puzzle aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0">
                <CardTitle as="h3" className="text-sm font-semibold">Extensión del navegador</CardTitle>
                <CardDescription className="text-xs">Lectura de estadísticas sociales desde Chrome / Edge.</CardDescription>
              </div>
            </div>
            <ToneBadge
              tone={extConnected ? "success" : extPaired ? "primary" : "neutral"}
              dot={extPaired}
            >
              {extConnected ? "Conectada" : extPaired ? "Emparejada" : "Sin conectar"}
            </ToneBadge>
          </CardHeader>
          <CardContent className="px-4 flex flex-col gap-2.5 text-xs">
            <dl className="grid grid-cols-2 gap-2 rounded-md bg-muted/30 px-2.5 py-2">
              <div>
                <dt className="text-[11px] text-muted-foreground">Servidor</dt>
                <dd className="font-medium text-foreground truncate">
                  {extensionServer?.connected
                    ? `Activa (${extensionServer.browser ?? "Extensión"})`
                    : extensionServer?.paired
                      ? "Emparejada"
                      : "Sin emparejar"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">Puente local</dt>
                <dd className="font-medium text-foreground truncate">
                  {extensionBridge.state === "installed"
                    ? extensionBridge.paired ? "Detectada y emparejada" : "Instalada"
                    : "No detectado aquí"}
                </dd>
              </div>
            </dl>
            <p className="text-muted-foreground truncate">
              {extensionTestNote ?? (extensionServer?.lastIngestAt
                ? `Última ingesta ${relativeMinutesLabel(extensionServer.lastIngestAt)} · v${extensionServer.extensionVersion ?? "1.0.0"}`
                : "Empareja la extensión para recoger métricas automáticamente.")}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={testingExtension}
                onClick={() => void handleTestExtension()}
              >
                <RefreshCw aria-hidden="true" data-icon="inline-start" className={testingExtension ? "animate-spin" : undefined} />
                Probar extensión
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => onOpenTab("extension")}
              >
                Abrir sección
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* CLI link code dialog */}
      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-sans text-base">Código de vinculación local</DialogTitle>
            <DialogDescription className="text-xs">
              Ejecuta este comando en la raíz de tu repositorio local para emitir un token de dispositivo revocable.
            </DialogDescription>
          </DialogHeader>
          {linkTicket ? (
            <div className="rounded-lg border bg-secondary/40 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Código de un solo uso (8 caracteres)</span>
                <span className="tabular-nums">
                  Caduca a las {new Date(linkTicket.expiresAt).toLocaleTimeString("es")}
                </span>
              </div>
              <p translate="no" aria-label="Código de vinculación" className="font-mono text-2xl font-semibold tracking-[0.22em] text-foreground">
                {linkTicket.code}
              </p>
              {linkCommand ? (
                <div className="flex items-center justify-between gap-2 rounded-md border bg-foreground px-3 py-2 text-background">
                  <code translate="no" className="font-mono text-xs overflow-x-auto">{linkCommand}</code>
                  <Button type="button" variant="secondary" size="sm" className="h-7 shrink-0 text-xs" onClick={() => void handleCopyCommand()}>
                    {copied ? <Check aria-hidden="true" data-icon="inline-start" /> : <Copy aria-hidden="true" data-icon="inline-start" />}
                    {copied ? "Copiado" : "Copiar"}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" size="sm" onClick={() => setLinkDialogOpen(false)}>Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Umami configuration dialog */}
      <Dialog open={umamiDialogOpen} onOpenChange={setUmamiDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-sans text-base">Configurar Umami</DialogTitle>
            <DialogDescription className="text-xs">
              Guarda tu Website ID y credenciales de lectura (se almacenan solo en servidor).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleSaveUmami(e)} className="flex flex-col gap-3">
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <Label htmlFor="int-umami-enabled" className="text-xs font-medium">Activar seguimiento Umami</Label>
              <Switch id="int-umami-enabled" checked={umamiEnabled} onCheckedChange={setUmamiEnabled} />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <Label htmlFor="int-umami-mode" className="text-xs">Modo</Label>
                <Select value={umamiMode} onValueChange={(v) => setUmamiMode(v as "cloud" | "self_hosted")}>
                  <SelectTrigger id="int-umami-mode" className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cloud">Umami Cloud</SelectItem>
                    <SelectItem value="self_hosted">Autoalojado</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="int-umami-domain" className="text-xs">Dominio</Label>
                <Input id="int-umami-domain" value={umamiDomain} onChange={(e) => setUmamiDomain(e.target.value)} placeholder="tunegocio.com" className="h-8 text-xs" />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="int-umami-id" className="text-xs">Website ID (UUID)</Label>
              <Input id="int-umami-id" value={umamiWebsiteId} onChange={(e) => setUmamiWebsiteId(e.target.value)} placeholder="00000000-0000-4000-8000-000000000000" className="h-8 text-xs font-mono" />
            </div>
            {umamiMode === "self_hosted" ? (
              <div className="flex flex-col gap-1">
                <Label htmlFor="int-umami-url" className="text-xs">URL de tu instancia Umami</Label>
                <Input id="int-umami-url" value={umamiApiBase} onChange={(e) => setUmamiApiBase(e.target.value)} placeholder="https://umami.tunegocio.com" className="h-8 text-xs" />
              </div>
            ) : null}
            <div className="flex flex-col gap-1">
              <Label htmlFor="int-umami-key" className="text-xs">
                {umamiMode === "cloud" ? "API Key de Umami Cloud (opcional)" : "Token Bearer (opcional)"}
              </Label>
              <Input id="int-umami-key" type="password" value={umamiApiKey} onChange={(e) => setUmamiApiKey(e.target.value)} placeholder="Dejar vacío para mantener la guardada" className="h-8 text-xs" />
            </div>
            <DialogFooter className="gap-2 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={() => setUmamiDialogOpen(false)}>Cancelar</Button>
              <Button type="submit" size="sm" disabled={savingUmami}>
                {savingUmami ? "Guardando…" : "Guardar Umami"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
