"use client";

import * as React from "react";
import Link from "next/link";
import { LayoutDashboard,
  ArrowRight,
  BookMarked,
  Clapperboard,
  FolderOpen,
  MessageSquareText,
  Plus,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import type { Campaign } from "@mos/schemas";
import { PageBody } from "@/components/workspace/page-layout";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { IntakeActions } from "@/components/studio/intake-actions";
import {
  CopyableId,
  EmptyStateCard,
  EntityStatusBadge,
  ErrorBanner,
  InfoBanner,
  LoadingSkeleton,
  PageHeader,
  SectionHeading,
  ToneBadge,
} from "@/components/studio/ui-primitives";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
  const [refreshing, setRefreshing] = React.useState(false);
  const [campaignVersion, setCampaignVersion] = React.useState(0);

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
  }, [activeBusinessId, campaignVersion]);

  const handleRefreshLive = async () => {
    setRefreshing(true);
    try {
      await refreshLive();
      toast.success("Estado del estudio actualizado");
    } finally {
      setRefreshing(false);
    }
  };

  if (loading && !activeBundle) {
    return <LoadingSkeleton rows={4} />;
  }

  if (error) {
    return (
      <div className="flex flex-col gap-4">
        <ErrorBanner message={error} onRetry={() => void refreshAll()} />
        <div>
          <Button variant="outline" size="sm" asChild>
            <Link href="/auth/login">Revisar sesión</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (!activeBundle) {
    return (
      <EmptyStateCard
        icon={Clapperboard}
        title="Crea tu primer negocio"
        description="Todavía no tienes ningún espacio creado. Completa el asistente inicial para definir idiomas, canales y estilo de edición."
        action={
          <Button size="sm" asChild>
            <Link href="/onboarding">
              <Plus aria-hidden="true" data-icon="inline-start" />
              Empezar configuración
            </Link>
          </Button>
        }
        className="max-w-xl"
      />
    );
  }

  const { business, preferences } = activeBundle;
  const activeRules = preferences.rules.filter((r) => r.active);
  const learnedRulesCount = activeRules.filter((r) => r.source.kind === "correction").length;
  const activeJobs = jobs.filter(
    (j) =>
      j.status === "queued" ||
      j.status === "analyzing" ||
      j.status === "processing" ||
      j.status === "review"
  );
  const completedJobsCount = jobs.filter((j) => j.status === "completed").length;
  const unreadNotifications = notifications.filter((n) => !n.read);

  return (
    <PageBody className="workspace-view-enter">
      <IntakeActions key={business.id} businessId={business.id} jobs={jobs} display="dashboard"
        onChange={() => void refreshLive()} onCreated={() => setCampaignVersion((value) => value + 1)}
        renderTrigger={(intake) => <PageHeader
        icon={LayoutDashboard}
        title={business.name}
        badge={business.isExample ? <ToneBadge tone="warning">Ejemplo</ToneBadge> : null}
        description={
          <>
            {business.sector || "Espacio de marketing"}
            {business.location.city ? ` · ${business.location.city}` : ""}
            {` · Subtítulos y texto en ${business.languages.content.toUpperCase()}`}
          </>
        }
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={refreshing}
              onClick={() => void handleRefreshLive()}
            >
              <RefreshCw
                aria-hidden="true"
                data-icon="inline-start"
                className={refreshing ? "animate-spin" : undefined}
              />
              Actualizar
            </Button>
            <Button size="sm" variant="outline" asChild>
              <Link href="/app/studio">
                <Clapperboard aria-hidden="true" data-icon="inline-start" />
                Abrir estudio de contenido
              </Link>
            </Button>
            {intake}
          </>
        }
      />} />

      {/* Pending onboarding fields reminder */}
      {business.pending.length > 0 ? (
        <InfoBanner
          tone="warning"
          title={`Tienes ${business.pending.length} dato${business.pending.length === 1 ? "" : "s"} pendiente${business.pending.length === 1 ? "" : "s"} de la configuración inicial`}
          description={business.pending
            .map((p) => PENDING_FIELD_LABELS[p] ?? p)
            .join(", ")}
          action={
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/settings">Completar en Configuración</Link>
            </Button>
          }
        />
      ) : null}

      {/* Summary metrics (uniform height & rhythm) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="flex flex-col justify-between gap-3 py-5">
          <CardHeader className="px-5">
            <CardDescription className="text-xs font-medium">Campañas</CardDescription>
            <CardTitle as="div" className="font-mono text-2xl font-semibold tabular-nums text-foreground">
              {campaigns.length}
            </CardTitle>
          </CardHeader>
          <CardFooter className="px-5">
            <Link
              href="/app/studio"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline underline-offset-4"
            >
              Ver lotes y revisiones
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </CardFooter>
        </Card>

        <Card className="flex flex-col justify-between gap-3 py-5">
          <CardHeader className="px-5">
            <CardDescription className="text-xs font-medium">
              {activeJobs.length > 0 ? "Trabajos activos" : "Trabajos completados"}
            </CardDescription>
            <CardTitle as="div" className="font-mono text-2xl font-semibold tabular-nums text-foreground">
              {activeJobs.length > 0 ? activeJobs.length : completedJobsCount}
            </CardTitle>
          </CardHeader>
          <CardFooter className="px-5">
            <span className="text-xs text-muted-foreground truncate">
              {liveMode === "realtime"
                ? "Actualización en tiempo real"
                : liveMode === "mock"
                  ? "Historial de demostración"
                  : "Sincronización periódica"}
            </span>
          </CardFooter>
        </Card>

        <Card className="flex flex-col justify-between gap-3 py-5">
          <CardHeader className="px-5">
            <CardDescription className="text-xs font-medium">Reglas activas</CardDescription>
            <CardTitle as="div" className="font-mono text-2xl font-semibold tabular-nums text-foreground">
              {activeRules.length}
            </CardTitle>
          </CardHeader>
          <CardFooter className="px-5">
            <Link
              href="/app/rules"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline underline-offset-4"
            >
              {learnedRulesCount > 0
                ? `Incluye ${learnedRulesCount} aprendida${learnedRulesCount === 1 ? "" : "s"}`
                : "Gestionar memoria editorial"}
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </CardFooter>
        </Card>

        <Card className="flex flex-col justify-between gap-3 py-5">
          <CardHeader className="px-5">
            <CardDescription className="text-xs font-medium">Avisos sin leer</CardDescription>
            <CardTitle as="div" className="font-mono text-2xl font-semibold tabular-nums text-foreground">
              {unreadNotifications.length}
            </CardTitle>
          </CardHeader>
          <CardFooter className="px-5">
            <span className="text-xs text-muted-foreground truncate">
              {unreadNotifications[0]?.title ?? "Todo revisado"}
            </span>
          </CardFooter>
        </Card>
      </div>

      {/* Main two-column workspace */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Campaigns table & Recent notifications */}
        <section className="lg:col-span-7 flex flex-col gap-6 min-w-0">
          <div className="flex flex-col gap-3">
            <SectionHeading
              title="Campañas"
              count={campaigns.length}
              action={
                <Link
                  href="/app/studio"
                  className="text-xs font-medium text-primary hover:underline underline-offset-4"
                >
                  Ir al estudio de contenido
                </Link>
              }
            />

            {campaignsError ? (
              <ErrorBanner message={campaignsError} />
            ) : campaignsLoading ? (
              <LoadingSkeleton rows={2} />
            ) : campaigns.length === 0 ? (
              <EmptyStateCard
                icon={FolderOpen}
                title="Aún no hay campañas"
                description="Pide al agente en el Chat que analice tu material y proponga el primer lote."
                action={
                  <Button size="sm" asChild>
                    <Link href="/app/chat">
                      <MessageSquareText aria-hidden="true" data-icon="inline-start" />
                      Abrir chat con el agente
                    </Link>
                  </Button>
                }
              />
            ) : (
              <Card className="overflow-hidden py-0 gap-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">Campaña</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead className="hidden sm:table-cell">Material</TableHead>
                      <TableHead className="pr-4 text-right">Acción</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {campaigns.map((camp) => (
                      <TableRow key={camp.id}>
                        <TableCell className="pl-4 whitespace-normal">
                          <div className="flex flex-col gap-0.5 min-w-0">
                            <Link
                              href={`/app/studio?campaign=${camp.id}`}
                              className="font-medium text-foreground hover:text-primary transition-colors"
                            >
                              {camp.title}
                            </Link>
                            <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                              {camp.objective}
                            </p>
                          </div>
                        </TableCell>
                        <TableCell>
                          <EntityStatusBadge domain="campaign" status={camp.status} />
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">
                          <div className="flex flex-col gap-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                            <span>
                              {camp.contentIds.length} pieza
                              {camp.contentIds.length === 1 ? "" : "s"} ·{" "}
                              {camp.sourceAssetIds.length} tomas
                            </span>
                            <span>{formatDateShort(camp.updatedAt)}</span>
                          </div>
                        </TableCell>
                        <TableCell className="pr-4 text-right">
                          <Button variant="outline" size="sm" asChild>
                            <Link href={`/app/studio?campaign=${camp.id}`}>Revisar</Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
          </div>

          {notifications.length > 0 ? (
            <div className="flex flex-col gap-3">
              <SectionHeading title="Últimos avisos" count={notifications.length} />
              <Card className="overflow-hidden py-0 gap-0">
                <div className="flex flex-col divide-y divide-border">
                  {notifications.slice(0, 4).map((ntf) => (
                    <div
                      key={ntf.id}
                      className="p-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div className="flex items-center gap-2">
                          {!ntf.read ? (
                            <span
                              aria-hidden="true"
                              className="size-2 shrink-0 rounded-full bg-primary"
                            />
                          ) : null}
                          <p className="text-sm font-medium text-foreground leading-snug">
                            {ntf.title}
                          </p>
                        </div>
                        <p className="text-xs text-muted-foreground leading-relaxed text-pretty">
                          {ntf.body}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[11px] text-muted-foreground whitespace-nowrap tabular-nums">
                          {formatDateShort(ntf.createdAt)}
                        </span>
                        {!ntf.read ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              void markNotificationRead(ntf.id);
                              toast.success("Aviso marcado como leído");
                            }}
                            className="h-7 px-2 text-xs"
                          >
                            Leído
                          </Button>
                        ) : null}
                        {ntf.link ? (
                          <Button
                            variant="outline"
                            size="sm"
                            asChild
                            className="h-7 px-2.5 text-xs"
                          >
                            <Link
                              href={ntf.link}
                              onClick={() => {
                                if (!ntf.read) void markNotificationRead(ntf.id);
                              }}
                            >
                              Ver
                            </Link>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          ) : null}
        </section>

        {/* Live & Recent Jobs */}
        <section className="lg:col-span-5 flex flex-col gap-4 min-w-0">
          <SectionHeading
            title="Actividad del estudio"
            count={jobs.length}
            action={
              <span className="font-mono text-[11px] text-muted-foreground">
                {liveMode === "realtime"
                  ? "Tiempo real"
                  : liveMode === "mock"
                    ? "Demo"
                    : "Periódica (15 s)"}
              </span>
            }
          />

          <Card className="overflow-hidden py-0 gap-0">
            {jobs.length === 0 ? (
              <CardContent className="p-6 text-sm text-muted-foreground">
                No hay trabajos registrados para este negocio todavía.
              </CardContent>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Trabajo</TableHead>
                    <TableHead className="pr-4 text-right">Estado</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobs.slice(0, 6).map((job) => {
                    const pct = Math.round(job.progress * 100);
                    const isRunning =
                      job.status === "queued" ||
                      job.status === "analyzing" ||
                      job.status === "processing";
                    return (
                      <TableRow key={job.id}>
                        <TableCell className="pl-4 whitespace-normal">
                          <div className="flex flex-col gap-1.5 min-w-0">
                            <p className="text-sm font-medium text-foreground leading-snug">
                              {JOB_TYPE_LABELS[job.type] ?? job.type}
                            </p>
                            <p className="text-xs text-muted-foreground leading-snug">
                              {job.progressLabel ?? "En ejecución"}
                            </p>
                            {isRunning ? (
                              <div className="flex items-center gap-2 pt-0.5">
                                <Progress
                                  value={pct}
                                  aria-label={`Progreso de ${JOB_TYPE_LABELS[job.type] ?? job.type}`}
                                  className="h-1.5 flex-1"
                                />
                                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {pct}%
                                </span>
                              </div>
                            ) : null}
                            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-muted-foreground">
                              <span className="font-mono tabular-nums">
                                {formatDateShort(job.finishedAt ?? job.updatedAt)} ·{" "}
                                {job.compute === "local"
                                  ? "Equipo local"
                                  : job.compute === "modal"
                                    ? "Cómputo remoto"
                                    : job.compute}
                              </span>
                              <CopyableId label="ID trabajo" value={job.id} compact />
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="pr-4 text-right align-top pt-3">
                          <EntityStatusBadge domain="job" status={job.status} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </Card>

          <Card className="py-5 gap-3">
            <CardHeader className="px-5">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-secondary text-primary">
                  <BookMarked aria-hidden="true" className="size-4" />
                </div>
                <CardTitle className="font-sans text-sm font-semibold">
                  Memoria editorial ({activeRules.length} reglas)
                </CardTitle>
              </div>
              <CardDescription className="text-xs leading-relaxed">
                Cada nueva pieza respeta tus criterios de la configuración inicial y las correcciones guardadas.
              </CardDescription>
            </CardHeader>
            <CardFooter className="px-5">
              <Button variant="outline" size="sm" asChild>
                <Link href="/app/rules">
                  Revisar o añadir reglas
                  <ArrowRight aria-hidden="true" data-icon="inline-end" />
                </Link>
              </Button>
            </CardFooter>
          </Card>
        </section>
      </div>
    </PageBody>
  );
}
