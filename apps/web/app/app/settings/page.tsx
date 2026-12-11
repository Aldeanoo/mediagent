"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Building2,
  Clock3,
  Cpu,
  Monitor,
  Palette,
  Plug,
  Puzzle,
  Server,
  SlidersHorizontal,
  Smartphone,
  UserRound,
  Check,
  CheckCircle2,
  Copy,
  Laptop,
  Link2,
  RefreshCw,
  Save,
  Settings,
  ShieldOff,
  Terminal,
} from "lucide-react";
import { toast } from "sonner";
import { SocialLinks, type BusinessBundle, type ComputeCapabilities, type Device } from "@mos/schemas";
import { ExtensionSettings } from "@/components/analytics/extension-settings";
import { AppearanceSettings } from "@/components/workspace/appearance-settings";
import { PageBody } from "@/components/workspace/page-layout";
import { useWorkspace } from "@/components/providers/workspace-provider";
import {
  CopyableId,
  EmptyStateCard,
  InfoBanner,
  LoadingSkeleton,
  PageHeader,
  ToneBadge,
} from "@/components/studio/ui-primitives";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiClientError, type LinkStartResult } from "@/lib/api";
import { isExpired } from "@/lib/signed-media";
import { getApiBaseUrl } from "@/lib/env";
import { cn, formatDateShort, JOB_TYPE_LABELS, PENDING_FIELD_LABELS } from "@/lib/utils";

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

function DeviceIcon({ name }: { name: string }) {
  const Icon = /server|servidor|nas/i.test(name) ? Server
    : /iphone|ipad|android|móvil|mobile|pixel/i.test(name) ? Smartphone
    : /laptop|macbook|portátil|notebook/i.test(name) ? Laptop : Monitor;
  return <Icon aria-hidden="true" className="size-5 text-primary" />;
}

function deviceCapabilityBadges(capabilities: Device["capabilities"]): Array<{ label: string; tone: "success" | "neutral" | "warning" }> {
  if (!capabilities) {
    return [
      { label: "GPU / NVENC · Sin datos", tone: "neutral" },
      { label: "FFmpeg · Sin datos", tone: "neutral" },
      { label: "Whisper · Sin datos", tone: "neutral" },
    ];
  }
  const verifiedGpu = capabilities.encoders.find((encoder) => encoder.kind === "gpu" && encoder.verified);
  const gpuShort = capabilities.gpus[0]?.replace(/^NVIDIA\s+GeForce\s+/i, "").trim();
  const gpuLabel = verifiedGpu
    ? `GPU / ${verifiedGpu.name.replace(/^h264_/, "").toUpperCase()} · ${gpuShort || "Activa"}`
    : "GPU / NVENC · Solo CPU (libx264)";

  const ffmpegMatch = capabilities.ffmpegVersion.match(/ffmpeg\s+version\s+([^\s]+)/i);
  const ffmpegLabel = `FFmpeg · ${ffmpegMatch?.[1] ?? "Disponible"}`;

  const whisperBadge = capabilities.hasCudaWhisper
    ? { label: "Whisper · CUDA", tone: "success" as const }
    : capabilities.hasWhisper === true
      ? { label: "Whisper · CPU", tone: "success" as const }
      : capabilities.hasWhisper === false
        ? { label: "Whisper · No instalado", tone: "warning" as const }
        : { label: "Whisper · CPU", tone: "neutral" as const };

  return [
    { label: gpuLabel, tone: verifiedGpu ? "success" : "neutral" },
    { label: ffmpegLabel, tone: "success" },
    whisperBadge,
  ];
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

function ComputeSettings({ businessId }: { businessId: string }) {
  const [capabilities, setCapabilities] = React.useState<ComputeCapabilities>();
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    void api.computeCapabilities(businessId).then(
      (result) => {
        if (active) setCapabilities(result);
      },
      () => {
        if (active) setFailed(true);
      }
    );
    return () => {
      active = false;
    };
  }, [businessId]);

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" className="font-sans text-base font-semibold">
          Destinos de cómputo
        </CardTitle>
        <CardDescription>
          Disponibilidad del equipo local y proveedores remotos de renderizado para este negocio.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <div className="rounded-lg border border-border bg-secondary/40 p-3.5 flex flex-col gap-1">
          <p className="text-foreground">
            <strong>Equipo local</strong> · Predeterminado
          </p>
          {capabilities && !capabilities.local.available ? (
            <p className="text-xs text-muted-foreground">
              Equipo sin conexión. Los trabajos esperan en la cola local.
            </p>
          ) : null}
        </div>

        {failed ? (
          <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2.5">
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
                  "rounded-lg border border-border p-3.5 flex flex-col gap-1",
                  available ? "bg-card text-foreground" : "bg-background/70 text-muted-foreground"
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
  const { refreshAll, isMock, userEmail, signOut } = useWorkspace();
  const [business, setBusiness] = React.useState(initialBundle.business);
  const [brand, setBrand] = React.useState(initialBundle.brand);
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

  // Repo link state
  const [linkTicket, setLinkTicket] = React.useState<LinkStartResult | null>(null);
  const [linking, setLinking] = React.useState(false);
  const [linkErr, setLinkErr] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  // Devices state
  const [devices, setDevices] = React.useState<Device[]>([]);
  const [devicesLoading, setDevicesLoading] = React.useState(false);
  const [devicesErr, setDevicesErr] = React.useState<string | null>(null);
  const [revokingId, setRevokingId] = React.useState<string | null>(null);
  const [deviceToRevoke, setDeviceToRevoke] = React.useState<Device | null>(null);

  const [reloading, setReloading] = React.useState(false);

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

  const loadDevices = React.useCallback(async (bizId: string) => {
    setDevicesLoading(true);
    setDevicesErr(null);
    try {
      const list = await api.listDevices(bizId);
      setDevices(list);
    } catch (err) {
      setDevicesErr(
        err instanceof Error ? err.message : "No se pudo cargar la lista de dispositivos."
      );
    } finally {
      setDevicesLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (tab === "devices") void loadDevices(businessId);
  }, [businessId, loadDevices, tab]);

  React.useEffect(() => {
    if (!linkTicket) return;
    const timer = setTimeout(() => {
      setLinkTicket(null);
      setLinkErr("El código ha caducado. Genera uno nuevo para vincular el equipo.");
    }, Math.max(0, Date.parse(linkTicket.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [linkTicket]);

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
          "Revisa los enlaces de redes sociales (usa una URL https:// o un @usuario)."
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
          "El perfil cambió mientras lo editabas. Puedes copiar tu borrador antes de cargar la versión actual."
        );
      } else {
        setProfileErr(
          err instanceof Error ? err.message : "No se pudieron guardar los cambios."
        );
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
          "La marca cambió mientras la editabas. Puedes copiar tu borrador antes de cargar la versión actual."
        );
      } else {
        setBrandErr(
          err instanceof Error
            ? err.message
            : "No se pudo actualizar la identidad de marca."
        );
      }
    } finally {
      setSavingBrand(false);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    setDevicesErr(null);
    setRevokingId(deviceId);
    try {
      const updated = await api.revokeDevice(deviceId);
      setDevices((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setDeviceToRevoke(null);
      toast.success("Acceso del dispositivo revocado");
    } catch (err) {
      setDevicesErr(
        err instanceof Error ? err.message : "No se pudo revocar el dispositivo."
      );
    } finally {
      setRevokingId(null);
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
      toast.success("Código temporal de vinculación generado");
    } catch (err) {
      setLinkErr(
        err instanceof Error ? err.message : "No se pudo generar el código de vinculación."
      );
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
      setLinkErr("No se pudo copiar. Selecciona el comando y cópialo desde la pantalla.");
    }
  };

  return (
    <PageBody className="workspace-view-enter">
      <PageHeader
        icon={Settings}
        title="Configuración"
        description="Gestiona tu negocio, tus equipos y la apariencia del espacio de trabajo."
      />

      <Tabs orientation="vertical" value={tab} onValueChange={selectTab} className="grid min-w-0 items-start gap-4 @2xl:grid-cols-[11rem_minmax(0,1fr)] @5xl:grid-cols-[13rem_minmax(0,1fr)] @5xl:gap-6">
        <TabsList aria-label="Secciones de configuración" className="grid w-full grid-cols-2 gap-1 self-start p-1 @2xl:grid-cols-1">
          {sections.map(({ value, label, icon: Icon }) => (
            <TabsTrigger key={value} value={value} className="min-h-10 justify-start whitespace-normal text-left">
              <Icon aria-hidden="true" />{label}
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="min-w-0">

      {/* TAB 1: PROFILE */}
      <TabsContent value="profile" className="workspace-view-enter min-w-0">
        <form onSubmit={handleSaveProfile} noValidate className="flex flex-col gap-6">
          {business.pending.length > 0 ? (
            <InfoBanner
              tone="warning"
              title="Campos marcados como pendientes en el onboarding"
              description={`${business.pending
                .map((p) => PENDING_FIELD_LABELS[p] ?? p)
                .join(" · ")}. Los datos de perfil que completes aquí se quitarán de la lista.`}
            />
          ) : null}

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col gap-1 min-w-0">
                  <CardTitle className="font-sans text-base font-semibold">
                    Datos generales
                  </CardTitle>
                  <CardDescription className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="tabular-nums">
                      Versión actual del perfil: v{business.version}
                    </span>
                    <CopyableId label="ID negocio" value={business.id} compact />
                  </CardDescription>
                </div>
                {business.isExample ? <ToneBadge tone="warning">Ejemplo</ToneBadge> : null}
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {profileErr ? (
                <Alert variant="destructive" className="border-destructive/30 bg-destructive/5">
                  <AlertCircle aria-hidden="true" />
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
                    <span>{profileErr}</span>
                    {profileConflict ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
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
                  className="flex items-start gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-xs text-foreground"
                >
                  <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success mt-0.5" />
                  <span>{profileMsg}</span>
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-name">Nombre del negocio</Label>
                  <Input
                    id="set-name"
                    name="name"
                    autoComplete="organization"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-9"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-sector">Sector</Label>
                  <Input
                    id="set-sector"
                    name="sector"
                    autoComplete="off"
                    value={sector}
                    onChange={(e) => setSector(e.target.value)}
                    className="h-9"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-offering">Qué vendes</Label>
                  <Textarea
                    id="set-offering"
                    name="offering"
                    value={offering}
                    onChange={(e) => setOffering(e.target.value)}
                  />
                </div>
  
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-audience">Público objetivo</Label>
                  <Textarea
                    id="set-audience"
                    name="audience"
                    value={audience}
                    onChange={(e) => setAudience(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 items-end">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-ui-lang">Idioma de la interfaz</Label>
                  <Select value={uiLang} onValueChange={setUiLang}>
                    <SelectTrigger id="set-ui-lang" className="h-9 w-full">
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
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-content-lang">
                    Idioma de subtítulos y publicaciones
                  </Label>
                  <Select value={contentLang} onValueChange={setContentLang}>
                    <SelectTrigger id="set-content-lang" className="h-9 w-full">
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

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-city">Ciudad</Label>
                  <Input
                    id="set-city"
                    name="city"
                    autoComplete="address-level2"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="h-9"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-address">Dirección</Label>
                  <Input
                    id="set-address"
                    name="address"
                    autoComplete="street-address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="h-9"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-hours">Horarios</Label>
                  <Input
                    id="set-hours"
                    name="hours"
                    autoComplete="off"
                    placeholder="Ej. Mar–Dom 19:00–23:30…"
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                    className="h-9"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-phone">Teléfono</Label>
                  <Input
                    id="set-phone"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="h-9"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-email">Correo de contacto</Label>
                  <Input
                    id="set-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    spellCheck={false}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-9"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-web">Web</Label>
                  <Input
                    id="set-web"
                    name="website"
                    autoComplete="url"
                    spellCheck={false}
                    placeholder="https://tunegocio.com"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    className="h-9"
                  />
                </div>
              </div>

              <Separator />

              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-0.5">
                  <h3 className="text-sm font-semibold text-foreground">
                    Enlaces de redes sociales
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Aceptan URL completa o <code translate="no" className="font-mono">@usuario</code>. Se normalizan al guardar y alimentan Analíticas y el estudio web.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="set-social-ig">Instagram</Label>
                    <Input
                      id="set-social-ig"
                      name="socialInstagram"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="@tunegocio o https://instagram.com/…"
                      value={igLink}
                      onChange={(e) => setIgLink(e.target.value)}
                      className="h-9"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="set-social-tt">TikTok</Label>
                    <Input
                      id="set-social-tt"
                      name="socialTiktok"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="@tunegocio o https://tiktok.com/@…"
                      value={ttLink}
                      onChange={(e) => setTtLink(e.target.value)}
                      className="h-9"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="set-social-yt">YouTube</Label>
                    <Input
                      id="set-social-yt"
                      name="socialYoutube"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="@tucanal o https://youtube.com/@…"
                      value={ytLink}
                      onChange={(e) => setYtLink(e.target.value)}
                      className="h-9"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="set-social-fb">Facebook</Label>
                    <Input
                      id="set-social-fb"
                      name="socialFacebook"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="@tupagina o https://facebook.com/…"
                      value={fbLink}
                      onChange={(e) => setFbLink(e.target.value)}
                      className="h-9"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="set-social-x">X (Twitter)</Label>
                    <Input
                      id="set-social-x"
                      name="socialX"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="@tunegocio o https://x.com/…"
                      value={xLink}
                      onChange={(e) => setXLink(e.target.value)}
                      className="h-9"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="set-social-li">LinkedIn</Label>
                    <Input
                      id="set-social-li"
                      name="socialLinkedin"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="tu-empresa o https://linkedin.com/company/…"
                      value={liLink}
                      onChange={(e) => setLiLink(e.target.value)}
                      className="h-9"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label htmlFor="set-social-gbp">Perfil de Empresa en Google</Label>
                    <Input
                      id="set-social-gbp"
                      name="socialGoogleBusiness"
                      type="url"
                      autoComplete="url"
                      spellCheck={false}
                      placeholder="https://maps.app.goo.gl/…"
                      value={gbpLink}
                      onChange={(e) => setGbpLink(e.target.value)}
                      className="h-9"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-1">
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
        </form>
      </TabsContent>

      <TabsContent value="brand" className="workspace-view-enter min-w-0">
          <Card>
            <CardHeader>
              <CardTitle className="font-sans text-base font-semibold">
                Identidad visual y protagonistas
              </CardTitle>
              <CardDescription>
                Definidos en el onboarding o en{" "}
                <code translate="no" className="font-mono text-foreground">
                  brand.json
                </code>
                .
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
              {brandErr ? (
                <Alert variant="destructive" className="border-destructive/30 bg-destructive/5">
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
                  className="flex items-start gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-xs text-foreground"
                >
                  <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success mt-0.5" />
                  <span>{brandMsg}</span>
                </div>
              ) : null}

              <div className="flex flex-col gap-2">
                <Label htmlFor="set-brand-tone">Tono de voz</Label>
                <Textarea
                  id="set-brand-tone"
                  name="brandTone"
                  placeholder="Ej. Cercano, orgulloso del oficio y sin frases vacías de marketing…"
                  value={brandTone}
                  onChange={(e) => setBrandTone(e.target.value)}
                />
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
              </div>

              {brand.colors.length > 0 ? (
                <div className="flex flex-col gap-2">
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

              {brand.protagonists.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-muted-foreground">Protagonistas</p>
                  <div className="flex flex-wrap gap-2">
                    {brand.protagonists.map((p) => (
                      <div
                        key={p.name}
                        className="rounded-md border border-border bg-background px-3 py-2 text-xs flex flex-wrap items-center gap-1.5"
                      >
                        <span className="font-medium text-foreground">{p.name}</span>
                        {p.role ? (
                          <span className="text-muted-foreground">· {p.role}</span>
                        ) : null}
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
      </TabsContent>

      {/* TAB 2: LINK REPOSITORY */}
      <TabsContent value="repo" className="workspace-view-enter min-w-0">
        <Card>
          <CardHeader>
            <CardTitle className="font-sans text-base font-semibold flex items-center gap-2">
              <Link2 aria-hidden="true" className="size-4 text-primary" />
              Conectar repositorio local
            </CardTitle>
            <CardDescription>
              Vincula tu ordenador o estación de edición con este negocio para sincronizar proxies, revisiones y renderizar finales desde los originales sin subirlos enteros.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {linkErr ? (
              <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2.5">
                <AlertCircle aria-hidden="true" />
                <AlertDescription className="text-xs text-destructive">
                  {linkErr}
                </AlertDescription>
              </Alert>
            ) : null}

            <div>
              <Button
                type="button"
                size="sm"
                disabled={linking || isMock}
                onClick={() => void handleStartLink()}
              >
                <Terminal aria-hidden="true" data-icon="inline-start" />
                {linking ? "Generando código…" : "Generar código de vinculación"}
              </Button>
            </div>

            {isMock ? (
              <InfoBanner
                description="La vinculación está disponible al conectar la API real."
              />
            ) : linkTicket ? (
              <div className="rounded-lg border border-border bg-secondary/40 p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-muted-foreground">
                    Código de un solo uso (8 caracteres)
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    Caduca a las {new Date(linkTicket.expiresAt).toLocaleTimeString("es")}
                  </span>
                </div>

                <p
                  translate="no"
                  aria-label="Código de vinculación"
                  className="font-mono text-3xl font-semibold tracking-[0.22em] text-foreground"
                >
                  {linkTicket.code}
                </p>

                {linkCommand ? (
                  <div className="flex flex-col gap-2 pt-3 border-t border-border">
                    <p className="text-xs font-medium text-foreground">
                      Ejecuta este comando en la raíz de tu repositorio local:
                    </p>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-foreground px-3.5 py-2.5 text-background">
                      <code translate="no" className="font-mono text-xs overflow-x-auto">
                        {linkCommand}
                      </code>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleCopyCommand()}
                        className="h-7 shrink-0 text-xs"
                      >
                        {copied ? (
                          <Check aria-hidden="true" data-icon="inline-start" />
                        ) : (
                          <Copy aria-hidden="true" data-icon="inline-start" />
                        )}
                        {copied ? "Copiado" : "Copiar"}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-destructive">
                    No se pudo generar un comando válido para esta API.
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-border bg-secondary/40 p-4 text-xs text-muted-foreground flex flex-col gap-1.5">
                <p className="font-medium text-foreground">¿Cómo funciona?</p>
                <p className="leading-relaxed">
                  Al pulsar el botón generamos un código temporal de 8 caracteres. Después ejecutas{" "}
                  <code translate="no" className="font-mono text-foreground">
                    pnpm --filter @mos/cli start link --code CÓDIGO
                  </code>{" "}
                  en tu terminal para emitir un token de dispositivo revocable.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      {/* TAB 3: EXTENSION & DEVICES */}
      <TabsContent value="extension" className="workspace-view-enter min-w-0">
        <ExtensionSettings businessId={businessId} isMock={isMock} settings />
      </TabsContent>
      <TabsContent value="devices" className="workspace-view-enter min-w-0">
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1.5">
              <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
                <Laptop aria-hidden="true" className="size-4 shrink-0 text-primary" />
                Dispositivos vinculados
              </CardTitle>
              <CardDescription>
                Equipos autorizados para sincronizar archivos locales y ejecutar trabajos de vídeo para {business.name}.
              </CardDescription>
            </div>
            <CardAction>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={devicesLoading || revokingId !== null}
                onClick={() => void loadDevices(businessId)}
              >
                <RefreshCw aria-hidden="true" data-icon="inline-start" />
                Actualizar
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {devicesErr ? (
              <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2.5">
                <AlertCircle aria-hidden="true" />
                <AlertDescription className="text-xs text-destructive">
                  {devicesErr}
                </AlertDescription>
              </Alert>
            ) : null}

            {devicesLoading && devices.length === 0 ? (
              <Skeleton className="h-24 w-full rounded-lg" />
            ) : devices.length === 0 && !devicesErr ? (
              <p className="text-sm text-muted-foreground">
                No hay equipos vinculados todavía. Genera un código en Integraciones.
              </p>
            ) : (
              <PageBody variant="cards" stagger>
                {devices.map((dev) => {
                  const revoked = Boolean(dev.revokedAt);
                  return (
                    <Card key={dev.id} className="min-w-0 bg-background shadow-none">
                      <CardHeader>
                        <div className="flex items-start gap-3">
                          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft">
                            <DeviceIcon name={dev.name} />
                          </span>
                          <div className="min-w-0">
                            <CardTitle as="h3" className="break-words">{dev.name}</CardTitle>
                            <CardDescription className="mt-1 flex items-start gap-1.5">
                              <Clock3 aria-hidden="true" className="mt-1 size-3.5 shrink-0" />
                              {dev.lastSeenAt ? "Última conexión · " + formatDateShort(dev.lastSeenAt) : "Sin conexión registrada"}
                            </CardDescription>
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="flex flex-col items-start gap-3">
                        <ToneBadge tone={revoked ? "destructive" : dev.workerOnline ? "success" : "neutral"} dot>
                          {revoked ? "Revocado" : dev.workerOnline ? "Worker conectado" : "Sin conexión"}
                        </ToneBadge>
                        <div className="flex flex-wrap gap-1.5">
                          {deviceCapabilityBadges(dev.capabilities).map(({ label, tone }) => (
                            <ToneBadge key={label} tone={tone}>{label}</ToneBadge>
                          ))}
                        </div>
                        <CopyableId label="ID dispositivo" value={dev.id} compact />
                        {!revoked ? (
                          <Button type="button" variant="outline" size="sm" disabled={revokingId !== null || devicesLoading || isMock} onClick={() => setDeviceToRevoke(dev)}>
                            <ShieldOff aria-hidden="true" data-icon="inline-start" />
                            {revokingId === dev.id ? "Revocando…" : "Revocar acceso"}
                          </Button>
                        ) : null}
                      </CardContent>
                    </Card>
                  );
                })}
              </PageBody>
            )}
          </CardContent>
        </Card>

        {/* Destructive action confirmation Dialog */}
        <Dialog
          open={Boolean(deviceToRevoke)}
          onOpenChange={(open) => {
            if (!open) setDeviceToRevoke(null);
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="font-sans text-base">
                ¿Revocar acceso de «{deviceToRevoke?.name}»?
              </DialogTitle>
              <DialogDescription>
                El token de este equipo dejará de funcionar de inmediato y no podrá sincronizar archivos ni ejecutar renders hasta vincularse de nuevo.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDeviceToRevoke(null)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={revokingId !== null}
                onClick={() => {
                  if (deviceToRevoke) void handleRevokeDevice(deviceToRevoke.id);
                }}
              >
                <ShieldOff aria-hidden="true" data-icon="inline-start" />
                Confirmar revocación
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </TabsContent>

      {/* TAB 4: COMPUTE */}
      <TabsContent value="compute" className="workspace-view-enter min-w-0">
        <ComputeSettings businessId={businessId} />
      </TabsContent>
      <TabsContent value="appearance" className="workspace-view-enter min-w-0"><AppearanceSettings /></TabsContent>
      <TabsContent value="preferences" className="workspace-view-enter min-w-0">
        <PageBody variant="grid">
          <Card>
            <CardHeader><CardTitle as="h2">Idiomas</CardTitle><CardDescription>Idiomas configurados para este negocio.</CardDescription></CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <dl className="grid grid-cols-2 gap-3">
                <div><dt className="text-muted-foreground">Interfaz</dt><dd>{new Intl.DisplayNames(["es"], { type: "language" }).of(business.languages.ui)}</dd></div>
                <div><dt className="text-muted-foreground">Contenido</dt><dd>{new Intl.DisplayNames(["es"], { type: "language" }).of(business.languages.content)}</dd></div>
              </dl>
              <Button variant="outline" size="sm" className="self-start" onClick={() => selectTab("profile")}>Editar en Negocio</Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle as="h2">Reglas editoriales</CardTitle><CardDescription>Indicaciones que se aplican al planificar y revisar contenido.</CardDescription></CardHeader>
            <CardContent><Button variant="outline" size="sm" asChild><Link href="/app/rules">Abrir reglas del negocio</Link></Button></CardContent>
          </Card>
        </PageBody>
      </TabsContent>
      <TabsContent value="account" className="workspace-view-enter min-w-0">
        <Card>
          <CardHeader><CardTitle as="h2">Cuenta</CardTitle><CardDescription>{isMock ? "Estás explorando el espacio de demostración." : userEmail}</CardDescription></CardHeader>
          <CardContent>{isMock ? <Button asChild variant="outline"><Link href="/auth/login">Iniciar sesión</Link></Button> : <Button variant="outline" onClick={() => void signOut()}>Cerrar sesión</Button>}</CardContent>
        </Card>
      </TabsContent>
        </div>
      </Tabs>
    </PageBody>
  );
}
