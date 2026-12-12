"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Clapperboard,
  ClipboardList,
  Database,
  Download,
  Globe,
  Heart,
  Play,
  RefreshCw,
  Share2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AnalyticsReport,
  Business,
  PeriodMetric,
  SocialAnalyticsResponse,
  WebAnalyticsFilters,
  WebAnalyticsResponse,
} from "@mos/schemas";
import {
  CopyableId,
  ErrorBanner,
  LoadingSkeleton,
  ToneBadge,
} from "@/components/studio/ui-primitives";
import { PageBody } from "@/components/workspace/page-layout";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { SocialTrendChart } from "./charts";
import { ManualPreparation } from "./manual-preparation";
import {
  dateLabel,
  downloadText,
  editorialMarkdown,
  jobLabel,
  numberLabel,
  pieceLabel,
  qaLabel,
  renderLabel,
} from "./report-format";
import { SocialAnalyticsTab } from "./social-tab";
import { WebAnalyticsTab } from "./web-tab";

const nativeSelectClass =
  "flex h-9 rounded-md border border-input bg-card px-3 py-1 text-sm text-foreground shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

type AnalyticsTab = "resumen" | "redes" | "web";

const WEB_FILTER_QUERY_KEYS = [
  "range",
  "startAt",
  "endAt",
  "compare",
  "path",
  "referrer",
  "country",
  "region",
  "city",
  "device",
  "browser",
  "os",
  "language",
  "utmSource",
  "utmMedium",
  "utmCampaign",
  "event",
  "hostname",
] as const;

function parseTabParam(raw: string | null): AnalyticsTab {
  if (raw === "redes" || raw === "web" || raw === "resumen") return raw;
  return "resumen";
}

function parseWebFiltersFromSearchParams(params: Pick<URLSearchParams, "get"> | null): WebAnalyticsFilters {
  if (!params) return {};
  const out: Record<string, string> = {};
  for (const key of WEB_FILTER_QUERY_KEYS) {
    const val = params.get(key)?.trim();
    if (val) out[key] = val;
  }
  const fromAlias = params.get("from")?.trim();
  const toAlias = params.get("to")?.trim();
  if (!out.startAt && fromAlias) out.startAt = fromAlias;
  if (!out.endAt && toAlias) out.endAt = toAlias;
  const daysParam = params.get("days")?.trim();
  if (daysParam === "1" || daysParam === "7" || daysParam === "30" || daysParam === "90") {
    out.days = daysParam;
  }
  return out as WebAnalyticsFilters;
}

function hasCustomWebFilters(filters: WebAnalyticsFilters, days: string): boolean {
  if (filters.compare === "none") return true;
  if (filters.range === "24h" || filters.range === "custom") return true;
  if (filters.range && filters.range !== `${days}d`) return true;
  if (filters.startAt || filters.endAt) return true;
  return Boolean(
    filters.path ||
      filters.referrer ||
      filters.country ||
      filters.region ||
      filters.city ||
      filters.device ||
      filters.browser ||
      filters.os ||
      filters.language ||
      filters.utmSource ||
      filters.utmMedium ||
      filters.utmCampaign ||
      filters.event ||
      filters.hostname,
  );
}

function syncAnalyticsUrl(tab: AnalyticsTab, filters: WebAnalyticsFilters) {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    for (const key of [...WEB_FILTER_QUERY_KEYS, "from", "to", "days"] as const) {
      url.searchParams.delete(key);
    }
    if (tab === "web") {
      for (const key of WEB_FILTER_QUERY_KEYS) {
        const val = filters[key];
        if (val) url.searchParams.set(key, val);
      }
    }
    const next = `${url.pathname}${url.search}${url.hash}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(null, "", next);
    }
  } catch {
    // Ignore history API errors in restricted environments.
  }
}

function SummaryDelta({ metric }: { metric: PeriodMetric }) {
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

function Operations({ operations }: { operations: AnalyticsReport["operations"] }) {
  const { pieces, renders, jobs, source } = operations;
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
          <ClipboardList aria-hidden="true" className="size-4 shrink-0 text-primary" />
          Operaciones editoriales
        </CardTitle>
        <CardDescription>
          Fuente · {source}. Estado registrado al generar el informe.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
        {!pieces.length && !renders.length && !jobs.length ? (
          <p>Sin operaciones registradas en el periodo.</p>
        ) : (
          <>
            <details className="rounded-lg border border-border bg-background/60 p-3.5" open={pieces.length > 0}>
              <summary className="cursor-pointer font-medium text-foreground">
                Piezas vinculadas al periodo · {pieces.length}
              </summary>
              {pieces.length > 0 ? (
                <div className="mt-3 rounded-md border border-border overflow-x-auto bg-card">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-3">Pieza</TableHead>
                        <TableHead>Estado</TableHead>
                        <TableHead className="hidden pr-3 text-right sm:table-cell">Identificador</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pieces.map((piece) => (
                        <TableRow key={piece.id}>
                          <TableCell className="pl-3 whitespace-normal">
                            <Link
                              className="font-medium text-foreground hover:text-primary underline underline-offset-4"
                              href={`/app/studio/${piece.id}`}
                            >
                              {piece.title}
                            </Link>
                            <span className="block text-[11px] text-muted-foreground font-mono tabular-nums">
                              Actualización {dateLabel(piece.updatedAt)}
                            </span>
                            <span className="mt-1 inline-block sm:hidden">
                              <CopyableId label="ID pieza" value={piece.id} compact />
                            </span>
                          </TableCell>
                          <TableCell className="text-xs text-foreground">
                            {pieceLabel(piece.status)}
                          </TableCell>
                          <TableCell className="hidden pr-3 text-right sm:table-cell">
                            <CopyableId label="ID pieza" value={piece.id} compact />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : null}
            </details>

            <details className="rounded-lg border border-border bg-background/60 p-3.5">
              <summary className="cursor-pointer font-medium text-foreground">
                Entregables renderizados · {renders.length}
              </summary>
              {renders.length > 0 ? (
                <ul className="mt-2 divide-y divide-border">
                  {renders.map((file) => (
                    <li key={file.id} className="py-2">
                      <span className="font-medium text-foreground">
                        {renderLabel(file.kind)}
                      </span>
                      {" · "}
                      {qaLabel(file)}
                      {file.renderSeconds !== undefined ? (
                        <> · Render de {numberLabel(file.renderSeconds)} s</>
                      ) : null}
                      <span className="block break-all font-mono text-[11px] text-muted-foreground tabular-nums">
                        {file.id} · {file.revisionId} · {dateLabel(file.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </details>

            <details className="rounded-lg border border-border bg-background/60 p-3.5">
              <summary className="cursor-pointer font-medium text-foreground">
                Trabajos iniciados o terminados · {jobs.length}
              </summary>
              {jobs.length > 0 ? (
                <ul className="mt-2 divide-y divide-border">
                  {jobs.map((job) => (
                    <li key={job.id} className="py-2">
                      <span className="font-medium text-foreground">{jobLabel(job)}</span>
                      {job.elapsedSeconds !== undefined ? (
                        <> · {numberLabel(job.elapsedSeconds)} s desde el alta, con espera incluida</>
                      ) : null}
                      <span className="block break-all font-mono text-[11px] text-muted-foreground tabular-nums">
                        {job.id} · {dateLabel(job.finishedAt ?? job.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </details>
          </>
        )}
      </CardContent>
    </Card>
  );
}

type LoadState =
  | { status: "loading" | "error" }
  | {
      status: "ready";
      report: AnalyticsReport;
      social: SocialAnalyticsResponse;
      web: WebAnalyticsResponse;
    };

export function AnalyticsDashboard({
  businessId,
  business,
  isMock,
  onBusinessUpdated,
}: {
  businessId: string;
  business?: Business;
  isMock: boolean;
  onBusinessUpdated?: (updated: Business) => void;
}) {
  const searchParams = useSearchParams();
  const queryTab = parseTabParam(searchParams?.get("tab") ?? null);

  const [tabState, setTabState] = useState<{ fromQuery: AnalyticsTab; value: AnalyticsTab }>({
    fromQuery: queryTab,
    value: queryTab,
  });
  const activeTab = tabState.fromQuery === queryTab ? tabState.value : queryTab;

  const initialFilters = parseWebFiltersFromSearchParams(searchParams);
  const [days, setDays] = useState(() => {
    if (initialFilters.range === "7d" || initialFilters.days === "7") return "7";
    if (initialFilters.range === "90d" || initialFilters.days === "90") return "90";
    return "30";
  });
  const [webFilters, setWebFilters] = useState<WebAnalyticsFilters>(initialFilters);
  const [webRefreshing, setWebRefreshing] = useState(false);
  const [requestNumber, setRequestNumber] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [state, setState] = useState<LoadState>({ status: "loading" });

  const setActiveTab = useCallback(
    (value: AnalyticsTab) => {
      setTabState({ fromQuery: queryTab, value });
      syncAnalyticsUrl(value, webFilters);
    },
    [queryTab, webFilters],
  );

  const webQueryKey = JSON.stringify(webFilters);

  const buildWebRequestArg = useCallback(
    (currentDays: string, currentFilters: WebAnalyticsFilters): string | WebAnalyticsFilters => {
      if (!hasCustomWebFilters(currentFilters, currentDays)) {
        return currentDays;
      }
      return {
        ...currentFilters,
        range:
          currentFilters.range ??
          (currentDays === "7" ? "7d" : currentDays === "90" ? "90d" : "30d"),
      };
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const reportPromise = api.analyticsReport(businessId, days);
    const socialPromise =
      typeof api.socialAnalytics === "function"
        ? api.socialAnalytics(businessId, days)
        : Promise.resolve<SocialAnalyticsResponse>({
            businessId,
            generatedAt: new Date().toISOString(),
            isExample: false,
            period: {
              start: new Date(Date.now() - Number(days) * 86_400_000).toISOString(),
              end: new Date().toISOString(),
              days: Number(days) || 30,
            },
            socialLinks: business?.socialLinks ?? {},
            integrations: [],
            summary: {
              followers: { current: 0, previous: null, deltaPct: null },
              reach: { current: 0, previous: null, deltaPct: null },
              impressions: { current: 0, previous: null, deltaPct: null },
              views: { current: 0, previous: null, deltaPct: null },
              interactions: { current: 0, previous: null, deltaPct: null },
              avgRetentionPct: null,
            },
            daily: [],
            byPlatform: [],
            topPosts: [],
          });
    const parsedWebFilters = JSON.parse(webQueryKey) as WebAnalyticsFilters;
    const webArg = buildWebRequestArg(days, parsedWebFilters);
    const webPromise =
      typeof api.webAnalytics === "function"
        ? api.webAnalytics(businessId, webArg)
        : Promise.resolve<WebAnalyticsResponse>({
            businessId,
            generatedAt: new Date().toISOString(),
            isExample: false,
            source: "Umami",
            period: {
              start: new Date(Date.now() - Number(days) * 86_400_000).toISOString(),
              end: new Date().toISOString(),
              days: Number(days) || 30,
            },
            status: "disconnected",
            timeseries: [],
            topPages: [],
            referrers: [],
            countries: [],
            devices: [],
          });

    void Promise.all([reportPromise, socialPromise, webPromise])
      .then(([report, social, web]) => {
        if (!active) return;
        if (report.businessId !== businessId) {
          setState({ status: "error" });
          return;
        }
        setState({ status: "ready", report, social, web });
        setRefreshing(false);
        setWebRefreshing(false);
      })
      .catch(() => {
        if (active) {
          setState({ status: "error" });
          setRefreshing(false);
          setWebRefreshing(false);
        }
      });
    return () => {
      active = false;
    };
  }, [businessId, business?.socialLinks, business?.competitors, days, requestNumber, webQueryKey, buildWebRequestArg]);

  const handleWebFiltersChange = useCallback(
    (next: WebAnalyticsFilters) => {
      setWebFilters(next);
      setWebRefreshing(true);
      if (next.range === "7d") setDays("7");
      else if (next.range === "30d") setDays("30");
      else if (next.range === "90d") setDays("90");
      syncAnalyticsUrl(activeTab, next);
    },
    [activeTab],
  );

  const handleResetWebFilters = useCallback(() => {
    const clean: WebAnalyticsFilters = {
      range: days === "7" ? "7d" : days === "90" ? "90d" : "30d",
      compare: webFilters.compare,
    };
    setWebFilters(clean);
    setWebRefreshing(true);
    syncAnalyticsUrl(activeTab, clean);
  }, [activeTab, days, webFilters.compare]);

  function reloadAll() {
    if (state.status !== "ready") {
      setState({ status: "loading" });
    } else {
      setRefreshing(true);
    }
    setRequestNumber((prev) => prev + 1);
  }

  const ready = state.status === "ready" ? state : null;
  const connectedSocialCount = ready
    ? ready.social.integrations.filter(
        (item) =>
          item.provider !== "umami" &&
          (item.status === "connected" || item.status === "public_only")
      ).length
    : 0;
  const hasSocialData = ready
    ? ready.social.daily.length > 0 || ready.social.topPosts.length > 0
    : false;
  const webReady = ready?.web.status === "ready" && ready.web.metrics;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="analytics-period">Periodo</Label>
            <select
              id="analytics-period"
              className={nativeSelectClass}
              value={days}
              onChange={(event) => {
                const nextDays = event.target.value;
                setDays(nextDays);
                setWebFilters((prev) => {
                  const next = {
                    ...prev,
                    range: nextDays === "7" ? ("7d" as const) : nextDays === "90" ? ("90d" as const) : ("30d" as const),
                    days: undefined,
                    startAt: undefined,
                    endAt: undefined,
                  };
                  syncAnalyticsUrl(activeTab, next);
                  return next;
                });
                setState({ status: "loading" });
              }}
            >
              <option value="7">Últimos 7 días</option>
              <option value="30">Últimos 30 días</option>
              <option value="90">Últimos 90 días</option>
            </select>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            disabled={state.status === "loading" || refreshing}
            onClick={reloadAll}
          >
            <RefreshCw
              aria-hidden="true"
              data-icon="inline-start"
              className={refreshing ? "animate-spin" : undefined}
            />
            {refreshing ? "Actualizando…" : activeTab === "redes" ? "Recargar vista" : "Actualizar"}
          </Button>

          {ready ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => {
                downloadText(
                  `informe-editorial-${ready.report.businessId}-${ready.report.period.end.slice(0, 10)}.md`,
                  editorialMarkdown(ready.report, ready.social, ready.web),
                  "text/markdown;charset=utf-8"
                );
                toast.success("Informe editorial descargado");
              }}
            >
              <Download aria-hidden="true" data-icon="inline-start" />
              Descargar informe
            </Button>
          ) : null}
        </div>

        {ready ? (
          <p className="text-xs text-muted-foreground tabular-nums">
            <strong className="font-medium text-foreground">{ready.report.businessName}</strong> ·{" "}
            {dateLabel(ready.report.period.start)} — {dateLabel(ready.report.period.end)}
          </p>
        ) : null}
      </div>

      {state.status === "loading" ? (
        <div className="flex flex-col gap-3">
          <p role="status" className="text-xs text-muted-foreground">
            Consultando datos del negocio…
          </p>
          <LoadingSkeleton rows={3} />
        </div>
      ) : null}

      {state.status === "error" ? (
        <ErrorBanner
          message="No se pudo consultar el informe. Actualiza para volver a intentarlo."
          onRetry={reloadAll}
        />
      ) : null}

      {ready ? (
        <Tabs
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as AnalyticsTab)}
          className="gap-6"
        >
          <TabsList aria-label="Secciones de analíticas" className="w-full sm:w-fit">
            <TabsTrigger value="resumen">
              <BarChart3 aria-hidden="true" className="size-3.5" />
              Resumen
            </TabsTrigger>
            <TabsTrigger value="redes">
              <Share2 aria-hidden="true" className="size-3.5" />
              Redes sociales
            </TabsTrigger>
            <TabsTrigger value="web">
              <Globe aria-hidden="true" className="size-3.5" />
              Web
            </TabsTrigger>
          </TabsList>

          <TabsContent value="resumen" className="workspace-view-enter min-w-0">
            <PageBody>
            <dl className="workspace-stagger grid grid-cols-2 gap-4 @3xl:grid-cols-4">
              <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 shadow-panel">
                <dt className="flex min-h-5 items-center justify-between gap-1.5 text-xs text-muted-foreground">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <Play aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
                    <span className="truncate">Reproducciones sociales</span>
                  </span>
                  {isMock || ready.social.isExample ? <ToneBadge tone="warning" className="shrink-0">Ejemplo</ToneBadge> : null}
                </dt>
                <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {hasSocialData ? numberLabel(ready.social.summary.views.current) : "—"}
                </dd>
                <dd>
                  {hasSocialData ? (
                    <SummaryDelta metric={ready.social.summary.views} />
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Sin datos conectados</span>
                  )}
                </dd>
              </div>

              <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 shadow-panel">
                <dt className="inline-flex min-h-5 items-center gap-1.5 text-xs text-muted-foreground">
                  <Heart aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
                  <span className="truncate">Interacciones sociales</span>
                </dt>
                <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {hasSocialData ? numberLabel(ready.social.summary.interactions.current) : "—"}
                </dd>
                <dd>
                  {hasSocialData ? (
                    <SummaryDelta metric={ready.social.summary.interactions} />
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Conecta o importa CSV</span>
                  )}
                </dd>
              </div>

              <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 shadow-panel">
                <dt className="flex min-h-5 items-center justify-between gap-1.5 text-xs text-muted-foreground">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <Users aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
                    <span className="truncate">Visitantes web</span>
                  </span>
                  {webReady && (isMock || ready.web.isExample) ? (
                    <ToneBadge tone="warning" className="shrink-0">Ejemplo</ToneBadge>
                  ) : null}
                </dt>
                <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {webReady ? numberLabel(webReady.visitors) : "—"}
                </dd>
                <dd className="text-[11px] text-muted-foreground">
                  {webReady
                    ? `${numberLabel(webReady.pageviews)} páginas vistas (Umami)`
                    : "Umami sin conectar"}
                </dd>
              </div>

              <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 shadow-panel">
                <dt className="inline-flex min-h-5 items-center gap-1.5 text-xs text-muted-foreground">
                  <Clapperboard aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
                  <span className="truncate">Piezas editoriales</span>
                </dt>
                <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {numberLabel(ready.report.operations.pieces.length)}
                </dd>
                <dd className="text-[11px] text-muted-foreground">
                  En el periodo seleccionado
                </dd>
              </div>
            </dl>

            <div className="grid gap-6 @5xl:grid-cols-12">
              <Card className="@5xl:col-span-8 min-w-0">
                <CardHeader className="flex flex-row items-start justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
                      <Activity aria-hidden="true" className="size-4 shrink-0 text-primary" />
                      Pulso en redes sociales
                    </CardTitle>
                    <CardDescription>
                      Reproducciones e interacciones en los últimos {ready.social.period.days} días.
                    </CardDescription>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setActiveTab("redes")}
                  >
                    Ver redes sociales
                    <ArrowRight aria-hidden="true" data-icon="inline-end" />
                  </Button>
                </CardHeader>
                <CardContent className="min-w-0">
                  {ready.social.daily.length > 0 ? (
                    <SocialTrendChart data={ready.social.daily} />
                  ) : (
                    <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border bg-secondary/20 p-5">
                      <p className="text-sm text-muted-foreground">
                        Todavía no hay métricas sociales en este periodo. Conecta YouTube o importa una exportación CSV nativa.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setActiveTab("redes")}
                      >
                        Abrir Analíticas de redes sociales
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className="@5xl:col-span-4 min-w-0">
                <CardHeader>
                  <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
                    <Database aria-hidden="true" className="size-4 shrink-0 text-primary" />
                    Fuentes de datos
                  </CardTitle>
                  <CardDescription>
                    Solo integraciones gratuitas y exportaciones nativas.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/30 px-3.5 py-2.5">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-sm font-medium text-foreground">Redes sociales</span>
                      <span className="text-xs text-muted-foreground">
                        {connectedSocialCount > 0
                          ? `${connectedSocialCount} fuente(s) activa(s)`
                          : "Sin fuentes activas"}
                      </span>
                    </div>
                    <ToneBadge tone={connectedSocialCount > 0 ? "success" : "neutral"} dot>
                      {connectedSocialCount > 0 ? "Activa" : "Pendiente"}
                    </ToneBadge>
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/30 px-3.5 py-2.5">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-sm font-medium text-foreground">Web (Umami)</span>
                      <span className="text-xs text-muted-foreground">
                        {webReady
                          ? `${numberLabel(webReady.visits)} visitas registradas`
                          : "Actívalo en el estudio web"}
                      </span>
                    </div>
                    <ToneBadge tone={webReady ? "success" : "neutral"} dot>
                      {webReady ? "Conectada" : "Sin conectar"}
                    </ToneBadge>
                  </div>

                  <div className="flex flex-col gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full justify-between"
                      onClick={() => setActiveTab("redes")}
                    >
                      <span>Gestionar redes sociales e importar estadísticas</span>
                      <ArrowRight aria-hidden="true" className="size-3.5" />
                    </Button>
                    {webReady ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full justify-between"
                        onClick={() => setActiveTab("web")}
                      >
                        <span>Ver detalle de tráfico web</span>
                        <ArrowRight aria-hidden="true" className="size-3.5" />
                      </Button>
                    ) : (
                      <Button variant="outline" size="sm" className="w-full justify-between" asChild>
                        <Link href="/app/website?tab=umami">
                          <span>Activar Umami en el estudio web</span>
                          <ArrowRight aria-hidden="true" className="size-3.5" />
                        </Link>
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="grid items-start gap-6 @6xl:grid-cols-2">
              <Operations operations={ready.report.operations} />
              <ManualPreparation
                businessId={businessId}
                preparation={ready.report.manualPreparation}
              />
            </div>
            </PageBody>
          </TabsContent>

          <TabsContent value="redes" className="workspace-view-enter min-w-0">
            {business ? (
              <SocialAnalyticsTab
                business={business}
                social={ready.social}
                isMock={isMock}
                onReload={reloadAll}
                onBusinessUpdated={(updated) => onBusinessUpdated?.(updated)}
              />
            ) : (
              <LoadingSkeleton rows={2} />
            )}
          </TabsContent>

          <TabsContent value="web" className="workspace-view-enter min-w-0">
            <WebAnalyticsTab
              web={ready.web}
              filters={webFilters}
              loading={webRefreshing}
              isMock={isMock}
              onChangeFilters={handleWebFiltersChange}
              onResetFilters={handleResetWebFilters}
            />
          </TabsContent>
        </Tabs>
      ) : null}
    </div>
  );
}
