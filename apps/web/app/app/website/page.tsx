"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Hammer,
  Terminal,
} from "lucide-react";
import { toast } from "sonner";
import {
  BuildWebsiteBody,
  type Business,
  type IntegrationSummary,
  type LatestWebsiteBuild,
  type UmamiWebsiteConfig,
} from "@mos/schemas";
import { PageBody } from "@/components/workspace/page-layout";
import {
  PAGE_TAB_PARAM,
  PageSubnav,
  PageSubview,
  usePageTabs,
  type PageTabList,
  type PageTabs,
} from "@/components/workspace/page-subnav";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { MissingProfileNotice, useProfileGate } from "@/components/workspace/missing-profile-notice";
import {
  EmptyStateCard,
  EntityStatusBadge,
  ErrorBanner,
  InfoBanner,
  LoadingSkeleton,
  PageHeader,
  ToneBadge,
} from "@/components/studio/ui-primitives";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { isExpired } from "@/lib/signed-media";
import { api } from "@/lib/api";
import { formatBytes, formatDateShort } from "@/lib/utils";

const WEBSITE_TABS = [
  { id: "build", label: "Compilación", icon: Hammer },
  { id: "umami", label: "Analítica web", icon: BarChart3 },
] as const satisfies PageTabList<string>;

type WebsiteTab = (typeof WEBSITE_TABS)[number]["id"];

function isRunning(build: LatestWebsiteBuild | undefined) {
  return build?.status === "queued" || build?.status === "processing" || build?.status === "analyzing";
}

const nativeSelectClass =
  "flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm text-foreground shadow-2xs transition-[border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const LOCALE_LABELS: Record<string, string> = {
  es: "Español",
  it: "Italiano",
  en: "Inglés",
};

const THEME_LABELS: Record<string, string> = {
  artisan: "Artesanal",
  modern: "Moderno",
  bold: "Expresivo",
};

interface InUseMediaSummary {
  piecesInUse: number;
  usableAssets: number;
  loaded: boolean;
}

function UmamiAnalyticsSection({
  businessId,
  initialUmami,
  defaultDomain,
  isMock,
  onStatusChange,
  onSaved,
}: {
  businessId: string;
  initialUmami?: UmamiWebsiteConfig;
  defaultDomain?: string;
  isMock: boolean;
  onStatusChange: (umami: UmamiWebsiteConfig) => void;
  onSaved: () => void;
}) {
  const [enabled, setEnabled] = useState(Boolean(initialUmami?.enabled));
  const [mode, setMode] = useState<"cloud" | "self_hosted">(initialUmami?.mode ?? "cloud");
  const [websiteId, setWebsiteId] = useState(initialUmami?.websiteId ?? "");
  const [domain, setDomain] = useState(
    initialUmami?.domain ??
      defaultDomain?.replace(/^https?:\/\//i, "").replace(/\/.*$/, "") ??
      "",
  );
  const [apiKey, setApiKey] = useState("");
  const [apiBaseUrl, setApiBaseUrl] = useState(
    initialUmami?.mode === "self_hosted" ? initialUmami.apiBaseUrl ?? "" : "",
  );
  const [selfAuthMode, setSelfAuthMode] = useState<"token" | "credentials">("token");
  const [token, setToken] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [createWebsite, setCreateWebsite] = useState(false);
  const [hasServerCreds, setHasServerCreds] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [statusMessage, setStatusMessage] = useState<string>();

  useEffect(() => {
    if (typeof api.listIntegrations !== "function") return;
    let active = true;
    void api
      .listIntegrations(businessId)
      .then((list: IntegrationSummary[]) => {
        if (!active) return;
        const umamiInt = list.find((item) => item.provider === "umami");
        if (!umamiInt) return;
        setHasServerCreds(umamiInt.hasCredentials);
        if (umamiInt.websiteId && !websiteId) setWebsiteId(umamiInt.websiteId);
        if (umamiInt.domain && !domain) setDomain(umamiInt.domain);
        const resolvedMode = umamiInt.mode === "umami_self_hosted" ? "self_hosted" : "cloud";
        if (resolvedMode === "self_hosted") {
          setMode("self_hosted");
          if (umamiInt.apiBaseUrl && !apiBaseUrl) setApiBaseUrl(umamiInt.apiBaseUrl);
        }
        if (umamiInt.status === "connected") {
          setEnabled(true);
          onStatusChange({
            enabled: true,
            mode: resolvedMode,
            websiteId: umamiInt.websiteId,
            apiBaseUrl: umamiInt.apiBaseUrl,
            scriptUrl: umamiInt.scriptUrl,
            domain: umamiInt.domain,
          });
        }
      })
      .catch(() => {
        // Non-blocking: fall back to business.website.umami
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);

  const resolvedScriptUrl =
    mode === "cloud"
      ? "https://cloud.umami.is/script.js"
      : apiBaseUrl.trim()
        ? `${apiBaseUrl.trim().replace(/\/+$/, "").replace(/\/api$/i, "")}/script.js`
        : "https://tu-umami.dominio.com/script.js";

  const previewWebsiteId = websiteId.trim() || "<website-id-uuid>";
  const snippetPreview = `<script defer src="${resolvedScriptUrl}" data-website-id="${previewWebsiteId}"></script>`;

  async function handleSaveUmami(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setError(undefined);
    setStatusMessage(undefined);

    const trimmedId = websiteId.trim();
    if (enabled && trimmedId && !UUID_RE.test(trimmedId)) {
      setError(
        "El ID del sitio de Umami debe tener formato UUID (por ejemplo, 11111111-1111-4111-8111-111111111111).",
      );
      return;
    }
    if (enabled && !trimmedId && !createWebsite) {
      setError("Pega tu ID del sitio de Umami o marca «Crear sitio automáticamente vía API».");
      return;
    }
    if (enabled && mode === "self_hosted" && !apiBaseUrl.trim()) {
      setError("Indica la URL de tu instancia autoalojada de Umami (por ejemplo, https://umami.tudominio.com).");
      return;
    }
    if (enabled && createWebsite && !domain.trim()) {
      setError("Indica el dominio del sitio para poder crearlo automáticamente en Umami.");
      return;
    }

    setSaving(true);
    try {
      const response = await api.saveUmamiConfig(businessId, {
        enabled,
        mode,
        websiteId: trimmedId || undefined,
        apiKey: mode === "cloud" && apiKey.trim() ? apiKey.trim() : undefined,
        apiBaseUrl: mode === "self_hosted" && apiBaseUrl.trim() ? apiBaseUrl.trim() : undefined,
        token: mode === "self_hosted" && selfAuthMode === "token" && token.trim() ? token.trim() : undefined,
        username:
          mode === "self_hosted" && selfAuthMode === "credentials" && username.trim()
            ? username.trim()
            : undefined,
        password:
          mode === "self_hosted" && selfAuthMode === "credentials" && password
            ? password
            : undefined,
        domain: domain.trim() || undefined,
        createWebsite: enabled && createWebsite && !trimmedId,
        rebuild: true,
      });

      if (response.umami.websiteId) setWebsiteId(response.umami.websiteId);
      setHasServerCreds(response.integration.hasCredentials);
      setApiKey("");
      setToken("");
      setPassword("");
      setStatusMessage(response.message);
      onStatusChange(response.umami);
      toast.success(response.message);
      onSaved();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo guardar la configuración de Umami.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-secondary/35 px-4 py-3">
        <div className="flex flex-col gap-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-foreground">Analítica web (Umami)</span>
            {isMock ? <ToneBadge tone="warning">Ejemplo</ToneBadge> : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Registra las visitas al sitio Astro sin cookies mediante un script diferido.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Label htmlFor="umami-enabled-switch" className="text-xs text-muted-foreground cursor-pointer">
            Seguimiento Umami
          </Label>
          <Switch
            id="umami-enabled-switch"
            aria-label="Activar analítica web con Umami"
            checked={enabled}
            onCheckedChange={(checked) => {
              setEnabled(checked);
              setError(undefined);
              setStatusMessage(undefined);
            }}
          />
        </div>
      </div>

      <form onSubmit={handleSaveUmami} noValidate className="flex flex-col gap-5">
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel>Modalidad gratuita de Umami</FieldLabel>
            <ToggleGroup
              type="single"
              variant="outline"
              spacing={2}
              value={mode}
              aria-label="Modalidad gratuita de Umami"
              onValueChange={(val) => {
                if (val === "cloud" || val === "self_hosted") {
                  setMode(val);
                  setError(undefined);
                }
              }}
              className="grid w-full grid-cols-1 items-stretch gap-2 sm:grid-cols-2"
            >
              <ToggleGroupItem
                value="cloud"
                className="h-auto w-full flex-col items-start justify-start gap-0.5 whitespace-normal rounded-lg border border-input px-3.5 py-2.5 text-left data-[state=on]:border-primary data-[state=on]:bg-primary-soft/70 data-[state=on]:text-foreground"
              >
                <span className="text-sm font-medium leading-snug">Opción A · Umami Cloud (Hobby gratis)</span>
                <span className="text-xs font-normal text-muted-foreground leading-snug">
                  Hasta 100.000 eventos/mes · cabecera <code translate="no" className="font-mono">x-umami-api-key</code>
                </span>
              </ToggleGroupItem>
              <ToggleGroupItem
                value="self_hosted"
                className="h-auto w-full flex-col items-start justify-start gap-0.5 whitespace-normal rounded-lg border border-input px-3.5 py-2.5 text-left data-[state=on]:border-primary data-[state=on]:bg-primary-soft/70 data-[state=on]:text-foreground"
              >
                <span className="text-sm font-medium leading-snug">Opción B · Umami autoalojado</span>
                <span className="text-xs font-normal text-muted-foreground leading-snug">
                  Instancia propia de código abierto · URL + token o acceso
                </span>
              </ToggleGroupItem>
            </ToggleGroup>
          </Field>

          {mode === "cloud" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="umami-cloud-key">
                  Clave de API de Umami Cloud{" "}
                  {hasServerCreds ? (
                    <span className="font-normal text-success">(guardada)</span>
                  ) : null}
                </FieldLabel>
                <Input
                  id="umami-cloud-key"
                  name="umamiApiKey"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={hasServerCreds ? "Conservar clave guardada" : "Pega tu clave de cloud.umami.is"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="h-9 font-mono text-xs"
                />
                <FieldDescription className="text-xs">
                  Base <code translate="no" className="font-mono">https://api.umami.is/v1</code> (50 llamadas/15 s).{" "}
                  <a
                    href="https://umami.is/docs/cloud/api-key"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 text-primary underline underline-offset-4"
                  >
                    Documentación oficial
                    <ExternalLink aria-hidden="true" className="size-3" />
                  </a>
                </FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="umami-website-id">
                  ID del sitio (UUID){" "}
                  <span className="font-normal text-muted-foreground">
                    {createWebsite ? "(se creará vía API)" : "(obligatorio al activar)"}
                  </span>
                </FieldLabel>
                <Input
                  id="umami-website-id"
                  name="umamiWebsiteId"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="11111111-1111-4111-8111-111111111111"
                  value={websiteId}
                  disabled={createWebsite && !websiteId}
                  onChange={(e) => setWebsiteId(e.target.value)}
                  className="h-9 font-mono text-xs"
                />
              </Field>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="umami-self-url">URL de tu instancia Umami</FieldLabel>
                  <Input
                    id="umami-self-url"
                    name="umamiBaseUrl"
                    type="url"
                    autoComplete="url"
                    spellCheck={false}
                    placeholder="https://umami.tudominio.com"
                    value={apiBaseUrl}
                    onChange={(e) => setApiBaseUrl(e.target.value)}
                    className="h-9 font-mono text-xs"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="umami-self-id">ID del sitio (UUID)</FieldLabel>
                  <Input
                    id="umami-self-id"
                    name="umamiWebsiteId"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="11111111-1111-4111-8111-111111111111"
                    value={websiteId}
                    disabled={createWebsite && !websiteId}
                    onChange={(e) => setWebsiteId(e.target.value)}
                    className="h-9 font-mono text-xs"
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel>Método de autenticación del servidor</FieldLabel>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  value={selfAuthMode}
                  onValueChange={(v) => {
                    if (v === "token" || v === "credentials") setSelfAuthMode(v);
                  }}
                  className="w-fit"
                >
                  <ToggleGroupItem value="token" className="h-8 px-3 text-xs">
                    Token Bearer
                  </ToggleGroupItem>
                  <ToggleGroupItem value="credentials" className="h-8 px-3 text-xs">
                    Usuario y contraseña
                  </ToggleGroupItem>
                </ToggleGroup>
              </Field>

              {selfAuthMode === "token" ? (
                <Field>
                  <FieldLabel htmlFor="umami-self-token">
                    Token de acceso{" "}
                    {hasServerCreds ? (
                      <span className="font-normal text-success">(guardado en servidor)</span>
                    ) : null}
                  </FieldLabel>
                  <Input
                    id="umami-self-token"
                    name="umamiToken"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={hasServerCreds ? "••••••••••••••••" : "Token Bearer de tu servidor Umami"}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    className="h-9 font-mono text-xs"
                  />
                </Field>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="umami-self-user">Usuario de Umami</FieldLabel>
                    <Input
                      id="umami-self-user"
                      name="umamiUsername"
                      autoComplete="username"
                      spellCheck={false}
                      placeholder="admin"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="h-9"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="umami-self-pass">Contraseña</FieldLabel>
                    <Input
                      id="umami-self-pass"
                      name="umamiPassword"
                      type="password"
                      autoComplete="current-password"
                      placeholder="Se intercambia por un token y no se guarda"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-9"
                    />
                  </Field>
                </div>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 items-end">
            <Field>
              <FieldLabel htmlFor="umami-domain">Dominio del sitio</FieldLabel>
              <Input
                id="umami-domain"
                name="umamiDomain"
                autoComplete="off"
                spellCheck={false}
                placeholder="tudominio.com"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </Field>
            <div className="flex items-start gap-2.5 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
              <Checkbox
                id="umami-create-site"
                checked={createWebsite}
                onCheckedChange={(checked) => setCreateWebsite(checked === true)}
                className="mt-0.5"
              />
              <Label htmlFor="umami-create-site" className="cursor-pointer text-xs font-normal leading-snug">
                Crear sitio automáticamente vía API si no indico ID del sitio
              </Label>
            </div>
          </div>
        </FieldGroup>

        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            {enabled
              ? "Etiqueta inyectada en <head> al compilar el sitio Astro:"
              : "Estado en el sitio compilado: desactivado (no se inyecta ningún script)."}
          </p>
          {enabled ? (
            <div
              tabIndex={0}
              role="region"
              aria-label="Etiqueta de seguimiento Umami"
              className="rounded-lg border border-code-border bg-code px-3 py-2.5 text-primary-foreground overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <code translate="no" className="block font-mono text-xs break-all whitespace-normal">
                {snippetPreview}
              </code>
            </div>
          ) : null}
        </div>

        {error ? (
          <Alert variant="destructive" role="alert" className="border-destructive/30 bg-destructive-soft/70 py-2.5">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs text-destructive">{error}</AlertDescription>
          </Alert>
        ) : null}

        {statusMessage ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft px-3 py-2.5 text-xs text-foreground"
          >
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success" />
            <span>{statusMessage}</span>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? <Spinner aria-hidden="true" data-icon="inline-start" /> : null}
            {saving
              ? "Guardando y recompilando…"
              : enabled
                ? "Guardar Umami y recompilar sitio"
                : "Guardar estado desactivado y recompilar"}
          </Button>
          {enabled ? (
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/analytics?tab=web">Ver analítica web</Link>
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  );
}

function WebsiteBuilds({
  nav,
  businessId,
  business,
  initialUmami,
  defaultDomain,
  isMock,
}: {
  nav: PageTabs<WebsiteTab>;
  businessId: string;
  business?: Business;
  initialUmami?: UmamiWebsiteConfig;
  defaultDomain?: string;
  isMock: boolean;
}) {
  const { refreshAll } = useWorkspace();
  const profileGate = useProfileGate("generate-website", businessId);
  const [build, setBuild] = useState<LatestWebsiteBuild>();
  const [refresh, setRefresh] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [umamiState, setUmamiState] = useState<UmamiWebsiteConfig | undefined>(initialUmami);
  const [pendingBuild, setPendingBuild] = useState<BuildWebsiteBody | null>(null);
  const [mediaSummary, setMediaSummary] = useState<InUseMediaSummary>({
    piecesInUse: 0,
    usableAssets: 0,
    loaded: false,
  });

  const mounted = useRef(false);
  const umamiAnchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (nav.active !== "umami" || window.location.hash !== "#umami") return;
    const frame = requestAnimationFrame(() => umamiAnchor.current?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [nav.active]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const submission = useRef<{ key: string; settings: string } | null>(null);

  // Read-only status poll of existing build (never triggers a new generation automatically).
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function readBuild() {
      try {
        const latest = await api.latestWebsiteBuild(businessId);
        if (disposed) return;
        setBuild(latest);
        setLoadError(false);
        if (!isRunning(latest)) return;
      } catch {
        if (disposed) return;
        setLoadError(true);
      }
      timer = setTimeout(() => void readBuild(), 4000);
    }
    void readBuild();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [businessId, refresh]);

  // Read-only count of pieces with a version in use and usable media for the confirmation dialog summary.
  useEffect(() => {
    if (
      typeof api.listAssets !== "function" ||
      typeof api.listCampaigns !== "function" ||
      typeof api.getCampaign !== "function"
    ) {
      return;
    }
    let active = true;
    void Promise.all([
      api.listAssets(businessId).catch(() => []),
      api
        .listCampaigns(businessId)
        .then((campaigns) => Promise.all(campaigns.map((c) => api.getCampaign(c.id).catch(() => null))))
        .catch(() => []),
    ]).then(([assets, campaigns]) => {
      if (!active) return;
      const usableAssets = assets.filter((a) => a.analysis?.quality !== "unusable").length;
      const contents = campaigns.flatMap((c) => c?.contents ?? []);
      const piecesInUse = contents.filter((c) => c.inUseRevisionId).length;
      setMediaSummary({ piecesInUse, usableAssets, loaded: true });
    });
    return () => {
      active = false;
    };
  }, [businessId]);

  function requestGeneration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || isRunning(build)) return;
    const values = new FormData(event.currentTarget);
    const parsed = BuildWebsiteBody.safeParse({
      siteUrl: String(values.get("siteUrl") ?? "").trim() || undefined,
      locale: values.get("locale") || undefined,
      themeVariant: values.get("themeVariant") || undefined,
    });
    if (!parsed.success) {
      setActionError("Introduce una dirección web que empiece por https:// o http://.");
      return;
    }
    setActionError(undefined);
    setPendingBuild(parsed.data);
  }

  async function confirmGeneration() {
    if (!pendingBuild || submitting || isRunning(build)) return;
    const payload = pendingBuild;
    if (isMock) {
      setPendingBuild(null);
      toast.info("En modo demostración la compilación real se ejecuta al conectar la API y el equipo local.");
      return;
    }

    const settings = JSON.stringify(payload);
    if (submission.current?.settings !== settings) {
      submission.current = { key: crypto.randomUUID(), settings };
    }
    setActionError(undefined);
    setSubmitting(true);
    try {
      const queued = await api.buildWebsite(businessId, payload, submission.current.key);
      submission.current = null;
      setPendingBuild(null);
      setBuild({ ...queued, progress: 0 });
      setRefresh((value) => value + 1);
      toast.success("Compilación del sitio web enviada a cola");
    } catch (error) {
      setPendingBuild(null);
      setActionError(
        error instanceof Error ? error.message : "No se pudo solicitar la compilación.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function download() {
    if (!build || downloading) return;
    setActionError(undefined);
    setDownloading(true);
    try {
      const latest = await api.latestWebsiteBuild(businessId);
      if (!mounted.current) return;
      if (latest?.jobId !== build.jobId || latest.status !== "completed") {
        setRefresh((value) => value + 1);
        setActionError(
          "La compilación más reciente ha cambiado. Revisa su estado antes de descargarla.",
        );
        return;
      }
      if (latest.result?.zipLocation !== "remote") {
        setActionError("El ZIP está disponible en el equipo que generó el sitio.");
        return;
      }
      const zip = await api.websiteZipUrl(businessId, latest.jobId);
      if (!mounted.current) return;
      if (zip.location !== "remote") {
        setActionError(
          "El ZIP remoto no está disponible. Comprueba el archivo en el equipo que generó el sitio.",
        );
        return;
      }
      if (isExpired(zip.expiresAt)) {
        setActionError("El enlace de descarga ha caducado. Vuelve a intentarlo.");
        return;
      }
      window.location.assign(zip.url);
    } catch {
      setActionError("No se pudo obtener el enlace de descarga. Vuelve a intentarlo.");
    } finally {
      setDownloading(false);
    }
  }

  const running = isRunning(build);
  const progress = Math.round((build?.progress ?? 0) * 100);
  const previewCmd = build?.result
    ? `pnpm --filter @mos/website cli preview "<espacio de trabajo>/${build.result.distDir}"`
    : null;

  const handleCopyPreview = async () => {
    if (!previewCmd) return;
    try {
      await navigator.clipboard.writeText(previewCmd);
      setCopiedCmd(true);
      toast.success("Comando copiado");
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      toast.error("No se pudo copiar el comando.");
    }
  };

  const resolvedPages = build?.result?.pages.length
    ? build.result.pages.join(", ")
    : "/ (inicio, oferta, galería y contacto)";
  const resolvedLocale = pendingBuild?.locale
    ? LOCALE_LABELS[pendingBuild.locale] ?? pendingBuild.locale
    : business?.languages?.content
      ? `Según el perfil (${business.languages.content.toUpperCase()})`
      : "Según el perfil";
  const resolvedTheme = pendingBuild?.themeVariant
    ? THEME_LABELS[pendingBuild.themeVariant] ?? pendingBuild.themeVariant
    : "Según la marca";
  const umamiEnabled = Boolean(umamiState?.enabled);
  const resolvedUmamiSummary = umamiEnabled
    ? `Incluida (${umamiState?.mode === "self_hosted" ? "Umami autoalojado" : "Umami Cloud"}${umamiState?.domain ? ` · ${umamiState.domain}` : ""})`
    : "No incluida (desactivada)";

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {isMock ? (
        <InfoBanner
          tone="warning"
          title="Modo demostración (Ejemplo)"
          description="Puedes probar el resumen de generación y configurar Umami aquí; para compilar el sitio Astro real conecta la API y tu equipo vinculado."
          action={
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/settings">Ver configuración</Link>
            </Button>
          }
        />
      ) : null}

      <PageSubview nav={nav} id="build" className="workspace-view-enter">
        <div id="generar-sitio" className="rounded-xl border border-border bg-card text-card-foreground shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <Globe aria-hidden="true" className="size-4 shrink-0 text-primary" />
                Generar sitio
              </h2>
              <p className="text-xs font-normal text-muted-foreground">
                Configura el idioma, estilo visual y lanza la compilación Astro con confirmación previa.
              </p>
            </div>
            {build ? <EntityStatusBadge domain="job" status={build.status} /> : null}
          </div>
          <div className="flex flex-col gap-4 border-t border-border px-5 pb-5 pt-4 text-sm">
            <form onSubmit={requestGeneration} className="flex flex-col gap-3.5">
              <fieldset
                disabled={submitting || running}
                className="grid gap-4 sm:grid-cols-2 disabled:opacity-65"
              >
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="website-locale">Idioma del sitio</Label>
                  <select id="website-locale" name="locale" className={nativeSelectClass}>
                    <option value="">Según el perfil</option>
                    <option value="es">Español</option>
                    <option value="it">Italiano</option>
                    <option value="en">Inglés</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="website-theme">Estilo visual</Label>
                  <select id="website-theme" name="themeVariant" className={nativeSelectClass}>
                    <option value="">Según la marca</option>
                    <option value="artisan">Artesanal</option>
                    <option value="modern">Moderno</option>
                    <option value="bold">Expresivo</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <Label htmlFor="website-url">
                    Dirección pública prevista{" "}
                    <span className="font-normal text-muted-foreground">(opcional)</span>
                  </Label>
                  <Input
                    id="website-url"
                    name="siteUrl"
                    type="url"
                    autoComplete="url"
                    spellCheck={false}
                    placeholder="https://tudominio.com…"
                    className="h-9"
                  />
                </div>
              </fieldset>

              {actionError ? (
                <Alert variant="destructive" role="alert" className="border-destructive/30 bg-destructive/5 py-2.5">
                  <AlertCircle aria-hidden="true" />
                  <AlertDescription className="text-xs text-destructive">
                    {actionError}
                  </AlertDescription>
                </Alert>
              ) : null}

              <div className="flex flex-wrap items-center gap-2.5">
                <Button type="submit" size="sm" disabled={submitting || running || build === undefined}>
                  {submitting ? "Enviando…" : running ? "Generación en curso" : "Generar sitio web"}
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <Link href="/app/settings">Gestionar equipo vinculado</Link>
                </Button>
              </div>
            </form>

            <Separator />

            <div className="flex flex-col gap-4 text-sm">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-sans text-sm font-semibold text-foreground">Última compilación</h3>
                {build ? <EntityStatusBadge domain="job" status={build.status} /> : null}
              </div>

              {loadError ? (
                <ErrorBanner
                  message="No se pudo consultar la compilación."
                  onRetry={() => setRefresh((value) => value + 1)}
                  retryLabel="Actualizar"
                />
              ) : build === undefined ? (
                <div className="flex flex-col gap-2">
                  <p role="status" className="text-xs text-muted-foreground">
                    Consultando la compilación…
                  </p>
                  <LoadingSkeleton rows={1} />
                </div>
              ) : build === null ? (
                <p className="text-sm text-muted-foreground">
                  Este negocio todavía no tiene un sitio generado.
                </p>
              ) : null}

              {running ? (
                <div className="flex flex-col gap-2">
                  <div className="flex justify-between gap-3 text-xs" role="status">
                    <span className="text-foreground">
                      {build?.progressLabel ?? "Esperando al equipo vinculado"}
                    </span>
                    <span className="font-mono tabular-nums text-muted-foreground">
                      {progress} %
                    </span>
                  </div>
                  <Progress aria-label="Progreso de compilación" value={progress} className="h-2" />
                </div>
              ) : null}

              {build?.error ? (
                <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2.5">
                  <AlertCircle aria-hidden="true" />
                  <AlertDescription className="text-xs text-destructive">
                    {build.error.message}
                  </AlertDescription>
                </Alert>
              ) : null}

              {build?.result ? (
                <>
                  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div className="rounded-lg border border-border bg-secondary/40 p-3 flex flex-col gap-0.5">
                      <dt className="text-xs text-muted-foreground">Páginas</dt>
                      <dd className="font-mono text-lg font-semibold tabular-nums text-foreground">
                        {build.result.pages.length}
                      </dd>
                    </div>
                    <div className="rounded-lg border border-border bg-secondary/40 p-3 flex flex-col gap-0.5">
                      <dt className="text-xs text-muted-foreground">Tamaño del sitio</dt>
                      <dd className="font-mono text-lg font-semibold tabular-nums text-foreground">
                        {formatBytes(build.result.sizeBytes)}
                      </dd>
                    </div>
                    <div className="rounded-lg border border-border bg-secondary/40 p-3 flex flex-col gap-0.5 col-span-2 sm:col-span-1">
                      <dt className="text-xs text-muted-foreground">Compilado</dt>
                      <dd className="font-mono text-sm font-medium tabular-nums text-foreground pt-1">
                        {formatDateShort(build.result.builtAt)}
                      </dd>
                    </div>
                  </dl>

                  <p className="text-xs text-muted-foreground">
                    El ZIP incluye el proyecto Astro editable y el sitio compilado en{" "}
                    <code translate="no" className="font-mono text-foreground">
                      dist/
                    </code>
                    .
                  </p>

                  {build.result.warnings.length > 0 ? (
                    <ul className="list-disc flex flex-col gap-1 pl-5 text-xs text-muted-foreground">
                      {build.result.warnings.map((warning, index) => (
                        <li key={index}>{warning}</li>
                      ))}
                    </ul>
                  ) : null}

                  {build.result.zipLocation === "remote" ? (
                    <div>
                      <Button type="button" size="sm" onClick={() => void download()} disabled={downloading}>
                        <Download aria-hidden="true" data-icon="inline-start" />
                        {downloading
                          ? "Preparando enlace…"
                          : `Descargar ZIP · ${formatBytes(build.result.zipSizeBytes)}`}
                      </Button>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      ZIP solo local en{" "}
                      <code translate="no" className="break-all font-mono text-foreground">
                        {build.result.projectDir}
                      </code>
                      .
                    </p>
                  )}

                  <Separator />

                  <div className="flex flex-col gap-2">
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                      <Terminal aria-hidden="true" className="size-3.5" />
                      Para previsualizar en el equipo vinculado, ejecuta desde el repositorio:
                    </p>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-code-border bg-code px-3 py-2 text-code-foreground">
                      <code
                        translate="no"
                        className="block min-w-0 max-w-full overflow-x-auto font-mono text-xs"
                      >
                        {previewCmd}
                      </code>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleCopyPreview()}
                        className="h-7 shrink-0 text-xs"
                      >
                        {copiedCmd ? (
                          <Check aria-hidden="true" data-icon="inline-start" />
                        ) : (
                          <Copy aria-hidden="true" data-icon="inline-start" />
                        )}
                        {copiedCmd ? "Copiado" : "Copiar"}
                      </Button>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </PageSubview>

      <PageSubview nav={nav} id="umami" className="workspace-view-enter">
        {/* The shell's scroll padding already clears the main header. */}
        <div id="umami" ref={umamiAnchor} className="scroll-mt-16 rounded-xl border border-border bg-card text-card-foreground shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <BarChart3 aria-hidden="true" className="size-4 shrink-0 text-primary" />
                Analítica Umami
              </h2>
              <p className="text-xs font-normal text-muted-foreground">
                Conecta Umami Cloud o tu propia instancia autoalojada para medir visitas sin cookies.
              </p>
            </div>
            <ToneBadge tone={umamiEnabled ? "success" : "neutral"} dot>
              {umamiEnabled ? "Activa" : "Desactivada"}
            </ToneBadge>
          </div>
          <div className="border-t border-border px-5 pb-5 pt-4 text-sm">
            <UmamiAnalyticsSection
              businessId={businessId}
              initialUmami={initialUmami}
              defaultDomain={defaultDomain}
              isMock={isMock}
              onStatusChange={setUmamiState}
              onSaved={() => {
                setRefresh((value) => value + 1);
                void refreshAll();
              }}
            />
          </div>
        </div>
      </PageSubview>

      <Dialog
        open={Boolean(pendingBuild)}
        onOpenChange={(open) => {
          if (!open && !submitting) setPendingBuild(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Confirmar generación del sitio</DialogTitle>
            <DialogDescription>
              Revisa qué se incluirá en la compilación Astro antes de enviarla a cola.
            </DialogDescription>
          </DialogHeader>

          <dl className="flex flex-col gap-2.5 rounded-lg border border-border bg-secondary/35 p-4 text-sm">
            {business?.name ? (
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-xs text-muted-foreground">Negocio</dt>
                <dd className="text-right font-medium text-foreground">{business.name}</dd>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-xs text-muted-foreground">Páginas</dt>
              <dd className="text-right font-medium text-foreground">{resolvedPages}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-xs text-muted-foreground">Versiones en uso</dt>
              <dd className="text-right font-medium text-foreground">
                {mediaSummary.loaded
                  ? `${mediaSummary.piecesInUse} ${mediaSummary.piecesInUse === 1 ? "pieza con versión en uso" : "piezas con versión en uso"} · ${mediaSummary.usableAssets} ${mediaSummary.usableAssets === 1 ? "archivo utilizable" : "archivos utilizables"}`
                  : "Versiones en uso del negocio"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-xs text-muted-foreground">Tema</dt>
              <dd className="text-right font-medium text-foreground">{resolvedTheme}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-xs text-muted-foreground">Idioma</dt>
              <dd className="text-right font-medium text-foreground">{resolvedLocale}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-xs text-muted-foreground">Dirección pública</dt>
              <dd className="text-right font-mono text-xs font-medium text-foreground break-all">
                {pendingBuild?.siteUrl || "Sin definir (rutas relativas)"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-xs text-muted-foreground">Analítica Umami</dt>
              <dd className="text-right font-medium text-foreground">{resolvedUmamiSummary}</dd>
            </div>
          </dl>

          <MissingProfileNotice action="generate-website" missing={profileGate.missing} />

          {isMock ? (
            <p className="text-xs text-muted-foreground">
              En modo demostración no se encola una compilación real; conecta la API y tu equipo vinculado para compilar el paquete Astro.
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => setPendingBuild(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={() => void confirmGeneration()}
            >
              {submitting ? <Spinner aria-hidden="true" data-icon="inline-start" /> : null}
              {submitting ? "Enviando…" : profileGate.missing.length > 0 ? "Continuar igual" : "Generar sitio"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function WebsiteStudioPage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={2} />}>
      <WebsiteStudio />
    </Suspense>
  );
}

function WebsiteStudio() {
  const { activeBusinessId, activeBundle, isMock, loading } = useWorkspace();
  const nav = usePageTabs(WEBSITE_TABS);

  // Links that predate the page bar (and the search index) point at #umami:
  // open the Umami view in place, without adding a history entry.
  useEffect(() => {
    const openUmamiFromHash = (event?: HashChangeEvent) => {
      if (window.location.hash !== "#umami") return;
      const url = new URL(window.location.href);
      if (!event && url.searchParams.has(PAGE_TAB_PARAM)) return;
      url.searchParams.set(PAGE_TAB_PARAM, "umami");
      window.history.replaceState(null, "", url);
    };
    openUmamiFromHash();
    window.addEventListener("hashchange", openUmamiFromHash);
    return () => window.removeEventListener("hashchange", openUmamiFromHash);
  }, []);

  return (
    <PageBody className="workspace-view-enter">
      {activeBusinessId ? <PageSubnav nav={nav} label="Secciones del estudio web" /> : null}
      <PageHeader
        icon={Globe}
        title="Estudio web"
        description="Compila una web estática en Astro con la marca, el perfil, las versiones en uso y analítica Umami sin cookies."
      />
      {activeBusinessId ? (
        <WebsiteBuilds
          key={activeBusinessId}
          nav={nav}
          businessId={activeBusinessId}
          business={activeBundle?.business}
          initialUmami={activeBundle?.business.website?.umami}
          defaultDomain={
            activeBundle?.business.website?.siteUrl ??
            activeBundle?.business.socialLinks?.website ??
            activeBundle?.business.contact.website
          }
          isMock={isMock}
        />
      ) : loading ? (
        <LoadingSkeleton rows={2} />
      ) : (
        <EmptyStateCard
          icon={Globe}
          title="Selecciona o crea un negocio"
          description="Selecciona o crea un negocio para abrir el estudio web."
        />
      )}
    </PageBody>
  );
}
