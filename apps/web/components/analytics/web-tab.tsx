"use client";

import Link from "next/link";
import {
  Activity,
  AlertCircle,
  Clock3,
  Compass,
  Eye,
  FileText,
  Globe,
  Laptop,
  MapPin,
  MousePointerClick,
  Settings2,
  TrendingDown,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { WebAnalyticsResponse, WebMetricItem } from "@mos/schemas";
import { EmptyStateCard, ToneBadge } from "@/components/studio/ui-primitives";
import { PageBody } from "@/components/workspace/page-layout";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { WebTrafficChart } from "./charts";
import { numberLabel, trafficMessages } from "./report-format";

const regionNames =
  typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["es"], { type: "region" })
    : null;

function formatCountryLabel(raw: string): string {
  if (/^[A-Z]{2}$/.test(raw) && regionNames) {
    try {
      return regionNames.of(raw) ?? raw;
    } catch {
      return raw;
    }
  }
  return raw;
}

function formatDurationLabel(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins === 0) return `${secs} s`;
  return `${mins} m ${secs} s`;
}

function deltaText(current: number, previous: number | undefined, invert = false): { label: string; tone: "good" | "bad" | "neutral" } | null {
  if (previous === undefined || previous === 0) return null;
  const pct = Math.round(((current - previous) / previous) * 1000) / 10;
  const sign = pct > 0 ? `+${pct}%` : `${pct}%`;
  const isGood = invert ? pct < 0 : pct > 0;
  const isBad = invert ? pct > 0 : pct < 0;
  return {
    label: `${sign} frente al periodo anterior`,
    tone: isGood ? "good" : isBad ? "bad" : "neutral",
  };
}

function DimensionListCard({
  icon: Icon,
  title,
  description,
  items,
  emptyLabel,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  items: WebMetricItem[];
  emptyLabel: string;
}) {
  const maxVal = items.reduce((max, item) => Math.max(max, item.value), 0);

  return (
    <Card className="min-w-0">
      <CardHeader className="pb-3">
        <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
          <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-xs text-muted-foreground">{emptyLabel}</p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {items.map((item) => {
              const widthPct = maxVal > 0 ? Math.max(6, Math.round((item.value / maxVal) * 100)) : 0;
              return (
                <li key={item.label} className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="truncate font-medium text-foreground">{item.label}</span>
                    <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                      {numberLabel(item.value)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full bg-primary/75"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function WebAnalyticsTab({
  web,
  isMock,
}: {
  web: WebAnalyticsResponse;
  isMock: boolean;
}) {
  if (web.status === "disconnected") {
    return (
      <EmptyStateCard
        icon={Globe}
        title="Analítica web (Umami) sin conectar"
        description="Activa Umami Cloud o conecta tu propia instancia desde el estudio web. El sitio Astro incorporará el seguimiento de visitas sin cookies."
        action={
          <Button size="sm" asChild>
            <Link href="/app/website">
              <Settings2 aria-hidden="true" data-icon="inline-start" />
              Configurar Umami en el estudio web
            </Link>
          </Button>
        }
      />
    );
  }

  if (web.status === "error") {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-base font-semibold">
            No se pudieron leer las estadísticas de Umami
          </CardTitle>
          <CardDescription>
            Fuente · Umami{web.siteId ? ` · Sitio ${web.siteId}` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Alert variant="destructive" className="border-destructive/30 bg-destructive-soft/70 py-2.5">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs text-destructive">
              {web.reason ? trafficMessages[web.reason] : "Umami no respondió correctamente."}
            </AlertDescription>
          </Alert>
          <div>
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/website">Revisar configuración en el estudio web</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (web.status === "empty" || !web.metrics) {
    return (
      <EmptyStateCard
        icon={Globe}
        title="Umami conectado, sin visitas en este periodo"
        description="El sitio está vinculado correctamente, pero todavía no se han registrado visitas en el rango seleccionado."
        action={
          <Button variant="outline" size="sm" asChild>
            <Link href="/app/website">Abrir Estudio web</Link>
          </Button>
        }
      />
    );
  }

  const m = web.metrics;
  const prev = web.previous;
  const kpis = [
    { icon: Users, label: "Visitantes", value: numberLabel(m.visitors), delta: deltaText(m.visitors, prev?.visitors) },
    { icon: MousePointerClick, label: "Visitas", value: numberLabel(m.visits), delta: deltaText(m.visits, prev?.visits) },
    { icon: Eye, label: "Páginas vistas", value: numberLabel(m.pageviews), delta: deltaText(m.pageviews, prev?.pageviews) },
    { icon: TrendingDown, label: "Rebote", value: `${m.bounceRate} %`, delta: deltaText(m.bounceRate, prev?.bounceRate, true) },
    { icon: Clock3, label: "Duración media", value: formatDurationLabel(m.avgDurationSec), delta: deltaText(m.avgDurationSec, prev?.avgDurationSec) },
  ];

  return (
    <PageBody>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2">
          <ToneBadge tone="success" dot>
            Umami {web.mode === "self_hosted" ? "autoalojado" : "Cloud"}
          </ToneBadge>
          {isMock || web.isExample ? <ToneBadge tone="warning">Ejemplo</ToneBadge> : null}
          {web.siteId ? (
            <span translate="no" className="font-mono text-[11px]">
              ID {web.siteId}
            </span>
          ) : null}
        </div>
        <Button variant="outline" size="xs" asChild>
          <Link href="/app/website">Gestionar en el estudio web</Link>
        </Button>
      </div>

      <dl className="workspace-stagger grid grid-cols-2 gap-4 @3xl:grid-cols-3 @5xl:grid-cols-5">
        {kpis.map((item, idx) => {
          const Icon = item.icon;
          return (
          <div
            key={item.label}
            className={`flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 shadow-panel ${
              idx === 4 ? "col-span-2 @3xl:col-span-1" : ""
            }`}
          >
            <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Icon aria-hidden="true" className="size-3.5 text-primary" />
              {item.label}
            </dt>
            <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
              {item.value}
            </dd>
            <dd>
              {item.delta ? (
                <span
                  className={
                    item.delta.tone === "good"
                      ? "font-mono text-[11px] font-medium tabular-nums text-success"
                      : item.delta.tone === "bad"
                        ? "font-mono text-[11px] font-medium tabular-nums text-destructive"
                        : "font-mono text-[11px] tabular-nums text-muted-foreground"
                  }
                >
                  {item.delta.label}
                </span>
              ) : (
                <span className="text-[11px] text-muted-foreground">Sin periodo previo</span>
              )}
            </dd>
          </div>
          );
        })}
      </dl>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
            <Activity aria-hidden="true" className="size-4 shrink-0 text-primary" />
            Tráfico web diario
          </CardTitle>
          <CardDescription>
            Páginas vistas y visitantes únicos en los últimos {web.period.days} días (Umami).
          </CardDescription>
        </CardHeader>
        <CardContent className="min-w-0">
          {web.timeseries.length > 0 ? (
            <WebTrafficChart data={web.timeseries} />
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Sin serie temporal diaria disponible para este periodo.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 @2xl:grid-cols-2 @7xl:grid-cols-4">
        <DimensionListCard
          icon={FileText}
          title="Páginas principales"
          description="Rutas con mayor volumen de visitas."
          items={web.topPages}
          emptyLabel="Sin desglose de páginas en este periodo."
        />
        <DimensionListCard
          icon={Compass}
          title="Referentes"
          description="Orígenes desde los que llegan tus visitantes."
          items={web.referrers}
          emptyLabel="Sin referentes registrados en este periodo."
        />
        <DimensionListCard
          icon={MapPin}
          title="Países"
          description="Distribución geográfica del tráfico."
          items={web.countries.map((item) => ({
            ...item,
            label: formatCountryLabel(item.label),
          }))}
          emptyLabel="Sin datos de países en este periodo."
        />
        <DimensionListCard
          icon={Laptop}
          title="Dispositivos"
          description="Móvil, ordenador y tablet."
          items={web.devices}
          emptyLabel="Sin datos de dispositivos en este periodo."
        />
      </div>
    </PageBody>
  );
}
