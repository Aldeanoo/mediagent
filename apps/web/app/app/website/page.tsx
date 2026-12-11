"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { AlertCircle, Check, Copy, Download, Globe, RefreshCw, Terminal } from "lucide-react";
import { toast } from "sonner";
import { BuildWebsiteBody, type LatestWebsiteBuild } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import {
  EmptyStateCard,
  EntityStatusBadge,
  ErrorBanner,
  InfoBanner,
  LoadingSkeleton,
  PageHeader,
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
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { isExpired } from "@/lib/signed-media";
import { api } from "@/lib/api";
import { formatBytes, formatDateShort } from "@/lib/utils";

function isRunning(build: LatestWebsiteBuild | undefined) {
  return build?.status === "queued" || build?.status === "processing" || build?.status === "analyzing";
}

const nativeSelectClass =
  "flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm text-foreground shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

function WebsiteBuilds({ businessId }: { businessId: string }) {
  const [build, setBuild] = useState<LatestWebsiteBuild>();
  const [refresh, setRefresh] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const submission = useRef<{ key: string; settings: string } | null>(null);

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

  async function generate(event: FormEvent<HTMLFormElement>) {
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

    const settings = JSON.stringify(parsed.data);
    if (submission.current?.settings !== settings) {
      submission.current = { key: crypto.randomUUID(), settings };
    }
    setActionError(undefined);
    setSubmitting(true);
    try {
      const queued = await api.buildWebsite(businessId, parsed.data, submission.current.key);
      submission.current = null;
      setBuild({ ...queued, progress: 0 });
      setRefresh((value) => value + 1);
      toast.success("Compilación del sitio web enviada a cola");
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "No se pudo solicitar la compilación."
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
          "La compilación más reciente ha cambiado. Revisa su estado antes de descargarla."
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
          "El ZIP remoto no está disponible. Comprueba el archivo en el equipo que generó el sitio."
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

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="font-sans text-base font-semibold flex items-center gap-2">
            <Globe aria-hidden="true" className="size-4 text-primary" />
            Generar sitio
          </CardTitle>
          <CardDescription>
            El equipo vinculado compila el sitio en Astro con el perfil, la marca y el material aprobado del negocio.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={generate} className="flex flex-col gap-4">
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
              <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2.5">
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="font-sans text-base font-semibold">Última compilación</CardTitle>
          {build ? <EntityStatusBadge domain="job" status={build.status} /> : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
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
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-foreground px-3 py-2 text-background">
                  <code
                    translate="no"
                    className="block max-w-full overflow-x-auto font-mono text-xs"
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
        </CardContent>
      </Card>
    </div>
  );
}

export default function WebsiteStudioPage() {
  const { activeBusinessId, isMock, loading } = useWorkspace();

  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      <PageHeader
        title="Website Studio"
        description="Compila una web estática en Astro con la marca, el perfil y las piezas aprobadas de tu negocio."
      />
      {isMock ? (
        <InfoBanner
          title="Compilación web disponible con la API real"
          description="Conecta la API y vincula un equipo para generar un sitio real."
          action={
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/settings">Ver configuración</Link>
            </Button>
          }
        />
      ) : activeBusinessId ? (
        <WebsiteBuilds key={activeBusinessId} businessId={activeBusinessId} />
      ) : loading ? (
        <LoadingSkeleton rows={2} />
      ) : (
        <EmptyStateCard
          icon={Globe}
          title="Selecciona o crea un negocio"
          description="Selecciona o crea un negocio para abrir Website Studio."
        />
      )}
    </div>
  );
}
