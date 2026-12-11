"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Download, Globe, RefreshCw } from "lucide-react";
import { BuildWebsiteBody, type LatestWebsiteBuild } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { JobStatusBadge } from "@/components/ui/status-badge";
import { isExpired } from "@/lib/signed-media";
import { api } from "@/lib/api";
import { formatBytes, formatDateShort } from "@/lib/utils";

function isRunning(build: LatestWebsiteBuild | undefined) {
  return build?.status === "queued" || build?.status === "processing" || build?.status === "analyzing";
}

function WebsiteBuilds({ businessId }: { businessId: string }) {
  const [build, setBuild] = useState<LatestWebsiteBuild>();
  const [refresh, setRefresh] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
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
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "No se pudo solicitar la compilación.");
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
        setActionError("La compilación más reciente ha cambiado. Revisa su estado antes de descargarla.");
        return;
      }
      if (latest.result?.zipLocation !== "remote") {
        setActionError("El ZIP está disponible en el equipo que generó el sitio.");
        return;
      }
      const zip = await api.websiteZipUrl(businessId, latest.jobId);
      if (!mounted.current) return;
      if (zip.location !== "remote") {
        setActionError("El ZIP remoto no está disponible. Comprueba el archivo en el equipo que generó el sitio.");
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
  const fieldClass = "h-10 w-full rounded-lg border border-border bg-panel px-3 text-sm text-ink";

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Globe aria-hidden="true" className="size-5 text-accent" />
            Generar sitio
          </CardTitle>
          <CardDescription>
            El equipo vinculado compila el sitio en Astro con el perfil, la marca y el material aprobado del negocio.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={generate} className="space-y-4">
            <fieldset disabled={submitting || running} className="grid gap-4 sm:grid-cols-2 disabled:opacity-65">
              <label className="space-y-1.5 text-sm font-medium">
                <span>Idioma del sitio</span>
                <select name="locale" className={fieldClass}>
                  <option value="">Según el perfil</option>
                  <option value="es">Español</option>
                  <option value="it">Italiano</option>
                  <option value="en">Inglés</option>
                </select>
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                <span>Estilo visual</span>
                <select name="themeVariant" className={fieldClass}>
                  <option value="">Según la marca</option>
                  <option value="artisan">Artesanal</option>
                  <option value="modern">Moderno</option>
                  <option value="bold">Expresivo</option>
                </select>
              </label>
              <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
                <span>Dirección pública prevista <span className="font-normal text-ink-muted">(opcional)</span></span>
                <input name="siteUrl" type="url" placeholder="https://tudominio.com" className={fieldClass} />
              </label>
            </fieldset>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={submitting || running || build === undefined}>
                {submitting ? "Enviando…" : running ? "Generación en curso" : "Generar sitio web"}
              </Button>
              <Button variant="outline" asChild>
                <Link href="/app/settings">Gestionar equipo vinculado</Link>
              </Button>
            </div>
            {actionError ? <p role="alert" className="text-sm text-error">{actionError}</p> : null}
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="text-lg">Última compilación</CardTitle>
          {build ? <JobStatusBadge status={build.status} /> : null}
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {loadError ? (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-error">No se pudo consultar la compilación.</p>
              <Button variant="outline" size="sm" onClick={() => setRefresh((value) => value + 1)}>
                <RefreshCw aria-hidden="true" className="size-3.5" /> Actualizar
              </Button>
            </div>
          ) : build === undefined ? (
            <p role="status" className="text-ink-muted">Consultando la compilación…</p>
          ) : build === null ? (
            <p className="text-ink-muted">Este negocio todavía no tiene un sitio generado.</p>
          ) : null}
          {running ? (
            <>
              <div className="flex justify-between gap-3" role="status">
                <span>{build?.progressLabel ?? "Esperando al equipo vinculado"}</span>
                <span>{progress} %</span>
              </div>
              <progress aria-label="Progreso de compilación" max={100} value={progress} className="h-2 w-full accent-accent" />
            </>
          ) : null}
          {build?.error ? <p role="alert" className="text-error">{build.error.message}</p> : null}
          {build?.result ? (
            <>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div><dt className="text-ink-muted">Páginas</dt><dd>{build.result.pages.length}</dd></div>
                <div><dt className="text-ink-muted">Tamaño del sitio</dt><dd>{formatBytes(build.result.sizeBytes)}</dd></div>
                <div><dt className="text-ink-muted">Compilado</dt><dd>{formatDateShort(build.result.builtAt)}</dd></div>
              </dl>
              <p className="text-ink-muted">El ZIP incluye el proyecto Astro editable y el sitio compilado en <code>dist/</code>.</p>
              {build.result.warnings.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5 text-ink-muted">
                  {build.result.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                </ul>
              ) : null}
              {build.result.zipLocation === "remote" ? (
                <Button onClick={() => void download()} disabled={downloading}>
                  <Download aria-hidden="true" className="size-4" />
                  {downloading ? "Preparando enlace…" : `Descargar ZIP · ${formatBytes(build.result.zipSizeBytes)}`}
                </Button>
              ) : (
                <p className="text-ink-muted">ZIP solo local en <code className="break-all">{build.result.projectDir}</code>.</p>
              )}
              <p className="text-ink-muted">
                Para previsualizar en el equipo vinculado, ejecuta desde el repositorio
                <code className="mt-1 block max-w-full overflow-x-auto rounded bg-muted p-2 text-xs">
                  pnpm --filter @mos/website cli preview &quot;&lt;espacio de trabajo&gt;/{build.result.distDir}&quot;
                </code>
              </p>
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
    <div className="max-w-3xl space-y-6">
      <h1 className="font-display text-3xl font-semibold text-ink">Website Studio</h1>
      {isMock ? (
        <p className="text-sm text-ink-muted">Conecta la API y vincula un equipo para generar un sitio real.</p>
      ) : activeBusinessId ? (
        <WebsiteBuilds key={activeBusinessId} businessId={activeBusinessId} />
      ) : (
        <p role="status" className="text-sm text-ink-muted">
          {loading ? "Cargando el negocio…" : "Selecciona o crea un negocio para abrir Website Studio."}
        </p>
      )}
    </div>
  );
}
