"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Laptop,
  Link2,
  RefreshCw,
  Save,
  ShieldOff,
  Terminal,
} from "lucide-react";
import type { Device } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { SegmentedTabs, SelectField } from "@/components/ui/controls";
import { Input, Label, Textarea } from "@/components/ui/input";
import { api, type LinkStartResult } from "@/lib/api";
import { formatDateShort, PENDING_FIELD_LABELS } from "@/lib/utils";

const AI_MODE_STORAGE_KEY = "mos_ai_mode_pref";

export default function SettingsPage() {
  const { activeBusinessId, activeBundle, refreshAll } = useWorkspace();
  const [tab, setTab] = React.useState<string>("profile");

  // Profile form state
  const [name, setName] = React.useState("");
  const [sector, setSector] = React.useState("");
  const [offering, setOffering] = React.useState("");
  const [audience, setAudience] = React.useState("");
  const [city, setCity] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [hours, setHours] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [website, setWebsite] = React.useState("");
  const [uiLang, setUiLang] = React.useState("es");
  const [contentLang, setContentLang] = React.useState("es");

  const [savingProfile, setSavingProfile] = React.useState(false);
  const [profileMsg, setProfileMsg] = React.useState<string | null>(null);
  const [profileErr, setProfileErr] = React.useState<string | null>(null);

  // Brand form state
  const [brandTone, setBrandTone] = React.useState("");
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

  // AI mode state
  const [aiMode, setAiMode] = React.useState<"byo_agent" | "web_assistant">("byo_agent");
  const [computeMode, setComputeMode] = React.useState<"local" | "modal">("local");
  const [aiSaved, setAiSaved] = React.useState(false);

  React.useEffect(() => {
    if (!activeBundle) return;
    const b = activeBundle.business;
    setName(b.name);
    setSector(b.sector ?? "");
    setOffering(b.offering ?? "");
    setAudience(b.audience ?? "");
    setCity(b.location.city ?? "");
    setAddress(b.location.address ?? "");
    setHours(b.contact.hours ?? "");
    setPhone(b.contact.phone ?? "");
    setEmail(b.contact.email ?? "");
    setWebsite(b.contact.website ?? "");
    setUiLang(b.languages.ui);
    setContentLang(b.languages.content);
    setBrandTone(activeBundle.brand.tone ?? "");
  }, [activeBundle]);

  const loadDevices = React.useCallback(async (businessId: string) => {
    setDevicesLoading(true);
    setDevicesErr(null);
    try {
      const list = await api.listDevices(businessId);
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
    if (!activeBusinessId) {
      setDevices([]);
      return;
    }
    void loadDevices(activeBusinessId);
  }, [activeBusinessId, loadDevices]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(AI_MODE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          aiMode?: "byo_agent" | "web_assistant";
          computeMode?: "local" | "modal";
        };
        if (parsed.aiMode) setAiMode(parsed.aiMode);
        if (parsed.computeMode) setComputeMode(parsed.computeMode);
      }
    } catch {
      // ignore
    }
  }, []);

  if (!activeBusinessId || !activeBundle) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-ink-muted">
          Selecciona un negocio para editar su configuración.
        </CardContent>
      </Card>
    );
  }

  const { business, brand } = activeBundle;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setProfileErr(null);

    if (name.trim().length < 2) {
      setProfileErr("El nombre del negocio no puede quedar vacío.");
      return;
    }

    // Automatically remove pending markers for fields that now have values.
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
      await api.updateBusiness(activeBusinessId, {
        name: name.trim(),
        sector: sector.trim() || undefined,
        offering: offering.trim() || undefined,
        audience: audience.trim() || undefined,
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
          website: website.trim() || undefined,
        },
        pending: nextPending,
        expectedVersion: business.version,
      });
      await refreshAll();
      setProfileMsg("Cambios guardados correctamente.");
    } catch (err) {
      setProfileErr(
        err instanceof Error ? err.message : "No se pudieron guardar los cambios."
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveBrand = async () => {
    setBrandMsg(null);
    setBrandErr(null);
    setSavingBrand(true);
    try {
      await api.updateBrand(activeBusinessId, {
        tone: brandTone.trim() || undefined,
      });
      await refreshAll();
      setBrandMsg("Identidad de marca actualizada.");
    } catch (err) {
      setBrandErr(
        err instanceof Error ? err.message : "No se pudo actualizar la identidad de marca."
      );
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
    } catch (err) {
      setDevicesErr(
        err instanceof Error ? err.message : "No se pudo revocar el dispositivo."
      );
    } finally {
      setRevokingId(null);
    }
  };

  const handleStartLink = async () => {
    setLinking(true);
    setLinkErr(null);
    setCopied(false);
    try {
      const res = await api.linkStart(activeBusinessId);
      setLinkTicket(res);
    } catch (err) {
      setLinkErr(
        err instanceof Error ? err.message : "No se pudo generar el código de vinculación."
      );
    } finally {
      setLinking(false);
    }
  };

  const linkCommand = linkTicket
    ? `marketing-os link --code ${linkTicket.code}`
    : "marketing-os link --code XXXXXXXX";

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(linkCommand);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard might be unavailable in insecure context.
    }
  };

  const handleSaveAiMode = () => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        AI_MODE_STORAGE_KEY,
        JSON.stringify({ aiMode, computeMode })
      );
    }
    setAiSaved(true);
    setTimeout(() => setAiSaved(false), 2500);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-semibold text-ink">
            Configuración
          </h1>
          <p className="text-sm text-ink-muted">
            Perfil del negocio, vinculación con tu repositorio local, dispositivos y modo de IA.
          </p>
        </div>

        <SegmentedTabs
          value={tab}
          onValueChange={setTab}
          items={[
            { value: "profile", label: "Perfil del negocio" },
            { value: "repo", label: "Conectar repositorio" },
            { value: "devices", label: "Dispositivos", count: devices.length },
            { value: "ai", label: "Modo de IA" },
          ]}
        />
      </div>

      {/* TAB 1: PROFILE */}
      {tab === "profile" ? (
        <form onSubmit={handleSaveProfile} className="space-y-6">
          {business.pending.length > 0 ? (
            <div className="rounded-xl border border-[#ebd2a2] bg-warn-soft/75 p-4 text-xs text-ink space-y-1">
              <p className="font-medium">Campos marcados como pendientes en el onboarding</p>
              <p className="text-ink-muted">
                {business.pending.map((p) => PENDING_FIELD_LABELS[p] ?? p).join(" · ")}. Al
                rellenarlos y guardar se resolverán automáticamente.
              </p>
            </div>
          ) : null}

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-lg">Datos generales</CardTitle>
                  <CardDescription>
                    Versión actual del perfil: v{business.version} · ID{" "}
                    <code className="font-mono">{business.id}</code>
                  </CardDescription>
                </div>
                {business.isExample ? <Badge variant="warn">Ejemplo</Badge> : null}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {profileErr ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-[#ecc0c0] bg-error-soft p-3 text-xs text-error"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{profileErr}</span>
                </div>
              ) : null}
              {profileMsg ? (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-[#bdd9ca] bg-ok-soft p-3 text-xs text-ok"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{profileMsg}</span>
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="set-name">Nombre del negocio</Label>
                  <Input
                    id="set-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-sector">Sector</Label>
                  <Input
                    id="set-sector"
                    value={sector}
                    onChange={(e) => setSector(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="set-offering">Qué vendes</Label>
                <Textarea
                  id="set-offering"
                  value={offering}
                  onChange={(e) => setOffering(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="set-audience">Público objetivo</Label>
                <Textarea
                  id="set-audience"
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="set-ui-lang">Idioma de la interfaz</Label>
                  <SelectField
                    id="set-ui-lang"
                    value={uiLang}
                    onValueChange={setUiLang}
                    options={[
                      { value: "es", label: "Español" },
                      { value: "it", label: "Italiano" },
                      { value: "en", label: "Inglés" },
                    ]}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-content-lang">Idioma de subtítulos y publicaciones</Label>
                  <SelectField
                    id="set-content-lang"
                    value={contentLang}
                    onValueChange={setContentLang}
                    options={[
                      { value: "es", label: "Español" },
                      { value: "it", label: "Italiano" },
                      { value: "en", label: "Inglés" },
                      { value: "fr", label: "Francés" },
                    ]}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 pt-2 border-t border-border">
                <div className="space-y-1.5">
                  <Label htmlFor="set-city">Ciudad</Label>
                  <Input
                    id="set-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-address">Dirección</Label>
                  <Input
                    id="set-address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-hours">Horarios</Label>
                  <Input
                    id="set-hours"
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-phone">Teléfono</Label>
                  <Input
                    id="set-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-email">Correo de contacto</Label>
                  <Input
                    id="set-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-web">Web</Label>
                  <Input
                    id="set-web"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                  />
                </div>
              </div>

              <div className="pt-2">
                <Button type="submit" variant="primary" disabled={savingProfile}>
                  <Save className="h-4 w-4" />
                  {savingProfile ? "Guardando..." : "Guardar cambios"}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Brand summary & tone editor */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Identidad visual y protagonistas</CardTitle>
              <CardDescription>
                Definidos en el onboarding o en <code className="font-mono">brand.json</code>.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {brandErr ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-[#ecc0c0] bg-error-soft p-3 text-xs text-error"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{brandErr}</span>
                </div>
              ) : null}
              {brandMsg ? (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-[#bdd9ca] bg-ok-soft p-3 text-xs text-ok"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{brandMsg}</span>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="set-brand-tone">Tono de voz</Label>
                <Textarea
                  id="set-brand-tone"
                  placeholder="Ej. Cercano, orgulloso del oficio y sin frases vacías de marketing."
                  value={brandTone}
                  onChange={(e) => setBrandTone(e.target.value)}
                />
                <div className="pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={savingBrand}
                    onClick={() => void handleSaveBrand()}
                  >
                    <Save className="h-4 w-4" />
                    {savingBrand ? "Guardando tono..." : "Guardar tono de marca"}
                  </Button>
                </div>
              </div>

              {brand.colors.length > 0 ? (
                <div>
                  <p className="text-xs font-medium text-ink-muted mb-2">Colores</p>
                  <div className="flex flex-wrap gap-2">
                    {brand.colors.map((hex) => (
                      <span
                        key={hex}
                        className="inline-flex items-center gap-2 rounded-lg border border-border bg-canvas px-2.5 py-1 text-xs font-mono"
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-sm border border-border"
                          style={{ backgroundColor: hex }}
                        />
                        {hex}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {brand.protagonists.length > 0 ? (
                <div>
                  <p className="text-xs font-medium text-ink-muted mb-2">Protagonistas</p>
                  <div className="flex flex-wrap gap-2">
                    {brand.protagonists.map((p) => (
                      <div
                        key={p.name}
                        className="rounded-lg border border-border bg-canvas px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-ink">{p.name}</span>
                        {p.role ? <span className="text-ink-muted"> · {p.role}</span> : null}
                        {p.mustAppear ? (
                          <span className="ml-2 text-accent font-medium">Siempre en cámara</span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </form>
      ) : null}

      {/* TAB 2: LINK REPOSITORY */}
      {tab === "repo" ? (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-xl">
              <Link2 className="h-5 w-5 text-accent" />
              Conectar repositorio local
            </CardTitle>
            <CardDescription>
              Vincula tu ordenador o estación de edición con este negocio para sincronizar
              proxies, revisiones y renderizar finales desde los originales sin subirlos enteros.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {linkErr ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[#ecc0c0] bg-error-soft p-3 text-xs text-error"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{linkErr}</span>
              </div>
            ) : null}

            <Button
              type="button"
              variant="primary"
              disabled={linking}
              onClick={() => void handleStartLink()}
            >
              <Terminal className="h-4 w-4" />
              {linking ? "Generando código..." : "Generar código de vinculación"}
            </Button>

            {linkTicket ? (
              <div className="rounded-xl border border-border bg-canvas p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink-muted">
                    Código de un solo uso (8 caracteres)
                  </span>
                  <span className="text-xs text-ink-subtle">
                    Caduca: {formatDateShort(linkTicket.expiresAt)}
                  </span>
                </div>

                <p
                  aria-label="Código de vinculación"
                  className="font-mono text-3xl font-semibold tracking-[0.22em] text-ink"
                >
                  {linkTicket.code}
                </p>

                <div className="space-y-2 pt-2 border-t border-border">
                  <p className="text-xs font-medium text-ink">
                    Ejecuta este comando en la raíz de tu repositorio local:
                  </p>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-ink px-3.5 py-2.5 text-canvas">
                    <code className="font-mono text-xs sm:text-sm overflow-x-auto">
                      {linkCommand}
                    </code>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleCopyCommand()}
                      className="shrink-0"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? "Copiado" : "Copiar"}
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-border bg-muted/45 p-4 text-xs text-ink-muted space-y-1.5">
                <p className="font-medium text-ink">¿Cómo funciona?</p>
                <p>
                  Al pulsar el botón generamos un código temporal de 8 caracteres. Después ejecutas{" "}
                  <code className="font-mono text-ink">marketing-os link --code XXXXXXXX</code> en
                  tu terminal para emitir un token de dispositivo revocable.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* TAB 3: DEVICES */}
      {tab === "devices" ? (
        <Card className="max-w-2xl">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-xl">
                  <Laptop className="h-5 w-5 text-accent" />
                  Dispositivos vinculados
                </CardTitle>
                <CardDescription>
                  Equipos autorizados para sincronizar archivos locales y ejecutar trabajos de vídeo
                  para {business.name}.
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={devicesLoading}
                onClick={() => void loadDevices(activeBusinessId)}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Actualizar
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {devicesErr ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[#ecc0c0] bg-error-soft p-3 text-xs text-error"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{devicesErr}</span>
              </div>
            ) : null}

            {devicesLoading && devices.length === 0 ? (
              <div className="h-24 rounded-xl bg-muted" />
            ) : devices.length === 0 ? (
              <p className="text-sm text-ink-muted">
                No hay equipos vinculados todavía. Genera un código en «Conectar repositorio».
              </p>
            ) : (
              devices.map((dev) => {
                const isRevoked = Boolean(dev.revokedAt);
                return (
                  <div
                    key={dev.id}
                    className={`rounded-xl border border-border bg-canvas p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                      isRevoked ? "opacity-70" : ""
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-ink">{dev.name}</p>
                        {isRevoked ? (
                          <Badge variant="error">Revocado</Badge>
                        ) : (
                          <Badge variant={dev.workerOnline ? "ok" : "neutral"}>
                            {dev.workerOnline ? "Worker conectado" : "Sin conexión"}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-ink-subtle font-mono">
                        {dev.id}
                        {dev.revokedAt
                          ? ` · Revocado: ${formatDateShort(dev.revokedAt)}`
                          : dev.lastSeenAt
                            ? ` · Última señal: ${formatDateShort(dev.lastSeenAt)}`
                            : ""}
                      </p>
                    </div>
                    {!isRevoked ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={revokingId === dev.id}
                        onClick={() => void handleRevokeDevice(dev.id)}
                        className="shrink-0 text-error hover:text-error"
                      >
                        <ShieldOff className="h-3.5 w-3.5" />
                        {revokingId === dev.id ? "Revocando..." : "Revocar acceso"}
                      </Button>
                    ) : null}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* TAB 4: AI MODE */}
      {tab === "ai" ? (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-xl">
              <Cpu className="h-5 w-5 text-accent" />
              Modo de IA y cómputo
            </CardTitle>
            <CardDescription>
              Elige cómo prefieres trabajar con los agentes y dónde se procesan los vídeos.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2.5">
              <Label>Agente principal</Label>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setAiMode("byo_agent")}
                  className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                    aiMode === "byo_agent"
                      ? "border-accent bg-accent-soft/45"
                      : "border-border bg-canvas hover:bg-muted/50"
                  }`}
                >
                  <p className="text-sm font-semibold text-ink">Tu propio agente (MCP + CLI)</p>
                  <p className="mt-1 text-xs text-ink-muted leading-relaxed">
                    Usas Claude Code o Codex sobre tu repositorio local; la web sirve para revisar,
                    aprobar y compartir con el equipo.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setAiMode("web_assistant")}
                  className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                    aiMode === "web_assistant"
                      ? "border-accent bg-accent-soft/45"
                      : "border-border bg-canvas hover:bg-muted/50"
                  }`}
                >
                  <p className="text-sm font-semibold text-ink">Asistente integrado en la Web</p>
                  <p className="mt-1 text-xs text-ink-muted leading-relaxed">
                    Pides campañas y cambios directamente desde la pestaña Chat sin tocar terminal.
                  </p>
                </button>
              </div>
            </div>

            <div className="space-y-1.5 max-w-sm">
              <Label htmlFor="set-compute">Destino preferido para renders</Label>
              <SelectField
                id="set-compute"
                value={computeMode}
                onValueChange={(v) => setComputeMode(v as "local" | "modal")}
                options={[
                  { value: "local", label: "Equipo local vinculado (GPU / CPU)" },
                  { value: "modal", label: "Cómputo en la nube (Modal)" },
                ]}
              />
            </div>

            <div className="flex items-center gap-3">
              <Button type="button" variant="primary" onClick={handleSaveAiMode}>
                <Save className="h-4 w-4" />
                Guardar preferencia
              </Button>
              {aiSaved ? (
                <span className="text-xs font-medium text-ok">Preferencia guardada en este navegador.</span>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
