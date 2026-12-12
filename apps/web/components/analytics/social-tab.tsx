"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  ExternalLink,
  Eye,
  Heart,
  Link2,
  Percent,
  Play,
  Radio,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  type Business,
  type PeriodMetric,
  type SocialAnalyticsResponse,
  type SocialMetricProvenance,
} from "@mos/schemas";
import { EmptyStateCard, ToneBadge } from "@/components/studio/ui-primitives";
import { PageBody } from "@/components/workspace/page-layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PAGE_SUBNAV_SCROLL_MARGIN } from "@/components/workspace/page-subnav";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { EditSocialLinksDialog } from "./social-dialogs";
import { ImportStatistics } from "./import-statistics";
import { Competitors } from "./competitors";
import { ExtensionSettings, ReadingLog, networkLabels, sourceLabel } from "./extension-settings";

const PROVIDER_LABELS: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  google_business: "Google Business",
  x: "X",
  linkedin: "LinkedIn",
};

function MetricSource({ info }: { info?: SocialMetricProvenance }) {
  if (!info) return null;
  return <dd className="text-[11px] text-muted-foreground">{[...new Set(info.sources.map(sourceLabel))].join(" / ")} · {shortDate(info.capturedAt)}</dd>;
}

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
  const [syncing, setSyncing] = useState(false);
  const [jobId, setJobId] = useState<string>();
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const readings = social.readings ?? [];
  const publicReadings = readings.filter(({ source }) => source === "ytdlp" || source === "instaloader");
  const blockedNetworks = new Set(publicReadings.filter((reading, index) =>
    publicReadings.findIndex((entry) => entry.profileUrl === reading.profileUrl) === index && reading.status === "login_wall",
  ).map((reading) => networkLabels[reading.platform]));

  useEffect(() => {
    const anchor = window.location.hash.slice(1);
    const target = document.getElementById(anchor);
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView();
  }, []);

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    const interval = window.setInterval(async () => {
      try {
        const job = await api.getJob(jobId);
        if (!active) return;
        if (job.status === "processing") setNotice("El equipo local está leyendo los perfiles públicos.");
        if (job.status === "completed" || job.status === "cancelled" || (job.status === "failed" && !job.error?.retryable)) {
          setJobId(undefined);
          setFailed(job.status !== "completed");
          setNotice(job.status === "completed" ? "Lectura pública completada." : job.error?.message ?? "La lectura pública se canceló.");
          onReload();
        }
      } catch {
        if (active) setNotice("No se pudo consultar el estado de la lectura pública.");
      }
    }, 5000);
    return () => { active = false; window.clearInterval(interval); };
  }, [jobId, onReload]);

  function updateBusiness(updated: Business) {
    onBusinessUpdated(updated);
    onReload();
  }

  async function refreshPublic() {
    setSyncing(true);
    setFailed(false);
    setNotice("");
    try {
      const result = await api.refreshPublicAnalytics(business.id);
      setNotice(result.message);
      setJobId(result.jobId);
      onReload();
    } catch (error) {
      setFailed(true);
      setNotice(error instanceof Error ? error.message : "No se pudo solicitar la lectura pública.");
    } finally {
      setSyncing(false);
    }
  }

  const hasSocialData = social.daily.length > 0 || social.topPosts.length > 0;

  return (
    <PageBody>
      <div className="grid items-stretch gap-6 @5xl:grid-cols-2">
        <ImportStatistics businessId={business.id} onSaved={onReload} />
        <ExtensionSettings businessId={business.id} readings={readings} isMock={isMock} onSyncStarted={onReload} />
      </div>
      <div className="grid items-stretch gap-6 @5xl:grid-cols-2">
        <Card id="respaldo-publico" className={`${PAGE_SUBNAV_SCROLL_MARGIN} min-w-0`}>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
                  <Radio aria-hidden="true" className="size-4 shrink-0 text-primary" />
                  Respaldo automático público
                </CardTitle>
                <CardDescription>El equipo local consulta los perfiles públicos si la extensión lleva 24 horas sin leerlos.</CardDescription>
              </div>
              <Button size="sm" variant="outline" disabled={syncing || Boolean(jobId)} onClick={() => void refreshPublic()}>
                <RefreshCw aria-hidden="true" data-icon="inline-start" className={syncing ? "animate-spin" : undefined} /> {syncing ? "Solicitando…" : "Actualizar"}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button id="perfiles-del-negocio" variant="ghost" size="sm" onClick={() => setEditOpen(true)}>Editar enlaces del negocio</Button>
              {isMock && <ToneBadge tone="warning">Ejemplo</ToneBadge>}
            </div>
            {notice && <p role={failed ? "alert" : "status"} className={failed ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{notice}</p>}
            {blockedNetworks.size > 0 && <p className="text-sm text-warning-foreground">Lectura pública limitada por la red · {[...blockedNetworks].join(", ")}</p>}
            <ReadingLog readings={publicReadings} />
          </CardContent>
        </Card>
        <Competitors business={business} comparison={social.comparison} onSaved={updateBusiness} />
      </div>

      {/* Social KPIs & Charts */}
      {hasSocialData ? (
        <>
          <dl className="workspace-stagger grid grid-cols-2 gap-4 @3xl:grid-cols-3 @5xl:grid-cols-5">
            <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 shadow-panel">
              <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Play aria-hidden="true" className="size-3.5 text-primary" />
                Reproducciones
              </dt>
              <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                {numberLabel(social.summary.views.current)}
              </dd>
              <dd>
                <DeltaPill metric={social.summary.views} />
              </dd>
              <MetricSource info={social.provenance?.views} />
            </div>
            <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 shadow-panel">
              <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Eye aria-hidden="true" className="size-3.5 text-primary" />
                Alcance
              </dt>
              <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                {numberLabel(social.summary.reach.current)}
              </dd>
              <dd>
                <DeltaPill metric={social.summary.reach} />
              </dd>
              <MetricSource info={social.provenance?.reach} />
            </div>
            <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 shadow-panel">
              <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Heart aria-hidden="true" className="size-3.5 text-primary" />
                Interacciones
              </dt>
              <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                {numberLabel(social.summary.interactions.current)}
              </dd>
              <dd>
                <DeltaPill metric={social.summary.interactions} />
              </dd>
              <MetricSource info={social.provenance?.interactions} />
            </div>
            <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 shadow-panel">
              <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Users aria-hidden="true" className="size-3.5 text-primary" />
                Seguidores
              </dt>
              <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                {social.summary.followers.current > 0 ? numberLabel(social.summary.followers.current) : "—"}
              </dd>
              <dd>
                <DeltaPill metric={social.summary.followers} />
              </dd>
              <MetricSource info={social.provenance?.followers} />
            </div>
            <div className="col-span-2 flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 shadow-panel @3xl:col-span-1">
              <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Percent aria-hidden="true" className="size-3.5 text-primary" />
                Retención media
              </dt>
              <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                {social.summary.avgRetentionPct !== null ? `${social.summary.avgRetentionPct} %` : "—"}
              </dd>
              <dd className="text-[11px] text-muted-foreground">
                {social.summary.avgRetentionPct !== null ? "Cuando la fuente la aporta" : "Disponible vía CSV"}
              </dd>
              <MetricSource info={social.provenance?.retentionPct} />
            </div>
          </dl>

          <div className="grid gap-6 @5xl:grid-cols-12">
            <Card className="@5xl:col-span-8 min-w-0">
              <CardHeader>
                <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
                  <TrendingUp aria-hidden="true" className="size-4 shrink-0 text-primary" />
                  Evolución diaria en redes sociales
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

            <Card className="@5xl:col-span-4 min-w-0">
              <CardHeader>
                <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
                  <BarChart3 aria-hidden="true" className="size-4 shrink-0 text-primary" />
                  Por red social
                </CardTitle>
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

          <Card className="min-w-0">
            <CardHeader>
              <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
                <Sparkles aria-hidden="true" className="size-4 shrink-0 text-primary" />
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
                              <span className="text-xs text-muted-foreground">{sourceLabel(post.source)} · Leído el {shortDate(post.capturedAt)}</span>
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
          description="Importa tus estadísticas o espera la primera lectura."
          title="Todavía no hay métricas de redes sociales guardadas"
        />
      )}

      <EditSocialLinksDialog
        key={`${business.id}-${business.version}-${editOpen ? "open" : "closed"}`}
        open={editOpen}
        onOpenChange={setEditOpen}
        business={business}
        onSaved={updateBusiness}
      />

    </PageBody>
  );
}
