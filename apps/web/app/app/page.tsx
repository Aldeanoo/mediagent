"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookMarked,
  Clapperboard,
  Clock,
  FolderOpen,
  MessageSquareText,
  Plus,
  RefreshCw,
} from "lucide-react";
import type { Campaign } from "@mos/schemas";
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
import { CampaignStatusBadge, JobStatusBadge } from "@/components/ui/status-badge";
import { api } from "@/lib/api";
import {
  formatDateShort,
  JOB_TYPE_LABELS,
  PENDING_FIELD_LABELS,
} from "@/lib/utils";

export default function DashboardPage() {
  const {
    activeBusinessId,
    activeBundle,
    jobs,
    notifications,
    loading,
    error,
    liveMode,
    refreshAll,
    refreshLive,
    markNotificationRead,
  } = useWorkspace();

  const [campaigns, setCampaigns] = React.useState<Campaign[]>([]);
  const [campaignsLoading, setCampaignsLoading] = React.useState(false);
  const [campaignsError, setCampaignsError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!activeBusinessId) {
      setCampaigns([]);
      setCampaignsError(null);
      return;
    }
    let cancelled = false;
    setCampaignsLoading(true);
    setCampaignsError(null);
    void api
      .listCampaigns(activeBusinessId)
      .then((list) => {
        if (!cancelled) setCampaigns(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setCampaigns([]);
          setCampaignsError(
            err instanceof Error ? err.message : "No se pudieron cargar las campañas."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setCampaignsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeBusinessId]);

  if (loading && !activeBundle) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-56 rounded-lg bg-muted" />
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="h-28 rounded-xl bg-muted" />
          <div className="h-28 rounded-xl bg-muted" />
          <div className="h-28 rounded-xl bg-muted" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-error">
            <AlertCircle className="h-5 w-5" />
            No se pudo cargar el estudio
          </CardTitle>
          <CardDescription>{error}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button variant="primary" onClick={() => void refreshAll()}>
            <RefreshCw className="h-4 w-4" />
            Reintentar
          </Button>
          <Button variant="outline" asChild>
            <Link href="/auth/login">Revisar sesión</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!activeBundle) {
    return (
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle className="text-2xl">Crea tu primer negocio</CardTitle>
          <CardDescription>
            Todavía no tienes ningún espacio creado. Completa el asistente inicial para definir
            tus idiomas, canales y estilo de edición.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="primary" asChild>
            <Link href="/onboarding">
              <Plus className="h-4 w-4" />
              Empezar configuración
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { business, preferences } = activeBundle;
  const activeRulesCount = preferences.rules.filter((r) => r.active).length;
  const activeJobs = jobs.filter(
    (j) => j.status === "queued" || j.status === "analyzing" || j.status === "processing" || j.status === "review"
  );
  const unreadNotifications = notifications.filter((n) => !n.read);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-3xl font-semibold text-ink">
              {business.name}
            </h1>
            {business.isExample ? <Badge variant="warn">Ejemplo</Badge> : null}
          </div>
          <p className="text-sm text-ink-muted max-w-2xl">
            {business.sector || "Espacio de marketing"}
            {business.location.city ? ` · ${business.location.city}` : ""}
            {` · Subtítulos y copy en ${business.languages.content.toUpperCase()}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void refreshLive()}>
            <RefreshCw className="h-4 w-4" />
            Actualizar
          </Button>
          <Button variant="primary" size="sm" asChild>
            <Link href="/app/studio">
              <Clapperboard className="h-4 w-4" />
              Abrir Content Studio
            </Link>
          </Button>
        </div>
      </div>

      {/* Pending onboarding fields reminder */}
      {business.pending.length > 0 ? (
        <div className="rounded-xl border border-[#ebd2a2] bg-warn-soft/75 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Clock className="h-4 w-4 shrink-0 text-warn mt-0.5" />
            <div className="text-sm">
              <p className="font-medium text-ink">
                Tienes {business.pending.length} dato{business.pending.length === 1 ? "" : "s"}{" "}
                pendiente{business.pending.length === 1 ? "" : "s"} del onboarding
              </p>
              <p className="text-xs text-ink-muted mt-0.5">
                {business.pending
                  .map((p) => PENDING_FIELD_LABELS[p] ?? p)
                  .join(", ")}
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" asChild className="bg-panel shrink-0">
            <Link href="/app/settings">Completar en Configuración</Link>
          </Button>
        </div>
      ) : null}

      {/* Summary metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Campañas</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{campaigns.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-ink-muted">
            <Link href="/app/studio" className="text-accent hover:text-accent-hover font-medium">
              Ver lotes y revisiones
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Trabajos activos o por revisar</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{activeJobs.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-ink-muted">
            {liveMode === "realtime"
              ? "Actualización en tiempo real"
              : liveMode === "mock"
                ? "Simulación local activa"
                : "Sincronización periódica"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Reglas del negocio activas</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{activeRulesCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-ink-muted">
            <Link href="/app/rules" className="text-accent hover:text-accent-hover font-medium">
              Gestionar memoria editorial
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Avisos sin leer</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{unreadNotifications.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-ink-muted">
            {unreadNotifications[0]?.title ?? "Todo revisado"}
          </CardContent>
        </Card>
      </div>

      {/* Main two-column area: Campaigns & Jobs */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Campaigns */}
        <section className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold text-ink">Campañas</h2>
            <Link
              href="/app/studio"
              className="text-sm font-medium text-accent hover:text-accent-hover"
            >
              Ir a Content Studio
            </Link>
          </div>

          {campaignsError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#ecc0c0] bg-error-soft p-4 text-sm text-error"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{campaignsError}</span>
            </div>
          ) : campaignsLoading ? (
            <div className="h-32 rounded-xl bg-muted" />
          ) : campaigns.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center space-y-3">
                <FolderOpen className="h-8 w-8 mx-auto text-ink-subtle" />
                <p className="text-sm text-ink-muted">
                  Aún no hay campañas para este negocio. Pide al agente en el Chat que analice tu
                  material y proponga el primer lote.
                </p>
                <Button variant="primary" size="sm" asChild>
                  <Link href="/app/chat">
                    <MessageSquareText className="h-4 w-4" />
                    Abrir chat con el agente
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {campaigns.map((camp) => (
                <Card key={camp.id} className="hover:border-[#cfc4b2] transition-colors">
                  <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/app/studio?campaign=${camp.id}`}
                          className="font-display text-lg font-semibold text-ink hover:text-accent"
                        >
                          {camp.title}
                        </Link>
                        <CampaignStatusBadge status={camp.status} />
                      </div>
                      <p className="text-sm text-ink-muted leading-relaxed">
                        {camp.objective}
                      </p>
                      <p className="text-xs text-ink-subtle">
                        {camp.contentIds.length} pieza{camp.contentIds.length === 1 ? "" : "s"} ·{" "}
                        {camp.sourceAssetIds.length} archivo
                        {camp.sourceAssetIds.length === 1 ? "" : "s"} fuente · Actualizada{" "}
                        {formatDateShort(camp.updatedAt)}
                      </p>
                    </div>
                    <Button variant="outline" size="sm" asChild className="shrink-0">
                      <Link href={`/app/studio?campaign=${camp.id}`}>Revisar lote</Link>
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {/* Recent notifications feed */}
          {notifications.length > 0 ? (
            <div className="pt-2 space-y-3">
              <h2 className="font-display text-xl font-semibold text-ink">
                Últimos avisos
              </h2>
              <Card>
                <div className="divide-y divide-border">
                  {notifications.slice(0, 4).map((ntf) => (
                    <div
                      key={ntf.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2">
                          {!ntf.read ? (
                            <span className="h-2 w-2 shrink-0 rounded-full bg-accent" />
                          ) : null}
                          <p className="text-sm font-medium text-ink">{ntf.title}</p>
                        </div>
                        <p className="text-xs text-ink-muted leading-relaxed">{ntf.body}</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-xs text-ink-subtle">
                          {formatDateShort(ntf.createdAt)}
                        </span>
                        {!ntf.read ? (
                          <button
                            type="button"
                            onClick={() => void markNotificationRead(ntf.id)}
                            className="text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                          >
                            Marcar leída
                          </button>
                        ) : null}
                        {ntf.link ? (
                          <Link
                            href={ntf.link}
                            onClick={() => {
                              if (!ntf.read) void markNotificationRead(ntf.id);
                            }}
                            className="text-xs font-medium text-accent hover:text-accent-hover"
                          >
                            Ver
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          ) : null}
        </section>

        {/* Live Jobs */}
        <section className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold text-ink">
              Trabajos en curso
            </h2>
            <span className="text-xs text-ink-muted">
              {liveMode === "realtime"
                ? "Realtime conectado"
                : liveMode === "mock"
                  ? "Datos de demo"
                  : "Polling 15 s"}
            </span>
          </div>

          <Card>
            <CardContent className="p-0 divide-y divide-border">
              {jobs.length === 0 ? (
                <p className="p-6 text-sm text-ink-muted">
                  No hay trabajos registrados para este negocio todavía.
                </p>
              ) : (
                jobs.slice(0, 8).map((job) => {
                  const pct = Math.round(job.progress * 100);
                  return (
                    <div key={job.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink">
                            {JOB_TYPE_LABELS[job.type] ?? job.type}
                          </p>
                          <p className="text-xs text-ink-muted truncate">
                            {job.progressLabel ?? "En ejecución"}
                          </p>
                        </div>
                        <JobStatusBadge status={job.status} />
                      </div>

                      <div className="space-y-1">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-accent transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-ink-subtle">
                          <span className="font-mono">{job.id.slice(0, 14)}…</span>
                          <span>
                            {pct}% · {job.compute === "local" ? "Equipo local" : job.compute}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          <Card className="bg-muted/45">
            <CardContent className="p-5 flex items-start gap-3">
              <BookMarked className="h-5 w-5 shrink-0 text-accent mt-0.5" />
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-ink">
                  Memoria editorial activa ({activeRulesCount} reglas)
                </p>
                <p className="text-xs text-ink-muted leading-relaxed">
                  Cada nueva pieza y revisión respeta tus reglas activas de edición, copy y tono.
                </p>
                <Link
                  href="/app/rules"
                  className="inline-block text-xs font-medium text-accent hover:text-accent-hover pt-1"
                >
                  Revisar o añadir reglas
                </Link>
              </div>
            </CardContent>
          </Card>
        </section>
      </div>
    </div>
  );
}
