"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Laptop,
  Link2,
  RefreshCw,
  Save,
  ShieldOff,
  Terminal,
} from "lucide-react";
import type { BusinessBundle, ComputeCapabilities, Device } from "@mos/schemas";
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
import { api, ApiClientError, type LinkStartResult } from "@/lib/api";
import { isExpired } from "@/lib/signed-media";
import { getApiBaseUrl } from "@/lib/env";
import { formatDateShort, JOB_TYPE_LABELS, PENDING_FIELD_LABELS } from "@/lib/utils";

export default function SettingsPage() {
  const { activeBusinessId, activeBundle, loading } = useWorkspace();
  if (!activeBundle || activeBusinessId !== activeBundle.business.id ||
      activeBusinessId !== activeBundle.brand.businessId) {
    return <p role="status" className="text-sm text-ink-muted">
      {activeBusinessId && loading ? "Cargando la configuración…" : "Selecciona un negocio para editar su configuración."}
    </p>;
  }
  return <BusinessSettings key={activeBusinessId} initialBundle={activeBundle} />;
}

function ComputeSettings({ businessId }: { businessId: string }) {
  const [capabilities, setCapabilities] = React.useState<ComputeCapabilities>();
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    void api.computeCapabilities(businessId).then(
      (result) => { if (active) setCapabilities(result); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [businessId]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Destinos de cómputo</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p><strong>Equipo local</strong> · Predeterminado</p>
        {capabilities && !capabilities.local.available ? (
          <p>Equipo sin conexión. Los trabajos esperan en la cola local.</p>
        ) : null}
        {failed ? <p role="alert">No se pudo consultar la disponibilidad de los destinos remotos.</p> : null}
        {!failed && !capabilities ? <p role="status">Consultando disponibilidad…</p> : null}
        <ul className="space-y-3">
          {(["modal", "colab"] as const).map((target) => {
            const capability = capabilities?.[target];
            const available = capability?.available === true;
            const detail = available
              ? capability.types.map((type) => JOB_TYPE_LABELS[type]).join(", ")
              : capability?.reason ?? (capability ? "Sin proveedor de cómputo activo para este negocio." : "Disponibilidad sin confirmar.");
            return (
              <li key={target} aria-disabled={!available} className={available ? "text-ink" : "text-ink-muted"}>
                <strong>{target === "modal" ? "Modal" : "Colab"}</strong> · {available ? "Disponible" : "Desactivado"}
                <p>{detail}</p>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function BusinessSettings({ initialBundle }: { initialBundle: BusinessBundle }) {
  const { refreshAll, isMock } = useWorkspace();
  const [business, setBusiness] = React.useState(initialBundle.business);
  const [brand, setBrand] = React.useState(initialBundle.brand);
  const businessId = business.id;
  const [tab, setTab] = React.useState("profile");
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
  const [website, setWebsite] = React.useState(business.contact.website ?? "");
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
      setWebsite(b.contact.website ?? "");
      setUiLang(b.languages.ui);
      setContentLang(b.languages.content);
      setProfileConflict(false);
      setProfileErr(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo cargar la versión actual.";
      if (target === "brand") setBrandErr(message);
      else setProfileErr(message);
    } finally {
      setReloading(false);
    }
  };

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
          website: website.trim() || undefined,
        },
        pending: nextPending,
        expectedVersion: business.version,
      });
      if (updated.id !== businessId) throw new Error("La API devolvió datos de otro negocio.");
      setBusiness(updated);
      void refreshAll();
      setProfileMsg("Cambios guardados correctamente.");
    } catch (err) {
      if (err instanceof ApiClientError && err.isVersionConflict) {
        setProfileConflict(true);
        setProfileErr("El perfil cambió mientras lo editabas. Puedes copiar tu borrador antes de cargar la versión actual.");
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
      if (updated.businessId !== businessId) throw new Error("La API devolvió datos de otro negocio.");
      setBrand(updated);
      void refreshAll();
      setBrandMsg("Identidad de marca actualizada.");
    } catch (err) {
      if (err instanceof ApiClientError && err.isVersionConflict) {
        setBrandConflict(true);
        setBrandErr("La marca cambió mientras la editabas. Puedes copiar tu borrador antes de cargar la versión actual.");
      } else {
        setBrandErr(err instanceof Error ? err.message : "No se pudo actualizar la identidad de marca.");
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
    } catch (err) {
      setLinkErr(
        err instanceof Error ? err.message : "No se pudo generar el código de vinculación."
      );
    } finally {
      setLinking(false);
    }
  };

  // Only print an argument that is safe to paste in a shell.
  const cliApiUrl = getApiBaseUrl();
  const linkCommand = linkTicket && /^[A-Z0-9]{8}$/i.test(linkTicket.code) &&
    /^https?:\/\/[\w.:[\]-]+(?:\/[\w./-]*)?$/.test(cliApiUrl)
    ? `pnpm --filter @mos/cli start --api-url "${cliApiUrl}" link --code ${linkTicket.code}`
    : null;

  const handleCopyCommand = async () => {
    if (!linkCommand || !linkTicket || isExpired(linkTicket.expiresAt)) return;
    try {
      await navigator.clipboard.writeText(linkCommand);
      setCopied(true);
    } catch {
      setLinkErr("No se pudo copiar. Selecciona el comando y cópialo desde la pantalla.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-semibold text-ink">
            Configuración
          </h1>
          <p className="text-sm text-ink-muted">
            Perfil del negocio, vinculación con tu repositorio local y dispositivos.
          </p>
        </div>

        <SegmentedTabs
          value={tab}
          onValueChange={setTab}
          items={[
            { value: "profile", label: "Perfil del negocio" },
            { value: "repo", label: "Conectar repositorio" },
            { value: "devices", label: "Dispositivos", count: devices.length },
            { value: "compute", label: "Cómputo" },
          ]}
        />
      </div>

      {tab === "compute" ? <ComputeSettings businessId={businessId} /> : null}

      {/* TAB 1: PROFILE */}
      {tab === "profile" ? (
        <form onSubmit={handleSaveProfile} className="space-y-6">
          {business.pending.length > 0 ? (
            <div className="rounded-xl border border-[#ebd2a2] bg-warn-soft/75 p-4 text-xs text-ink space-y-1">
              <p className="font-medium">Campos marcados como pendientes en el onboarding</p>
              <p className="text-ink-muted">
                {business.pending.map((p) => PENDING_FIELD_LABELS[p] ?? p).join(" · ")}. Los datos de perfil que completes aquí se quitarán de la lista.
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
                  {profileConflict ? (
                    <Button type="button" variant="outline" size="sm" disabled={reloading} onClick={() => void reloadVersion("profile")}>
                      Cargar versión actual
                    </Button>
                  ) : null}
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
                <Button type="submit" variant="primary" disabled={savingProfile || profileConflict || reloading}>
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
                  {brandConflict ? (
                    <Button type="button" variant="outline" size="sm" disabled={reloading} onClick={() => void reloadVersion("brand")}>
                      Cargar versión actual
                    </Button>
                  ) : null}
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
                    disabled={savingBrand || brandConflict || reloading}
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
              disabled={linking || isMock}
              onClick={() => void handleStartLink()}
            >
              <Terminal className="h-4 w-4" />
              {linking ? "Generando código..." : "Generar código de vinculación"}
            </Button>

            {isMock ? (
              <p className="text-sm text-ink-muted">La vinculación está disponible al conectar la API real.</p>
            ) : linkTicket ? (
              <div className="rounded-xl border border-border bg-canvas p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink-muted">
                    Código de un solo uso (8 caracteres)
                  </span>
                  <span className="text-xs text-ink-subtle">
                    Caduca a las {new Date(linkTicket.expiresAt).toLocaleTimeString("es")}
                  </span>
                </div>

                <p
                  aria-label="Código de vinculación"
                  className="font-mono text-3xl font-semibold tracking-[0.22em] text-ink"
                >
                  {linkTicket.code}
                </p>

                {linkCommand ? <div className="space-y-2 pt-2 border-t border-border">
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
                </div> : <p className="text-sm text-error">No se pudo generar un comando válido para esta API.</p>}
              </div>
            ) : (
              <div className="rounded-xl border border-border bg-muted/45 p-4 text-xs text-ink-muted space-y-1.5">
                <p className="font-medium text-ink">¿Cómo funciona?</p>
                <p>
                  Al pulsar el botón generamos un código temporal de 8 caracteres. Después ejecutas{" "}
                  <code className="font-mono text-ink">pnpm --filter @mos/cli start link --code CÓDIGO</code> en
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
                disabled={devicesLoading || revokingId !== null}
                onClick={() => void loadDevices(businessId)}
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
            ) : devices.length === 0 && !devicesErr ? (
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
                        disabled={revokingId !== null || devicesLoading || isMock}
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

    </div>
  );
}
