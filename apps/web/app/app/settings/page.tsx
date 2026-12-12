"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Cpu,
  Laptop,
  Monitor,
  Palette,
  Plug,
  Puzzle,
  Save,
  Settings,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import {
  ANALYTICS_EXTENSION_ID,
  ANALYTICS_EXTENSION_NAME,
  SocialLinks,
  type BusinessBundle,
  type ComputeCapabilities,
  type Device,
  type ExtensionStatusResponse,
} from "@mos/schemas";
import { ExtensionSettings } from "@/components/analytics/extension-settings";
import { AccountPanel } from "@/components/settings/account-panel";
import { DevicesPanel, workerOfflineLabel } from "@/components/settings/devices-panel";
import { IntegrationsPanel } from "@/components/settings/integrations-panel";
import { AppearanceSettings } from "@/components/workspace/appearance-settings";
import { useWorkspace } from "@/components/providers/workspace-provider";
import {
  CopyableId,
  EmptyStateCard,
  LoadingSkeleton,
  ToneBadge,
} from "@/components/studio/ui-primitives";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiClientError } from "@/lib/api";
import { queryExtensionStatus, type ExtensionBridgeStatus } from "@/lib/extension-bridge";
import { cn, JOB_TYPE_LABELS, PENDING_FIELD_LABELS } from "@/lib/utils";

const sections = [
  { value: "profile", label: "Negocio", icon: Building2 },
  { value: "brand", label: "Marca", icon: Palette },
  { value: "preferences", label: "Preferencias", icon: SlidersHorizontal },
  { value: "appearance", label: "Apariencia", icon: Monitor },
  { value: "devices", label: "Dispositivos", icon: Laptop },
  { value: "extension", label: "Extensión", icon: Puzzle },
  { value: "repo", label: "Integraciones", icon: Plug },
  { value: "compute", label: "Cómputo", icon: Cpu },
  { value: "account", label: "Cuenta", icon: UserRound },
];
const VALID_SETTINGS_TABS = new Set(sections.map(({ value }) => value));

function isExtensionDevice(device: Device): boolean {
  return device.kind === "extension" || device.name === ANALYTICS_EXTENSION_NAME;
}

function SettingsPageInner() {
  const { activeBusinessId, activeBundle, loading } = useWorkspace();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const initialTab = requestedTab && VALID_SETTINGS_TABS.has(requestedTab) ? requestedTab : "profile";
  if (
    !activeBundle ||
    activeBusinessId !== activeBundle.business.id ||
    activeBusinessId !== activeBundle.brand.businessId
  ) {
    if (activeBusinessId && loading) {
      return (
        <div className="flex flex-col gap-3">
          <p role="status" className="text-xs text-muted-foreground">
            Cargando la configuración…
          </p>
          <LoadingSkeleton rows={3} />
        </div>
      );
    }
    return (
      <EmptyStateCard
        icon={Settings}
        title="Sin negocio seleccionado"
        description="Selecciona un negocio para editar su configuración."
      />
    );
  }
  return <BusinessSettings key={activeBusinessId} initialBundle={activeBundle} requestedTab={initialTab} />;
}

export default function SettingsPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={3} />}>
      <SettingsPageInner />
    </React.Suspense>
  );
}

function ComputeSettings({
  businessId,
  localWorkers,
  onOpenDevices,
}: {
  businessId: string;
  localWorkers: Device[];
  onOpenDevices: () => void;
}) {
  const [capabilities, setCapabilities] = React.useState<ComputeCapabilities>();
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    void api.computeCapabilities?.(businessId)?.then(
      (result) => {
        if (active) setCapabilities(result);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [businessId]);

  const onlineWorker = localWorkers.find((d) => d.workerOnline);
  const localAvailable = Boolean(capabilities?.local.available || onlineWorker);

  return (
    <Card className="py-4 gap-3">
      <CardHeader className="px-4">
        <CardTitle as="h2" className="font-sans text-base font-semibold">
          Destinos de cómputo
        </CardTitle>
        <CardDescription className="text-xs">
          Disponibilidad del equipo local y proveedores remotos de renderizado para este negocio.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 flex flex-col gap-3 text-sm">
        <div className="rounded-lg border border-border bg-secondary/40 p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <p className="text-foreground text-sm">
              <strong>Equipo local</strong> · Predeterminado
            </p>
            {capabilities && !capabilities.local.available && !onlineWorker ? (
              <p className="text-xs text-muted-foreground">
                Equipo sin conexión. Los trabajos esperan en la cola local.
              </p>
            ) : onlineWorker ? (
              <p className="text-xs text-muted-foreground">
                Conectado: {onlineWorker.name}
                {onlineWorker.capabilities?.preferred ? ` · ${onlineWorker.capabilities.preferred}` : ""}
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <ToneBadge tone={localAvailable ? "success" : "neutral"} dot={localAvailable}>
              {localAvailable ? "En línea" : "Sin conexión"}
            </ToneBadge>
            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={onOpenDevices}>
              Ver equipos
            </Button>
          </div>
        </div>

        {failed ? (
          <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs text-destructive">
              No se pudo consultar la disponibilidad de los destinos remotos.
            </AlertDescription>
          </Alert>
        ) : null}

        {!failed && !capabilities ? (
          <p role="status" className="text-xs text-muted-foreground">
            Consultando disponibilidad…
          </p>
        ) : null}

        <ul className="grid gap-3 @2xl:grid-cols-2">
          {(["modal", "colab"] as const).map((target) => {
            const capability = capabilities?.[target];
            const available = capability?.available === true;
            const detail = available
              ? capability.types.map((type) => JOB_TYPE_LABELS[type]).join(", ")
              : capability?.reason ??
                (capability
                  ? "Sin proveedor de cómputo activo para este negocio."
                  : "Disponibilidad sin confirmar.");
            return (
              <li
                key={target}
                className={cn(
                  "rounded-lg border border-border p-3 flex flex-col gap-1",
                  available ? "bg-card text-foreground" : "bg-background/70 text-muted-foreground",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span>
                    <strong className="font-medium text-foreground">
                      {target === "modal" ? "Modal" : "Colab"}
                    </strong>{" "}
                    · {available ? "Disponible" : "Desactivado"}
                  </span>
                  <ToneBadge tone={available ? "success" : "neutral"} dot>
                    {available ? "Activo" : "Inactivo"}
                  </ToneBadge>
                </div>
                <p className="text-xs leading-relaxed">{detail}</p>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function BusinessSettings({
  initialBundle,
  requestedTab,
}: {
  initialBundle: BusinessBundle;
  requestedTab: string;
}) {
  const { refreshAll, isMock, userEmail, userName, userProvider, userCreatedAt, signOut } = useWorkspace();
  const [business, setBusiness] = React.useState(initialBundle.business);
  const [brand, setBrand] = React.useState(initialBundle.brand);
  const preferences = initialBundle.preferences;
  const businessId = business.id;
  const [tab, setTab] = React.useState(requestedTab);
  const [lastRequested, setLastRequested] = React.useState(requestedTab);
  if (requestedTab !== lastRequested) {
    setLastRequested(requestedTab);
    setTab(requestedTab);
  }
  function selectTab(next: string) {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  }

  const [profileConflict, setProfileConflict] = React.useState(false);
  const [brandConflict, setBrandConflict] = React.useState(false);

  // Profile form state
  const [name, setName] = React.useState(business.name);
  const [sector, setSector] = React.useState(business.sector ?? "");
  const [offering, setOffering] = React.useState(business.offering ?? "");
  const [audience, setAudience] = React.useState(business.audience ?? "");
  const [city, setCity] = React.useState(business.location.city ?? "");
  const [address, setAddress] = React.useState(business.location.address ?? "");
  const [hours, setHours] = React.useState(business.contact.hours ?? "");
  const [phone, setPhone] = React.useState(business.contact.phone ?? "");
  const [email, setEmail] = React.useState(business.contact.email ?? "");
  const [website, setWebsite] = React.useState(business.socialLinks?.website ?? business.contact.website ?? "");
  const [igLink, setIgLink] = React.useState(business.socialLinks?.instagram ?? business.contact.social?.instagram ?? "");
  const [ttLink, setTtLink] = React.useState(business.socialLinks?.tiktok ?? business.contact.social?.tiktok ?? "");
  const [ytLink, setYtLink] = React.useState(business.socialLinks?.youtube ?? business.contact.social?.youtube ?? "");
  const [fbLink, setFbLink] = React.useState(business.socialLinks?.facebook ?? business.contact.social?.facebook ?? "");
  const [xLink, setXLink] = React.useState(business.socialLinks?.x ?? business.contact.social?.x ?? "");
  const [liLink, setLiLink] = React.useState(business.socialLinks?.linkedin ?? business.contact.social?.linkedin ?? "");
  const [gbpLink, setGbpLink] = React.useState(business.socialLinks?.googleBusiness ?? "");
  const [uiLang, setUiLang] = React.useState(business.languages.ui);
  const [contentLang, setContentLang] = React.useState(business.languages.content);

  const [savingProfile, setSavingProfile] = React.useState(false);
  const [profileMsg, setProfileMsg] = React.useState<string | null>(null);
  const [profileErr, setProfileErr] = React.useState<string | null>(null);

  // Brand form state
  const [brandTone, setBrandTone] = React.useState(brand.tone ?? "");
  const [savingBrand, setSavingBrand] = React.useState(false);
  const [brandMsg, setBrandMsg] = React.useState<string | null>(null);
  const [brandErr, setBrandErr] = React.useState<string | null>(null);

  // Live connectivity state (shared across header strip, devices, extension, integrations, compute)
  const [devices, setDevices] = React.useState<Device[]>([]);
  const [devicesLoading, setDevicesLoading] = React.useState(false);
  const [devicesErr, setDevicesErr] = React.useState<string | null>(null);
  const [extensionServer, setExtensionServer] = React.useState<ExtensionStatusResponse | null>(null);
  const [extensionBridge, setExtensionBridge] = React.useState<ExtensionBridgeStatus>({
    state: "checking",
    extensionId: ANALYTICS_EXTENSION_ID,
  });

  const [reloading, setReloading] = React.useState(false);

  const fetchConnectivitySnapshot = React.useCallback(async () => {
    const [devResult, extServerResult, extBridgeResult] = await Promise.allSettled([
      api.listDevices?.(businessId),
      api.extensionStatus?.(businessId),
      queryExtensionStatus(),
    ]);
    return { devResult, extServerResult, extBridgeResult };
  }, [businessId]);

  const applyConnectivitySnapshot = React.useCallback(
    ({
      devResult,
      extServerResult,
      extBridgeResult,
    }: Awaited<ReturnType<typeof fetchConnectivitySnapshot>>) => {
      if (devResult.status === "fulfilled" && Array.isArray(devResult.value)) {
        setDevices(devResult.value);
        setDevicesErr(null);
      } else if (devResult.status === "rejected") {
        setDevicesErr(
          devResult.reason instanceof Error
            ? devResult.reason.message
            : "No se pudo cargar la lista de dispositivos.",
        );
      }
      if (extServerResult.status === "fulfilled" && extServerResult.value) {
        setExtensionServer(extServerResult.value);
      }
      if (extBridgeResult.status === "fulfilled") {
        setExtensionBridge(extBridgeResult.value);
      }
    },
    [],
  );

  const refreshConnectivity = React.useCallback(async () => {
    setDevicesLoading(true);
    setDevicesErr(null);
    try {
      applyConnectivitySnapshot(await fetchConnectivitySnapshot());
    } finally {
      setDevicesLoading(false);
    }
  }, [applyConnectivitySnapshot, fetchConnectivitySnapshot]);

  React.useEffect(() => {
    let active = true;
    void fetchConnectivitySnapshot().then((snapshot) => {
      if (active) applyConnectivitySnapshot(snapshot);
    });
    return () => {
      active = false;
    };
  }, [applyConnectivitySnapshot, fetchConnectivitySnapshot]);

  React.useEffect(() => {
    if (tab !== "devices" && tab !== "extension" && tab !== "repo") return;
    let active = true;
    void fetchConnectivitySnapshot().then((snapshot) => {
      if (active) applyConnectivitySnapshot(snapshot);
    });
    return () => {
      active = false;
    };
  }, [tab, applyConnectivitySnapshot, fetchConnectivitySnapshot]);

  const reloadVersion = async (target: "profile" | "brand") => {
    setReloading(true);
    try {
      const current = await api.getBusiness(businessId);
      if (current.business.id !== businessId || current.brand.businessId !== businessId) {
        throw new Error("La API devolvió datos de otro negocio.");
      }
      if (target === "brand") {
        setBrand(current.brand);
        setBrandTone(current.brand.tone ?? "");
        setBrandConflict(false);
        setBrandErr(null);
        return;
      }
      const b = current.business;
      setBusiness(b);
      setName(b.name);
      setSector(b.sector ?? "");
      setOffering(b.offering ?? "");
      setAudience(b.audience ?? "");
      setCity(b.location.city ?? "");
      setAddress(b.location.address ?? "");
      setHours(b.contact.hours ?? "");
      setPhone(b.contact.phone ?? "");
      setEmail(b.contact.email ?? "");
      setWebsite(b.socialLinks?.website ?? b.contact.website ?? "");
      setIgLink(b.socialLinks?.instagram ?? b.contact.social?.instagram ?? "");
      setTtLink(b.socialLinks?.tiktok ?? b.contact.social?.tiktok ?? "");
      setYtLink(b.socialLinks?.youtube ?? b.contact.social?.youtube ?? "");
      setFbLink(b.socialLinks?.facebook ?? b.contact.social?.facebook ?? "");
      setXLink(b.socialLinks?.x ?? b.contact.social?.x ?? "");
      setLiLink(b.socialLinks?.linkedin ?? b.contact.social?.linkedin ?? "");
      setGbpLink(b.socialLinks?.googleBusiness ?? "");
      setUiLang(b.languages.ui);
      setContentLang(b.languages.content);
      setProfileConflict(false);
      setProfileErr(null);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "No se pudo cargar la versión actual.";
      if (target === "brand") setBrandErr(message);
      else setProfileErr(message);
    } finally {
      setReloading(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProfile || profileConflict || reloading) return;
    setProfileMsg(null);
    setProfileErr(null);

    if (name.trim().length < 2) {
      setProfileErr("El nombre del negocio no puede quedar vacío.");
      return;
    }

    const parsedSocial = SocialLinks.safeParse({
      instagram: igLink,
      tiktok: ttLink,
      youtube: ytLink,
      facebook: fbLink,
      x: xLink,
      linkedin: liLink,
      googleBusiness: gbpLink,
      website,
    });
    if (!parsedSocial.success) {
      setProfileErr(
        parsedSocial.error.issues[0]?.message ??
          "Revisa los enlaces de redes sociales (usa una URL https:// o un @usuario).",
      );
      return;
    }

    const nextPending = business.pending.filter((field) => {
      if (field === "sector" && sector.trim()) return false;
      if (field === "offering" && offering.trim()) return false;
      if (field === "audience" && audience.trim()) return false;
      if (field === "location.address" && address.trim()) return false;
      if (field === "contact.hours" && hours.trim()) return false;
      if (field === "contact.phone" && phone.trim()) return false;
      if (field === "contact.email" && email.trim()) return false;
      if (field === "contact.website" && website.trim()) return false;
      return true;
    });

    setSavingProfile(true);
    try {
      const updated = await api.updateBusiness(businessId, {
        name: name.trim(),
        sector: sector.trim(),
        offering: offering.trim(),
        audience: audience.trim(),
        location: {
          ...business.location,
          city: city.trim() || undefined,
          address: address.trim() || undefined,
        },
        languages: {
          ui: uiLang,
          content: contentLang,
        },
        contact: {
          ...business.contact,
          hours: hours.trim() || undefined,
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          website: parsedSocial.data.website ?? (website.trim() || undefined),
          social: {
            ...business.contact.social,
            ...(parsedSocial.data.instagram ? { instagram: parsedSocial.data.instagram } : {}),
            ...(parsedSocial.data.tiktok ? { tiktok: parsedSocial.data.tiktok } : {}),
            ...(parsedSocial.data.youtube ? { youtube: parsedSocial.data.youtube } : {}),
            ...(parsedSocial.data.facebook ? { facebook: parsedSocial.data.facebook } : {}),
            ...(parsedSocial.data.x ? { x: parsedSocial.data.x } : {}),
            ...(parsedSocial.data.linkedin ? { linkedin: parsedSocial.data.linkedin } : {}),
          },
        },
        socialLinks: parsedSocial.data,
        pending: nextPending,
        expectedVersion: business.version,
      });
      if (updated.id !== businessId) {
        throw new Error("La API devolvió datos de otro negocio.");
      }
      setBusiness(updated);
      setWebsite(updated.socialLinks?.website ?? updated.contact.website ?? "");
      setIgLink(updated.socialLinks?.instagram ?? "");
      setTtLink(updated.socialLinks?.tiktok ?? "");
      setYtLink(updated.socialLinks?.youtube ?? "");
      setFbLink(updated.socialLinks?.facebook ?? "");
      setXLink(updated.socialLinks?.x ?? "");
      setLiLink(updated.socialLinks?.linkedin ?? "");
      setGbpLink(updated.socialLinks?.googleBusiness ?? "");
      void refreshAll();
      setProfileMsg("Cambios guardados correctamente.");
      toast.success("Perfil del negocio actualizado");
    } catch (err) {
      if (err instanceof ApiClientError && err.isVersionConflict) {
        setProfileConflict(true);
        setProfileErr(
          "El perfil cambió mientras lo editabas. Puedes copiar tu borrador antes de cargar la versión actual.",
        );
      } else {
        setProfileErr(err instanceof Error ? err.message : "No se pudieron guardar los cambios.");
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveBrand = async () => {
    if (savingBrand || brandConflict || reloading) return;
    setBrandMsg(null);
    setBrandErr(null);
    setSavingBrand(true);
    try {
      const updated = await api.updateBrand(businessId, {
        tone: brandTone.trim(),
        expectedVersion: brand.version,
      });
      if (updated.businessId !== businessId) {
        throw new Error("La API devolvió datos de otro negocio.");
      }
      setBrand(updated);
      void refreshAll();
      setBrandMsg("Identidad de marca actualizada.");
      toast.success("Tono de marca guardado");
    } catch (err) {
      if (err instanceof ApiClientError && err.isVersionConflict) {
        setBrandConflict(true);
        setBrandErr(
          "La marca cambió mientras la editabas. Puedes copiar tu borrador antes de cargar la versión actual.",
        );
      } else {
        setBrandErr(
          err instanceof Error ? err.message : "No se pudo actualizar la identidad de marca.",
        );
      }
    } finally {
      setSavingBrand(false);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    setDevicesErr(null);
    try {
      const updated = await api.revokeDevice(deviceId);
      setDevices((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      await refreshConnectivity();
      toast.success("Acceso del dispositivo revocado");
    } catch (err) {
      setDevicesErr(err instanceof Error ? err.message : "No se pudo revocar el dispositivo.");
    }
  };

  // Derived connectivity indicators for header strip and sidebar dots
  const activeDevices = devices.filter((d) => !d.revokedAt);
  const activeWorkers = activeDevices.filter((d) => !isExtensionDevice(d));
  const activeExtensions = activeDevices.filter((d) => isExtensionDevice(d));
  const onlineWorker = activeWorkers.find((d) => d.workerOnline);
  const extensionConnected = Boolean(
    extensionServer?.connected
    || activeExtensions.some((d) => d.workerOnline)
    || (extensionBridge.state === "installed" && extensionBridge.paired),
  );
  const extensionPaired = Boolean(extensionServer?.paired || activeExtensions.length > 0 || extensionConnected);

  const workerStatusTone: "success" | "warning" | "neutral" = onlineWorker
    ? "success"
    : activeWorkers.length > 0
      ? "warning"
      : "neutral";
  const workerStatusText = onlineWorker
    ? "En línea"
    : activeWorkers[0]
      ? workerOfflineLabel(activeWorkers[0])
      : "Sin vincular";

  const extStatusTone: "success" | "primary" | "neutral" = extensionConnected
    ? "success"
    : extensionPaired
      ? "primary"
      : "neutral";
  const extStatusText = extensionConnected
    ? "Conectada"
    : extensionPaired
      ? "Emparejada"
      : "Sin conectar";

  const activeRules = preferences.rules.filter((r) => r.active);

  return (
    <div className="workspace-view-enter flex flex-col gap-3 min-w-0">
      {/* Compact Header + Live Connection Status Strip */}
      <header className="flex flex-col gap-2 @3xl:flex-row @3xl:items-center @3xl:justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <Settings aria-hidden="true" className="size-4" />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight text-foreground leading-tight">
              Configuración
            </h1>
            <p className="text-xs text-muted-foreground truncate">
              Negocio, equipo local, extensión, integraciones y cuenta.
            </p>
          </div>
        </div>

        <div
          role="region"
          aria-label="Estado de conexiones"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            onClick={() => selectTab("devices")}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs transition-colors hover:bg-accent cursor-pointer"
          >
            <Laptop aria-hidden="true" className="size-3.5 text-muted-foreground" />
            <span className="text-muted-foreground">Equipo local:</span>
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  workerStatusTone === "success"
                    ? "bg-success"
                    : workerStatusTone === "warning"
                      ? "bg-warning"
                      : "bg-muted-foreground/50",
                )}
              />
              {workerStatusText}
            </span>
          </button>

          <button
            type="button"
            onClick={() => selectTab("extension")}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs transition-colors hover:bg-accent cursor-pointer"
          >
            <Puzzle aria-hidden="true" className="size-3.5 text-muted-foreground" />
            <span className="text-muted-foreground">Extensión:</span>
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  extStatusTone === "success"
                    ? "bg-success"
                    : extStatusTone === "primary"
                      ? "bg-primary"
                      : "bg-muted-foreground/50",
                )}
              />
              {extStatusText}
            </span>
          </button>

          <button
            type="button"
            onClick={() => selectTab("devices")}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs transition-colors hover:bg-accent cursor-pointer"
          >
            <span className="text-muted-foreground">Dispositivos:</span>
            <span className="font-medium text-foreground tabular-nums">
              {activeDevices.length} {activeDevices.length === 1 ? "activo" : "activos"}
            </span>
          </button>
        </div>
      </header>

      <Tabs
        orientation="vertical"
        value={tab}
        onValueChange={selectTab}
        className="grid min-w-0 items-start gap-4 @2xl:grid-cols-[11.5rem_minmax(0,1fr)] @5xl:grid-cols-[12.5rem_minmax(0,1fr)]"
      >
        <TabsList
          aria-label="Secciones de configuración"
          className="grid w-full grid-cols-2 gap-1 self-start p-1 sm:grid-cols-3 @2xl:grid-cols-1"
        >
          {sections.map(({ value, label, icon: Icon }) => {
            const dotClass =
              value === "devices"
                ? workerStatusTone === "success"
                  ? "bg-success"
                  : workerStatusTone === "warning"
                    ? "bg-warning"
                    : undefined
                : value === "extension"
                  ? extStatusTone === "success"
                    ? "bg-success"
                    : extStatusTone === "primary"
                      ? "bg-primary"
                      : undefined
                  : undefined;
            return (
              <TabsTrigger
                key={value}
                value={value}
                className="min-h-8.5 justify-start gap-2 px-2.5 py-1.5 text-xs @2xl:text-sm whitespace-nowrap text-left"
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                <span className="truncate flex-1">{label}</span>
                {dotClass ? (
                  <span aria-hidden="true" className={cn("size-1.5 rounded-full shrink-0", dotClass)} />
                ) : null}
              </TabsTrigger>
            );
          })}
        </TabsList>

        <div className="min-w-0">
          {/* TAB 1: PROFILE (compact 2-column desktop layout -> zero scroll at 1440x900) */}
          <TabsContent value="profile" className="workspace-view-enter min-w-0 mt-0">
            <form onSubmit={handleSaveProfile} noValidate className="flex flex-col gap-3">
              {profileErr ? (
                <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2">
                  <AlertCircle aria-hidden="true" />
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
                    <span>{profileErr}</span>
                    {profileConflict ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        disabled={reloading}
                        onClick={() => void reloadVersion("profile")}
                      >
                        Cargar versión actual
                      </Button>
                    ) : null}
                  </AlertDescription>
                </Alert>
              ) : null}

              {profileMsg ? (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft px-3 py-2 text-xs text-foreground"
                >
                  <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0 text-success" />
                  <span>{profileMsg}</span>
                </div>
              ) : null}

              <div className="grid gap-3 @3xl:grid-cols-2 items-stretch">
                {/* Left Card: General & Contact */}
                <Card className="py-3.5 gap-2.5">
                  <CardHeader className="px-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <CardTitle as="h2" className="font-sans text-sm font-semibold">
                          Datos generales y contacto
                        </CardTitle>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          v{business.version}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {business.pending.length > 0 ? (
                          <Popover>
                            <PopoverTrigger asChild>
                              <button type="button" className="cursor-pointer">
                                <ToneBadge tone="warning">
                                  {business.pending.length} pendiente{business.pending.length > 1 ? "s" : ""}
                                </ToneBadge>
                              </button>
                            </PopoverTrigger>
                            <PopoverContent align="end" className="w-72 p-3 text-xs">
                              <p className="font-semibold text-foreground mb-1">Pendientes del onboarding</p>
                              <p className="text-muted-foreground leading-relaxed">
                                {business.pending.map((p) => PENDING_FIELD_LABELS[p] ?? p).join(" · ")}. Completa estos datos para quitarlos de la lista.
                              </p>
                            </PopoverContent>
                          </Popover>
                        ) : null}
                        {business.isExample ? <ToneBadge tone="warning">Ejemplo</ToneBadge> : null}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="px-4 flex flex-col gap-2.5">
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="set-name" className="text-xs">Nombre del negocio</Label>
                        <Input
                          id="set-name"
                          name="name"
                          autoComplete="organization"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="set-sector" className="text-xs">Sector</Label>
                        <Input
                          id="set-sector"
                          name="sector"
                          autoComplete="off"
                          value={sector}
                          onChange={(e) => setSector(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="set-offering" className="text-xs">Qué vendes</Label>
                        <Textarea
                          id="set-offering"
                          name="offering"
                          rows={2}
                          value={offering}
                          onChange={(e) => setOffering(e.target.value)}
                          className="min-h-14 text-xs resize-none"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="set-audience" className="text-xs">Público objetivo</Label>
                        <Textarea
                          id="set-audience"
                          name="audience"
                          rows={2}
                          value={audience}
                          onChange={(e) => setAudience(e.target.value)}
                          className="min-h-14 text-xs resize-none"
                        />
                      </div>
                    </div>

                    <Separator />

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="set-city" className="text-xs">Ciudad</Label>
                        <Input id="set-city" name="city" autoComplete="address-level2" value={city} onChange={(e) => setCity(e.target.value)} className="h-8 text-xs" />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="set-address" className="text-xs">Dirección</Label>
                        <Input id="set-address" name="address" autoComplete="street-address" value={address} onChange={(e) => setAddress(e.target.value)} className="h-8 text-xs" />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="set-hours" className="text-xs">Horarios</Label>
                        <Input id="set-hours" name="hours" autoComplete="off" placeholder="Ej. Mar–Dom 19:00–23:30" value={hours} onChange={(e) => setHours(e.target.value)} className="h-8 text-xs" />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="set-phone" className="text-xs">Teléfono</Label>
                        <Input id="set-phone" name="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="h-8 text-xs" />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="set-email" className="text-xs">Correo de contacto</Label>
                        <Input id="set-email" name="email" type="email" autoComplete="email" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} className="h-8 text-xs" />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="set-web" className="text-xs">Web</Label>
                        <Input id="set-web" name="website" autoComplete="url" spellCheck={false} placeholder="https://tunegocio.com" value={website} onChange={(e) => setWebsite(e.target.value)} className="h-8 text-xs" />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Right Card: Languages, Social Links & Save */}
                <Card className="py-3.5 gap-2.5 flex flex-col justify-between">
                  <CardHeader className="px-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle as="h2" className="font-sans text-sm font-semibold">
                        Idiomas y redes sociales
                      </CardTitle>
                      <CopyableId label="ID negocio" value={business.id} compact />
                    </div>
                  </CardHeader>
                  <CardContent className="px-4 flex flex-1 flex-col justify-between gap-2.5">
                    <div className="flex flex-col gap-2.5">
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="set-ui-lang" className="text-xs">Idioma de la interfaz</Label>
                          <Select value={uiLang} onValueChange={setUiLang}>
                            <SelectTrigger id="set-ui-lang" className="h-8 w-full text-xs">
                              <SelectValue placeholder="Selecciona idioma" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                <SelectItem value="es">Español</SelectItem>
                                <SelectItem value="it">Italiano</SelectItem>
                                <SelectItem value="en">Inglés</SelectItem>
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="set-content-lang" className="text-xs">Idioma de subtítulos y publicaciones</Label>
                          <Select value={contentLang} onValueChange={setContentLang}>
                            <SelectTrigger id="set-content-lang" className="h-8 w-full text-xs">
                              <SelectValue placeholder="Selecciona idioma" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                <SelectItem value="es">Español</SelectItem>
                                <SelectItem value="it">Italiano</SelectItem>
                                <SelectItem value="en">Inglés</SelectItem>
                                <SelectItem value="fr">Francés</SelectItem>
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <Separator />

                      <div className="grid gap-2 sm:grid-cols-2">
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="set-social-ig" className="text-xs">Instagram</Label>
                          <Input id="set-social-ig" name="socialInstagram" autoComplete="off" spellCheck={false} placeholder="@tunegocio" value={igLink} onChange={(e) => setIgLink(e.target.value)} className="h-8 text-xs" />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="set-social-tt" className="text-xs">TikTok</Label>
                          <Input id="set-social-tt" name="socialTiktok" autoComplete="off" spellCheck={false} placeholder="@tunegocio" value={ttLink} onChange={(e) => setTtLink(e.target.value)} className="h-8 text-xs" />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="set-social-yt" className="text-xs">YouTube</Label>
                          <Input id="set-social-yt" name="socialYoutube" autoComplete="off" spellCheck={false} placeholder="@tucanal" value={ytLink} onChange={(e) => setYtLink(e.target.value)} className="h-8 text-xs" />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="set-social-fb" className="text-xs">Facebook</Label>
                          <Input id="set-social-fb" name="socialFacebook" autoComplete="off" spellCheck={false} placeholder="@tupagina" value={fbLink} onChange={(e) => setFbLink(e.target.value)} className="h-8 text-xs" />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="set-social-x" className="text-xs">X (Twitter)</Label>
                          <Input id="set-social-x" name="socialX" autoComplete="off" spellCheck={false} placeholder="@tunegocio" value={xLink} onChange={(e) => setXLink(e.target.value)} className="h-8 text-xs" />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="set-social-li" className="text-xs">LinkedIn</Label>
                          <Input id="set-social-li" name="socialLinkedin" autoComplete="off" spellCheck={false} placeholder="tu-empresa" value={liLink} onChange={(e) => setLiLink(e.target.value)} className="h-8 text-xs" />
                        </div>
                        <div className="flex flex-col gap-1 sm:col-span-2">
                          <Label htmlFor="set-social-gbp" className="text-xs">Perfil de Empresa en Google</Label>
                          <Input id="set-social-gbp" name="socialGoogleBusiness" type="url" autoComplete="url" spellCheck={false} placeholder="https://maps.app.goo.gl/…" value={gbpLink} onChange={(e) => setGbpLink(e.target.value)} className="h-8 text-xs" />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
                      <span className="text-[11px] text-muted-foreground">
                        Aceptan URL completa o <code translate="no" className="font-mono">@usuario</code>.
                      </span>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={savingProfile || profileConflict || reloading}
                      >
                        <Save aria-hidden="true" data-icon="inline-start" />
                        {savingProfile ? "Guardando…" : "Guardar cambios"}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </form>
          </TabsContent>

          {/* TAB 2: BRAND */}
          <TabsContent value="brand" className="workspace-view-enter min-w-0 mt-0">
            <div className="grid gap-3 @2xl:grid-cols-2 items-start">
              <Card className="py-4 gap-3">
                <CardHeader className="px-4">
                  <CardTitle as="h2" className="font-sans text-base font-semibold">
                    Tono de voz
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Definido en el onboarding o en{" "}
                    <code translate="no" className="font-mono text-foreground">brand.json</code>.
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-4 flex flex-col gap-3 text-sm">
                  {brandErr ? (
                    <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2">
                      <AlertCircle aria-hidden="true" />
                      <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
                        <span>{brandErr}</span>
                        {brandConflict ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={reloading}
                            onClick={() => void reloadVersion("brand")}
                          >
                            Cargar versión actual
                          </Button>
                        ) : null}
                      </AlertDescription>
                    </Alert>
                  ) : null}

                  {brandMsg ? (
                    <div
                      role="status"
                      className="flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft px-3 py-2 text-xs text-foreground"
                    >
                      <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0 text-success" />
                      <span>{brandMsg}</span>
                    </div>
                  ) : null}

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="set-brand-tone">Tono de voz</Label>
                    <Textarea
                      id="set-brand-tone"
                      name="brandTone"
                      rows={4}
                      placeholder="Ej. Cercano, orgulloso del oficio y sin frases vacías de marketing…"
                      value={brandTone}
                      onChange={(e) => setBrandTone(e.target.value)}
                    />
                  </div>
                  <div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={savingBrand || brandConflict || reloading}
                      onClick={() => void handleSaveBrand()}
                    >
                      <Save aria-hidden="true" data-icon="inline-start" />
                      {savingBrand ? "Guardando tono…" : "Guardar tono de marca"}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card className="py-4 gap-3">
                <CardHeader className="px-4">
                  <CardTitle as="h2" className="font-sans text-base font-semibold">
                    Identidad visual y protagonistas
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Paleta, tipografías y personas clave del negocio.
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-4 flex flex-col gap-3 text-sm">
                  {brand.colors.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <p className="text-xs font-medium text-muted-foreground">Colores</p>
                      <div className="flex flex-wrap gap-2">
                        {brand.colors.map((hex) => (
                          <span
                            key={hex}
                            translate="no"
                            className="inline-flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-mono"
                          >
                            <span
                              aria-hidden="true"
                              className="size-3.5 rounded-sm border border-border"
                              style={{ backgroundColor: hex }}
                            />
                            {hex}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {brand.fonts ? (
                    <div className="flex flex-col gap-1.5">
                      <p className="text-xs font-medium text-muted-foreground">Tipografías</p>
                      <dl className="grid grid-cols-3 gap-2 rounded-md bg-muted/30 p-2.5 text-xs">
                        <div>
                          <dt className="text-[11px] text-muted-foreground">Títulos</dt>
                          <dd className="font-medium truncate">{brand.fonts.heading ?? "—"}</dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-muted-foreground">Cuerpo</dt>
                          <dd className="font-medium truncate">{brand.fonts.body ?? "—"}</dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-muted-foreground">Subtítulos</dt>
                          <dd className="font-medium truncate">{brand.fonts.subtitles ?? "—"}</dd>
                        </div>
                      </dl>
                    </div>
                  ) : null}

                  {brand.protagonists.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <p className="text-xs font-medium text-muted-foreground">Protagonistas</p>
                      <div className="flex flex-wrap gap-2">
                        {brand.protagonists.map((p) => (
                          <div
                            key={p.name}
                            className="rounded-md border border-border bg-background px-3 py-1.5 text-xs flex flex-wrap items-center gap-1.5"
                          >
                            <span className="font-medium text-foreground">{p.name}</span>
                            {p.role ? <span className="text-muted-foreground">· {p.role}</span> : null}
                            {p.mustAppear ? (
                              <ToneBadge tone="primary" className="text-[11px]">
                                Siempre en cámara
                              </ToneBadge>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* TAB 3: PREFERENCES */}
          <TabsContent value="preferences" className="workspace-view-enter min-w-0 mt-0">
            <div className="grid gap-3 @2xl:grid-cols-2 items-start">
              <Card className="py-4 gap-3">
                <CardHeader className="px-4">
                  <CardTitle as="h2" className="text-base font-semibold">Idiomas y edición</CardTitle>
                  <CardDescription className="text-xs">Idiomas y perfil de render configurado para este negocio.</CardDescription>
                </CardHeader>
                <CardContent className="px-4 flex flex-col gap-3 text-sm">
                  <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/20 p-3 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Interfaz</dt>
                      <dd className="font-medium pt-0.5">
                        {new Intl.DisplayNames(["es"], { type: "language" }).of(business.languages.ui)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Contenido</dt>
                      <dd className="font-medium pt-0.5">
                        {new Intl.DisplayNames(["es"], { type: "language" }).of(business.languages.content)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Formato vídeo</dt>
                      <dd className="font-medium pt-0.5">
                        {preferences.editing.defaultFormat} · {preferences.editing.fps} fps
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Resoluciones</dt>
                      <dd className="font-medium pt-0.5">
                        Preview {preferences.editing.previewResolution} · Final {preferences.editing.finalResolution}
                      </dd>
                    </div>
                  </dl>
                  <Button variant="outline" size="sm" className="self-start" onClick={() => selectTab("profile")}>
                    Editar en Negocio
                  </Button>
                </CardContent>
              </Card>

              <Card className="py-4 gap-3">
                <CardHeader className="px-4">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle as="h2" className="text-base font-semibold">Reglas editoriales</CardTitle>
                    <ToneBadge tone="primary">{activeRules.length} activas</ToneBadge>
                  </div>
                  <CardDescription className="text-xs">
                    Indicaciones que se aplican al planificar y revisar contenido.
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-4 flex flex-col gap-3">
                  {activeRules.length > 0 ? (
                    <ul className="flex flex-col gap-1.5 text-xs text-muted-foreground">
                      {activeRules.slice(0, 3).map((rule) => (
                        <li key={rule.id} className="rounded-md border bg-muted/20 px-2.5 py-1.5 line-clamp-2 text-foreground">
                          {rule.text}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground">Sin reglas activas todavía.</p>
                  )}
                  <Button variant="outline" size="sm" className="self-start" asChild>
                    <Link href="/app/rules">Abrir reglas del negocio</Link>
                  </Button>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* TAB 4: APPEARANCE */}
          <TabsContent value="appearance" className="workspace-view-enter min-w-0 mt-0">
            <AppearanceSettings />
          </TabsContent>

          {/* TAB 5: DEVICES */}
          <TabsContent value="devices" className="workspace-view-enter min-w-0 mt-0">
            <DevicesPanel
              businessId={businessId}
              businessName={business.name}
              isMock={isMock}
              devices={devices}
              loading={devicesLoading}
              error={devicesErr}
              extensionBridge={extensionBridge}
              extensionServer={extensionServer}
              onRefresh={refreshConnectivity}
              onRevoke={handleRevokeDevice}
            />
          </TabsContent>

          {/* TAB 6: EXTENSION */}
          <TabsContent value="extension" className="workspace-view-enter min-w-0 mt-0">
            <ExtensionSettings
              businessId={businessId}
              isMock={isMock}
              settings
              onStatusChange={() => void refreshConnectivity()}
            />
          </TabsContent>

          {/* TAB 7: INTEGRATIONS */}
          <TabsContent value="repo" className="workspace-view-enter min-w-0 mt-0">
            <IntegrationsPanel
              businessId={businessId}
              businessWebsite={business.socialLinks?.website ?? business.contact.website}
              isMock={isMock}
              devices={devices}
              extensionBridge={extensionBridge}
              extensionServer={extensionServer}
              onRefreshAllStatus={refreshConnectivity}
              onOpenTab={selectTab}
            />
          </TabsContent>

          {/* TAB 8: COMPUTE */}
          <TabsContent value="compute" className="workspace-view-enter min-w-0 mt-0">
            <ComputeSettings
              businessId={businessId}
              localWorkers={activeWorkers}
              onOpenDevices={() => selectTab("devices")}
            />
          </TabsContent>

          {/* TAB 9: ACCOUNT */}
          <TabsContent value="account" className="workspace-view-enter min-w-0 mt-0">
            <AccountPanel
              isMock={isMock}
              userEmail={userEmail}
              userName={userName}
              userProvider={userProvider}
              userCreatedAt={userCreatedAt}
              businessName={business.name}
              onSignOut={signOut}
            />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
