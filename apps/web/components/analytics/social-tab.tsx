"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ExternalLink,
  FileUp,
  Link2,
  Pencil,
  Plug,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import {
  formatSocialLinkDisplay,
  type AnalyticsProviderId,
  type Business,
  type CsvImportProvider,
  type IntegrationStatus,
  type IntegrationSummary,
  type PeriodMetric,
  type SocialAnalyticsResponse,
  type SocialLinkKey,
} from "@mos/schemas";
import { EmptyStateCard, ToneBadge } from "@/components/studio/ui-primitives";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { PlatformBreakdownChart, SocialTrendChart } from "./charts";
import { numberLabel } from "./report-format";
import { EditSocialLinksDialog, ImportCsvDialog } from "./social-dialogs";

interface NetworkRowConfig {
  linkKey: SocialLinkKey;
  provider?: AnalyticsProviderId;
  label: string;
  canConnect: boolean;
  csvProvider?: CsvImportProvider;
}

const NETWORK_ROWS: NetworkRowConfig[] = [
  { linkKey: "instagram", provider: "instagram", label: "Instagram", canConnect: true, csvProvider: "instagram" },
  { linkKey: "tiktok", provider: "tiktok", label: "TikTok", canConnect: true, csvProvider: "tiktok" },
  { linkKey: "youtube", provider: "youtube", label: "YouTube", canConnect: true, csvProvider: "youtube" },
  { linkKey: "facebook", provider: "facebook", label: "Facebook", canConnect: true, csvProvider: "facebook" },
  { linkKey: "googleBusiness", provider: "google_business", label: "Perfil de Empresa en Google", canConnect: false },
  { linkKey: "x", provider: "x", label: "X (Twitter)", canConnect: false },
  { linkKey: "linkedin", provider: "linkedin", label: "LinkedIn", canConnect: false },
  { linkKey: "website", label: "Sitio web", canConnect: false },
];

const STATUS_META: Record<
  IntegrationStatus,
  { label: string; tone: "success" | "warning" | "neutral" | "destructive" }
> = {
  connected: { label: "Conectada", tone: "success" },
  public_only: { label: "Solo pública", tone: "warning" },
  not_configured: { label: "Falta configurar", tone: "neutral" },
  disconnected: { label: "Sin conectar", tone: "neutral" },
  error: { label: "Con error", tone: "destructive" },
};

const PROVIDER_LABELS: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  google_business: "Google Business",
  x: "X",
  linkedin: "LinkedIn",
};

function DeltaPill({ metric }: { metric: PeriodMetric }) {
  if (metric.deltaPct === null) {
    return <span className="text-[11px] text-muted-foreground">Sin periodo previo</span>;
  }
  const positive = metric.deltaPct > 0;
  const negative = metric.deltaPct < 0;
  return (
    <span
      className={
        positive
          ? "font-mono text-[11px] font-medium tabular-nums text-success"
          : negative
            ? "font-mono text-[11px] font-medium tabular-nums text-destructive"
            : "font-mono text-[11px] tabular-nums text-muted-foreground"
      }
    >
      {positive ? `+${metric.deltaPct}%` : `${metric.deltaPct}%`} frente al periodo anterior
    </span>
  );
}

function shortDate(iso?: string): string {
  if (!iso) return "—";
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return "—";
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(parsed));
}

export function SocialAnalyticsTab({
  business,
  social,
  isMock,
  onReload,
  onBusinessUpdated,
}: {
  business: Business;
  social: SocialAnalyticsResponse;
  isMock: boolean;
  onReload: () => void;
  onBusinessUpdated: (updated: Business) => void;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvProvider, setCsvProvider] = useState<CsvImportProvider>("instagram");
  const [connectingProvider, setConnectingProvider] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  useEffect(() => {
    const anchor = window.location.hash.slice(1);
    if (anchor.startsWith("red-")) document.getElementById(anchor)?.scrollIntoView();
  }, []);

  const byProvider = new Map<string, IntegrationSummary>(
    social.integrations.map((item) => [item.provider, item])
  );
  const links = business.socialLinks ?? social.socialLinks ?? {};

  async function handleConnect(provider: AnalyticsProviderId) {
    if (connectingProvider) return;
    setConnectingProvider(provider);
    setNotice(null);
    try {
      const res = await api.connectIntegration(business.id, provider, {});
      if (res.authUrl) {
        window.location.assign(res.authUrl);
        return;
      }
      if (res.status === "not_configured") {
        setNotice({ tone: "info", text: res.message });
      } else {
        toast.success(res.message);
        onReload();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudo iniciar la conexión.";
      setNotice({ tone: "error", text: msg });
    } finally {
      setConnectingProvider(null);
    }
  }

  async function handleSync() {
    if (syncing) return;
    setSyncing(true);
    setNotice(null);
    try {
      const res = await api.syncAnalytics(business.id, {});
      const totalPosts = res.results.reduce((sum, item) => sum + item.importedPosts, 0);
      toast.success(
        res.results.length > 0
          ? `Sincronización completada (${totalPosts} publicaciones actualizadas)`
          : "Sin integraciones API activas para sincronizar; puedes importar un CSV nativo"
      );
      onReload();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudieron actualizar las estadísticas.";
      setNotice({ tone: "error", text: msg });
    } finally {
      setSyncing(false);
    }
  }

  const hasSocialData = social.daily.length > 0 || social.topPosts.length > 0;

  return (
    <div className="flex flex-col gap-6">
      {/* Conecta tus redes */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="font-sans text-base font-semibold">Conecta tus redes</CardTitle>
              {isMock || social.isExample ? <ToneBadge tone="warning">Ejemplo</ToneBadge> : null}
            </div>
            <CardDescription>
              Enlaces del negocio y estado de conexión gratuito (API pública, OAuth o importación CSV nativa).
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button type="button" variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil aria-hidden="true" data-icon="inline-start" />
              Editar enlaces
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setCsvProvider("instagram");
                setCsvOpen(true);
              }}
            >
              <FileUp aria-hidden="true" data-icon="inline-start" />
              Importar CSV
            </Button>
            <Button type="button" size="sm" disabled={syncing} onClick={() => void handleSync()}>
              {syncing ? (
                <Spinner aria-hidden="true" data-icon="inline-start" />
              ) : (
                <RefreshCw aria-hidden="true" data-icon="inline-start" />
              )}
              {syncing ? "Actualizando…" : "Actualizar"}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {notice ? (
            <Alert
              variant={notice.tone === "error" ? "destructive" : "default"}
              role={notice.tone === "error" ? "alert" : "status"}
              className="py-2.5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertDescription className="text-xs">{notice.text}</AlertDescription>
            </Alert>
          ) : null}

          <ul className="divide-y divide-border rounded-lg border border-border bg-background/50">
            {NETWORK_ROWS.map((row) => {
              const linkUrl = links[row.linkKey];
              const displayHandle = formatSocialLinkDisplay(row.linkKey, linkUrl);
              const integration = row.provider ? byProvider.get(row.provider) : undefined;
              const status: IntegrationStatus =
                row.linkKey === "website"
                  ? byProvider.get("umami")?.status ?? "disconnected"
                  : integration?.status ?? "disconnected";
              const isCsv = integration?.mode === "csv_import" && status === "connected";
              const statusMeta = isCsv ? { label: "Datos importados", tone: "success" as const } : STATUS_META[status];
              const canReconnect = (status === "connected" && !isCsv) || status === "public_only";
              const isBusy = row.provider && connectingProvider === row.provider;

              return (
                <li
                  key={row.linkKey}
                  id={`red-${row.linkKey}`}
                  className="flex scroll-mt-20 flex-col gap-2.5 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-col gap-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-foreground">{row.label}</span>
                      <ToneBadge tone={statusMeta.tone} dot>
                        {statusMeta.label}
                      </ToneBadge>
                      {isMock && (isCsv || canReconnect) ? (
                        <ToneBadge tone="warning">Ejemplo</ToneBadge>
                      ) : null}
                      {isCsv ? (
                        <Badge variant="outline" className="text-[11px] font-normal">
                          CSV nativo
                        </Badge>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                      {linkUrl && displayHandle ? (
                        <a
                          href={linkUrl}
                          target="_blank"
                          rel="noreferrer"
                          translate="no"
                          className="inline-flex items-center gap-1 font-mono text-foreground hover:text-primary underline underline-offset-4 truncate max-w-[260px]"
                        >
                          <span className="truncate">{displayHandle}</span>
                          <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
                        </a>
                      ) : (
                        <span>Sin enlace configurado</span>
                      )}
                      {integration?.note ? (
                        <span className="text-muted-foreground">· {integration.note}</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {row.canConnect && row.provider ? (
                      <Button
                        type="button"
                        variant={canReconnect ? "outline" : "secondary"}
                        size="xs"
                        disabled={Boolean(connectingProvider)}
                        onClick={() => void handleConnect(row.provider!)}
                      >
                        {isBusy ? (
                          <Spinner aria-hidden="true" data-icon="inline-start" />
                        ) : (
                          <Plug aria-hidden="true" data-icon="inline-start" />
                        )}
                        {canReconnect ? "Reconectar" : "Conectar"}
                      </Button>
                    ) : null}

                    {row.csvProvider ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          setCsvProvider(row.csvProvider!);
                          setCsvOpen(true);
                        }}
                      >
                        <FileUp aria-hidden="true" data-icon="inline-start" />
                        CSV
                      </Button>
                    ) : null}

                    {row.linkKey === "website" ? (
                      <Button type="button" variant="outline" size="xs" asChild>
                        <Link href="/app/website">Configurar Umami</Link>
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      {/* Social KPIs & Charts */}
      {hasSocialData ? (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="flex flex-col gap-1 rounded-xl border border-border bg-card p-4 shadow-panel">
              <dt className="text-xs text-muted-foreground">Reproducciones</dt>
              <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                {numberLabel(social.summary.views.current)}
              </dd>
              <dd>
                <DeltaPill metric={social.summary.views} />
              </dd>
            </div>
            <div className="flex flex-col gap-1 rounded-xl border border-border bg-card p-4 shadow-panel">
              <dt className="text-xs text-muted-foreground">Alcance</dt>
              <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                {numberLabel(social.summary.reach.current)}
              </dd>
              <dd>
                <DeltaPill metric={social.summary.reach} />
              </dd>
            </div>
            <div className="flex flex-col gap-1 rounded-xl border border-border bg-card p-4 shadow-panel">
              <dt className="text-xs text-muted-foreground">Interacciones</dt>
              <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                {numberLabel(social.summary.interactions.current)}
              </dd>
              <dd>
                <DeltaPill metric={social.summary.interactions} />
              </dd>
            </div>
            <div className="flex flex-col gap-1 rounded-xl border border-border bg-card p-4 shadow-panel">
              <dt className="text-xs text-muted-foreground">Seguidores</dt>
              <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                {social.summary.followers.current > 0 ? numberLabel(social.summary.followers.current) : "—"}
              </dd>
              <dd>
                <DeltaPill metric={social.summary.followers} />
              </dd>
            </div>
            <div className="col-span-2 flex flex-col gap-1 rounded-xl border border-border bg-card p-4 shadow-panel lg:col-span-1">
              <dt className="text-xs text-muted-foreground">Retención media</dt>
              <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                {social.summary.avgRetentionPct !== null ? `${social.summary.avgRetentionPct} %` : "—"}
              </dd>
              <dd className="text-[11px] text-muted-foreground">
                {social.summary.avgRetentionPct !== null ? "Cuando la fuente la aporta" : "Disponible vía CSV"}
              </dd>
            </div>
          </dl>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2 min-w-0">
              <CardHeader>
                <CardTitle className="font-sans text-base font-semibold">
                  Evolución diaria en redes
                </CardTitle>
                <CardDescription>
                  Reproducciones e interacciones registradas en los últimos {social.period.days} días.
                </CardDescription>
              </CardHeader>
              <CardContent className="min-w-0">
                {social.daily.length > 0 ? (
                  <SocialTrendChart data={social.daily} />
                ) : (
                  <p className="text-sm text-muted-foreground py-8 text-center">
                    Sin serie diaria todavía en este periodo.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="font-sans text-base font-semibold">Por red social</CardTitle>
                <CardDescription>Volumen comparado por plataforma.</CardDescription>
              </CardHeader>
              <CardContent className="min-w-0">
                {social.byPlatform.length > 0 ? (
                  <PlatformBreakdownChart data={social.byPlatform} />
                ) : (
                  <p className="text-sm text-muted-foreground py-8 text-center">
                    Sin desglose por plataforma todavía.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="font-sans text-base font-semibold">
                Publicaciones destacadas
              </CardTitle>
              <CardDescription>
                Ordenadas por reproducciones y alcance. Las piezas coincidentes enlazan directamente al estudio de contenido.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {social.topPosts.length > 0 ? (
                <div className="rounded-lg border border-border overflow-x-auto bg-card">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-3">Publicación</TableHead>
                        <TableHead className="hidden sm:table-cell">Red</TableHead>
                        <TableHead className="hidden sm:table-cell">Fecha</TableHead>
                        <TableHead className="hidden text-right sm:table-cell">Reproducciones</TableHead>
                        <TableHead className="hidden text-right sm:table-cell">Interacciones</TableHead>
                        <TableHead className="hidden pr-3 text-right sm:table-cell">Retención</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {social.topPosts.map((post) => (
                        <TableRow key={post.id}>
                          <TableCell className="max-w-[280px] px-3 py-3 whitespace-normal sm:py-2">
                            <div className="flex flex-col gap-0.5">
                              <span className="font-medium text-foreground">{post.title}</span>
                              <p className="text-xs text-muted-foreground sm:hidden">
                                {PROVIDER_LABELS[post.provider] ?? post.provider} · {shortDate(post.publishedAt)}
                              </p>
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                {post.contentId ? (
                                  <Link
                                    href={`/app/studio/${post.contentId}`}
                                    className="inline-flex items-center gap-1 text-primary underline underline-offset-4 font-medium"
                                  >
                                    Ver en el estudio de contenido
                                  </Link>
                                ) : null}
                                {post.url ? (
                                  <a
                                    href={post.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-0.5 text-muted-foreground hover:text-foreground underline underline-offset-4"
                                  >
                                    Publicación
                                    <ExternalLink aria-hidden="true" className="size-3" />
                                  </a>
                                ) : null}
                              </div>
                              <dl className="mt-2 grid grid-cols-3 gap-1 text-[11px] sm:hidden">
                                <div>
                                  <dt className="text-muted-foreground">Reproducciones</dt>
                                  <dd className="tabular-nums">{numberLabel(post.views ?? post.reach ?? post.impressions ?? 0)}</dd>
                                </div>
                                <div>
                                  <dt className="text-muted-foreground">Interacciones</dt>
                                  <dd className="tabular-nums">{numberLabel(post.interactions ?? 0)}</dd>
                                </div>
                                <div>
                                  <dt className="text-muted-foreground">Retención</dt>
                                  <dd className="tabular-nums">{post.retentionPct === undefined ? "—" : `${numberLabel(post.retentionPct)} %`}</dd>
                                </div>
                              </dl>
                            </div>
                          </TableCell>
                          <TableCell className="hidden sm:table-cell">
                            <Badge variant="secondary" className="font-normal">
                              {PROVIDER_LABELS[post.provider] ?? post.provider}
                            </Badge>
                          </TableCell>
                          <TableCell className="hidden whitespace-nowrap font-mono text-xs text-muted-foreground tabular-nums sm:table-cell">
                            {shortDate(post.publishedAt)}
                          </TableCell>
                          <TableCell className="hidden text-right font-mono tabular-nums sm:table-cell">
                            {numberLabel(post.views ?? post.reach ?? post.impressions ?? 0)}
                          </TableCell>
                          <TableCell className="hidden text-right font-mono tabular-nums sm:table-cell">
                            {numberLabel(post.interactions ?? 0)}
                          </TableCell>
                          <TableCell className="hidden pr-3 text-right font-mono text-muted-foreground tabular-nums sm:table-cell">
                            {post.retentionPct !== undefined ? `${numberLabel(post.retentionPct)} %` : "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Todavía no hay publicaciones individuales registradas en este periodo.
                </p>
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        <EmptyStateCard
          icon={Link2}
          title="Todavía no hay métricas de redes guardadas"
          description="Conecta YouTube con clave pública gratuita (YOUTUBE_API_KEY), autoriza Meta o TikTok si están configurados, o importa un CSV nativo de Meta Business Suite, TikTok Studio o YouTube Studio."
          action={
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setCsvProvider("instagram");
                setCsvOpen(true);
              }}
            >
              <FileUp aria-hidden="true" data-icon="inline-start" />
              Importar CSV nativo
            </Button>
          }
        />
      )}

      <EditSocialLinksDialog
        key={`${business.id}-${business.version}-${editOpen ? "open" : "closed"}`}
        open={editOpen}
        onOpenChange={setEditOpen}
        business={business}
        onSaved={(updated) => {
          onBusinessUpdated(updated);
          onReload();
        }}
      />

      <ImportCsvDialog
        key={`${csvProvider}-${csvOpen ? "open" : "closed"}`}
        open={csvOpen}
        onOpenChange={setCsvOpen}
        businessId={business.id}
        defaultProvider={csvProvider}
        onImported={() => onReload()}
      />
    </div>
  );
}
