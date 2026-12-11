"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  BookMarked,
  CheckCircle2,
  Film,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import type {
  ContentItem,
  EditPlan,
  Job,
  Revision,
  StyleRule,
} from "@mos/schemas";
import { api, type SignedUrlResult } from "@/lib/api";
import {
  cn,
  formatBytes,
  formatDateShort,
  formatDuration,
  JOB_TYPE_LABELS,
  PLATFORM_LABELS,
} from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ContentStatusBadge, JobStatusBadge } from "@/components/ui/status-badge";
import { FeedbackForm } from "./feedback-form.tsx";
import { RevisionRecovery } from "./revision-recovery.tsx";

export interface ContentDetailProps {
  contentId: string;
  rules: StyleRule[];
  jobs: Job[];
  initialRevisionId?: string;
  onDataChanged?: () => void;
}

export function ContentDetail({
  contentId,
  rules,
  jobs,
  initialRevisionId,
  onDataChanged,
}: ContentDetailProps) {
  const [content, setContent] = React.useState<ContentItem | null>(null);
  const [revisions, setRevisions] = React.useState<Revision[]>([]);
  const [selectedRevId, setSelectedRevId] = React.useState<string | null>(
    initialRevisionId ?? null
  );
  const [signedUrl, setSignedUrl] = React.useState<SignedUrlResult | null>(null);
  const [urlError, setUrlError] = React.useState<string | null>(null);
  const [loadingUrl, setLoadingUrl] = React.useState(false);
  const [posterUrl, setPosterUrl] = React.useState<string | undefined>(undefined);
  const [storyboardUrls, setStoryboardUrls] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionBusy, setActionBusy] = React.useState(false);
  const [actionMessage, setActionMessage] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const loadContent = React.useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const data = await api.getContent(contentId);
      const sortedRevisions = [...data.revisions].sort((a, b) => a.number - b.number);
      setContent(data.content);
      setRevisions(sortedRevisions);
      setSelectedRevId((prev) => {
        if (prev && sortedRevisions.some((r) => r.id === prev)) return prev;
        if (initialRevisionId && sortedRevisions.some((r) => r.id === initialRevisionId)) {
          return initialRevisionId;
        }
        return (
          data.content.currentRevisionId ??
          sortedRevisions[sortedRevisions.length - 1]?.id ??
          null
        );
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el contenido.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [contentId, initialRevisionId]);

  React.useEffect(() => {
    void loadContent();
  }, [loadContent]);

  const activeRevision = React.useMemo(
    () => revisions.find((r) => r.id === selectedRevId) ?? revisions[revisions.length - 1] ?? null,
    [revisions, selectedRevId]
  );

  const activeDeliverable = activeRevision?.final ?? activeRevision?.preview ?? null;

  const [urlReloadTick, setUrlReloadTick] = React.useState(0);

  React.useEffect(() => {
    if (!activeDeliverable) {
      setSignedUrl(null);
      setUrlError(null);
      return;
    }
    let cancelled = false;
    setLoadingUrl(true);
    setUrlError(null);
    void api
      .deliverableUrl(activeDeliverable.id)
      .then((res) => {
        if (!cancelled) setSignedUrl(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setSignedUrl(null);
          setUrlError(
            err instanceof Error
              ? err.message
              : "No se pudo obtener el enlace firmado de vista previa."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingUrl(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeDeliverable?.id, urlReloadTick]);

  React.useEffect(() => {
    if (!activeRevision) {
      setPosterUrl(undefined);
      setStoryboardUrls([]);
      return;
    }
    let cancelled = false;

    const rawPoster = activeRevision.posterPath;
    if (rawPoster && (rawPoster.startsWith("/") || rawPoster.startsWith("http"))) {
      setPosterUrl(rawPoster);
    } else if (rawPoster) {
      setPosterUrl(undefined);
      void api
        .revisionImageUrl(activeRevision.id, "poster")
        .then((res) => {
          if (!cancelled && res.location === "remote") setPosterUrl(res.url);
        })
        .catch(() => {
          if (!cancelled) setPosterUrl(undefined);
        });
    } else {
      setPosterUrl(undefined);
    }

    const rawStoryboards = activeRevision.storyboardPaths;
    if (rawStoryboards.length === 0) {
      setStoryboardUrls([]);
    } else if (rawStoryboards.every((p) => p.startsWith("/") || p.startsWith("http"))) {
      setStoryboardUrls(rawStoryboards);
    } else {
      setStoryboardUrls([]);
      void Promise.all(
        rawStoryboards.slice(0, 10).map((_, idx) => {
          const file = `storyboard-${String(idx + 1).padStart(2, "0")}`;
          return api
            .revisionImageUrl(activeRevision.id, file)
            .then((res) => (res.location === "remote" ? res.url : null))
            .catch(() => null);
        })
      ).then((resolved) => {
        if (!cancelled) {
          setStoryboardUrls(resolved.filter((u): u is string => Boolean(u)));
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [activeRevision]);

  const relatedJobs = React.useMemo(
    () =>
      jobs.filter(
        (j) =>
          j.input.contentId === contentId ||
          (activeRevision && j.input.revisionId === activeRevision.id)
      ),
    [jobs, contentId, activeRevision]
  );

  const previewJob = relatedJobs.filter((job) => job.type === "render_preview" && job.input.revisionId === activeRevision?.id)
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

  const retryPreview = async () => {
    if (!content || !activeRevision || !previewJob) return;
    setActionBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const handle = await api.createJob({
        businessId: content.businessId, compute: "local", type: "render_preview",
        input: { revisionId: activeRevision.id }, idempotencyKey: previewJob.idempotencyKey,
      });
      if (handle.status === "failed") throw new Error("El trabajo sigue en estado fallido.");
      setActionMessage("El trabajo de vista previa se ha vuelto a solicitar.");
      await loadContent(true);
      onDataChanged?.();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "No se pudo reintentar la vista previa.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async () => {
    if (!content || !activeRevision) return;
    setActionBusy(true);
    setActionMessage(null);
    setActionError(null);
    try {
      const updated = await api.approve(content.id, activeRevision.id);
      setContent(updated);
      setActionMessage(
        `Revisión v${activeRevision.number} aprobada. Ya puedes lanzar el render final.`
      );
      onDataChanged?.();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "No se pudo aprobar la revisión."
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleRenderFinal = async () => {
    if (!activeRevision) return;
    setActionBusy(true);
    setActionMessage(null);
    setActionError(null);
    try {
      const handle = await api.renderFinal(activeRevision.id);
      setActionMessage(
        `Render final en marcha (${handle.jobId}). El motor usará los archivos originales.`
      );
      await loadContent(true);
      onDataChanged?.();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "No se pudo lanzar el render final."
      );
    } finally {
      setActionBusy(false);
    }
  };

  const prepareRevision = async (revisionId: string, editPlan?: EditPlan) => {
    setActionBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const { revision, job } = await api.reviseContent(contentId, { revisionId, editPlan });
      await loadContent(true);
      setSelectedRevId(revision.id);
      setActionMessage(`Revisión v${revision.number} creada. Consulta el estado del trabajo de vista previa.`);
      onDataChanged?.();
      return job;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "La corrección está guardada. Vuelve a preparar la revisión.");
    } finally {
      setActionBusy(false);
    }
  };

  if (loading && !content) {
    return <div className="h-96 rounded-xl bg-muted" />;
  }

  if (error || !content) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-error">
          {error ?? "Contenido no encontrado."}
        </CardContent>
      </Card>
    );
  }

  const ruleMap = new Map(rules.map((r) => [r.id, r]));
  const appliedRuleIds = activeRevision?.editPlan?.rulesApplied ?? [];
  const qa = activeDeliverable?.qa;
  const isApprovedRevision =
    content.approvedRevisionId !== undefined &&
    activeRevision?.id === content.approvedRevisionId;

  const isVideo = activeDeliverable?.mime.startsWith("video/") ?? content.kind === "reel";

  return (
    <div className="space-y-6">
      {/* Content title & meta */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <ContentStatusBadge status={content.status} />
            <Badge variant="neutral">{content.kind.toUpperCase()}</Badge>
            {content.platforms.map((pl) => (
              <Badge key={pl} variant="neutral">
                {PLATFORM_LABELS[pl] ?? pl}
              </Badge>
            ))}
          </div>
          <h2 className="font-display text-2xl font-semibold text-ink">
            {content.title}
          </h2>
          {content.concept ? (
            <p className="text-sm text-ink-muted leading-relaxed max-w-2xl">
              {content.concept}
            </p>
          ) : null}
        </div>
        <span className="font-mono text-xs text-ink-subtle shrink-0">{content.id}</span>
      </div>

      {/* Revision timeline */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-ink-muted">
          Historial de revisiones (inmutables)
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {revisions.map((rev) => {
            const active = rev.id === activeRevision?.id;
            const approved = content.approvedRevisionId === rev.id;
            return (
              <button
                key={rev.id}
                type="button"
                onClick={() => setSelectedRevId(rev.id)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors cursor-pointer",
                  active
                    ? "border-accent bg-panel text-ink shadow-xs"
                    : "border-border bg-muted/60 text-ink-muted hover:bg-panel"
                )}
              >
                <span className="font-mono font-medium">v{rev.number}</span>
                <span className="text-xs text-ink-subtle">
                  {formatDateShort(rev.createdAt)}
                </span>
                {approved ? <Badge variant="ok">Aprobada</Badge> : null}
                {rev.feedback && !approved ? (
                  <Badge variant="warn">Con cambios</Badge>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {activeRevision ? (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Video/Photo Player & Copy */}
          <div className="lg:col-span-5 space-y-4">
            <Card className="overflow-hidden">
              <div className="bg-ink text-canvas">
                {loadingUrl ? (
                  <div className="aspect-[9/16] max-h-[520px] mx-auto flex items-center justify-center text-sm text-canvas/70">
                    Cargando vista previa...
                  </div>
                ) : urlError ? (
                  <div className="aspect-[9/14] max-h-[480px] flex flex-col items-center justify-center p-6 text-center space-y-3 bg-[#241f1c]">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-error/20 text-error">
                      <AlertCircle className="h-6 w-6" />
                    </div>
                    <Badge variant="error">Error de carga</Badge>
                    <p className="text-sm font-medium text-canvas">
                      No se pudo abrir la vista previa remota.
                    </p>
                    <p className="text-xs text-canvas/75 max-w-xs leading-relaxed">
                      {urlError}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setUrlReloadTick((t) => t + 1)}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Reintentar
                    </Button>
                  </div>
                ) : signedUrl?.location === "remote" ? (
                  isVideo ? (
                    <video
                      key={signedUrl.url}
                      src={signedUrl.url}
                      poster={posterUrl}
                      controls
                      playsInline
                      className="aspect-[9/16] max-h-[520px] w-full object-contain bg-ink"
                    />
                  ) : (
                    <img
                      src={signedUrl.url}
                      alt={content.title}
                      className="aspect-[4/5] max-h-[520px] w-full object-cover"
                    />
                  )
                ) : (
                  <div className="aspect-[9/14] max-h-[480px] flex flex-col items-center justify-center p-6 text-center space-y-3 bg-[#241f1c]">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-canvas">
                      <HardDrive className="h-6 w-6" />
                    </div>
                    <Badge variant="warn">Solo en local</Badge>
                    <p className="text-sm font-medium text-canvas">
                      Esta revisión está almacenada únicamente en tu equipo local.
                    </p>
                    <p className="text-xs text-canvas/75 max-w-xs leading-relaxed">
                      El archivo aún no se ha sincronizado en almacenamiento remoto.
                      {signedUrl?.location === "local" && signedUrl.deviceId ? (
                        <>
                          {" "}
                          Equipo: <code className="font-mono">{signedUrl.deviceId}</code>
                        </>
                      ) : null}
                    </p>
                  </div>
                )}
              </div>

              {activeDeliverable ? (
                <div className="p-4 border-t border-border bg-panel flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                  <span>
                    {activeDeliverable.kind === "final" ? "Máster final" : "Preview"} ·{" "}
                    {activeDeliverable.width}×{activeDeliverable.height}
                    {activeDeliverable.durationSec
                      ? ` · ${formatDuration(activeDeliverable.durationSec)}`
                      : ""}
                  </span>
                  <span>
                    {formatBytes(activeDeliverable.sizeBytes)}
                    {activeDeliverable.encoder ? ` · ${activeDeliverable.encoder}` : ""}
                  </span>
                </div>
              ) : null}
            </Card>

            {/* Copy card */}
            {content.copy.caption ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Copy propuesto</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5 text-sm">
                  <p className="leading-relaxed text-ink">{content.copy.caption}</p>
                  {content.copy.hashtags.length > 0 ? (
                    <p className="text-xs text-accent font-medium">
                      {content.copy.hashtags.join(" ")}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            ) : null}
          </div>

          {/* Right: Actions, QA Checks, Applied Rules, Past feedback & Jobs */}
          <div className="lg:col-span-7 space-y-5">
            {/* Primary decision card */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">
                  Decisión sobre revisión v{activeRevision.number}
                </CardTitle>
                <CardDescription>
                  Aprueba esta versión para habilitar el render final desde los originales, o pide
                  cambios concretos para generar v{activeRevision.number + 1}.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {actionError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-[#ecc0c0] bg-error-soft p-3 text-sm text-error"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{actionError}</span>
                  </div>
                ) : null}

                {actionMessage ? (
                  <div
                    role="status"
                    className="rounded-lg border border-[#bdd9ca] bg-ok-soft p-3 text-sm text-ink"
                  >
                    {actionMessage}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="success"
                    disabled={actionBusy || isApprovedRevision}
                    onClick={() => void handleApprove()}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {isApprovedRevision
                      ? `Versión v${activeRevision.number} aprobada`
                      : "Aprobar esta versión"}
                  </Button>

                  {isApprovedRevision || content.status === "approved" ? (
                    <Button
                      variant="primary"
                      disabled={actionBusy || content.status === "final_ready"}
                      onClick={() => void handleRenderFinal()}
                    >
                      <Sparkles className="h-4 w-4" />
                      {content.status === "final_ready"
                        ? "Versión final lista"
                        : "Renderizar versión final"}
                    </Button>
                  ) : null}
                </div>

                {/* Live jobs linked to this content */}
                {relatedJobs.length > 0 ? (
                  <div className="space-y-2 pt-2 border-t border-border">
                    <p className="text-xs font-medium text-ink-muted">
                      Progreso de trabajos de esta pieza
                    </p>
                    {relatedJobs.slice(0, 3).map((job) => (
                      <div
                        key={job.id}
                        className="rounded-lg border border-border bg-canvas p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-ink">
                            {JOB_TYPE_LABELS[job.type] ?? job.type}
                          </span>
                          <JobStatusBadge status={job.status} />
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-accent transition-all"
                            style={{ width: `${Math.round(job.progress * 100)}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-ink-muted">
                          {job.progressLabel ?? "Procesando"} · {Math.round(job.progress * 100)}%
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}
                {!api.isMock && content.currentRevisionId === activeRevision.id && content.status === "rendering" && previewJob?.status === "failed" ? (
                  <Button type="button" variant="outline" disabled={actionBusy} onClick={() => void retryPreview()}>
                    Reintentar vista previa
                  </Button>
                ) : null}

                {/* Previous feedback recorded on this revision */}
                {activeRevision.feedback ? (
                  <div className="rounded-xl border border-[#ebd2a2] bg-warn-soft/65 p-3.5 text-xs space-y-1">
                    <p className="font-medium text-ink">
                      Corrección registrada en v{activeRevision.number}
                    </p>
                    <p className="text-ink-muted leading-relaxed">
                      «{activeRevision.feedback}»
                    </p>
                  </div>
                ) : null}

                {content.currentRevisionId === activeRevision.id && content.status === "in_review" ? (
                  <div className="pt-3 border-t border-border">
                    <FeedbackForm
                      revisionId={activeRevision.id}
                      revisionNumber={activeRevision.number}
                      disabled={actionBusy}
                      onSubmitFeedback={async (payload) => {
                        const res = await api.sendFeedback(content.id, payload);
                        const job = api.isMock || !activeRevision.editPlan ? res.job : await prepareRevision(payload.revisionId);
                        if (api.isMock || !job) {
                          await loadContent(true);
                          onDataChanged?.();
                        }
                        return { ...res, job };
                      }}
                    />
                  </div>
                ) : null}
                {!api.isMock && content.currentRevisionId === activeRevision.id && content.status === "changes_requested" && activeRevision.editPlan ? (
                  <RevisionRecovery key={activeRevision.id} plan={activeRevision.editPlan} rules={rules} busy={actionBusy}
                    onGenerate={async (plan) => { await prepareRevision(activeRevision.id, plan); }} />
                ) : null}
              </CardContent>
            </Card>

            {/* QA checks */}
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-ok" />
                    Control de calidad (QA)
                  </CardTitle>
                  {qa ? (
                    <Badge variant={qa.passed ? "ok" : "error"}>
                      {qa.passed ? "Superado" : "Requiere atención"}
                    </Badge>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {qa && qa.checks.length > 0 ? (
                  qa.checks.map((check, i) => (
                    <div
                      key={`${check.name}-${i}`}
                      className="flex items-start gap-2.5 rounded-lg border border-border bg-canvas p-3 text-xs"
                    >
                      {check.passed ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-ok mt-0.5" />
                      ) : check.severity === "warning" ? (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-warn mt-0.5" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-error mt-0.5" />
                      )}
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-medium text-ink">{check.name}</p>
                        {check.detail ? (
                          <p className="text-ink-muted leading-relaxed">{check.detail}</p>
                        ) : null}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-ink-muted">
                    Todavía no hay comprobaciones QA registradas para esta revisión.
                  </p>
                )}
              </CardContent>
            </Card>

            {/* Rules applied */}
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base flex items-center gap-2">
                    <BookMarked className="h-4 w-4 text-accent" />
                    Reglas del negocio aplicadas ({appliedRuleIds.length})
                  </CardTitle>
                  <Link
                    href="/app/rules"
                    className="text-xs font-medium text-accent hover:text-accent-hover"
                  >
                    Ver todas
                  </Link>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {appliedRuleIds.length === 0 ? (
                  <p className="text-xs text-ink-muted">
                    No se declararon reglas específicas en el plan de edición de esta revisión.
                  </p>
                ) : (
                  appliedRuleIds.map((ruleId) => {
                    const rule = ruleMap.get(ruleId);
                    return (
                      <div
                        key={ruleId}
                        className="rounded-lg border border-border bg-canvas px-3 py-2.5 text-xs flex items-start justify-between gap-3"
                      >
                        <p className="text-ink leading-relaxed">
                          {rule?.text ?? `Regla ${ruleId}`}
                        </p>
                        {rule ? (
                          <Badge
                            variant={
                              rule.source.kind === "correction" ? "accent" : "neutral"
                            }
                            className="shrink-0"
                          >
                            {rule.source.kind === "correction"
                              ? "Aprendida"
                              : rule.source.kind === "onboarding"
                                ? "Onboarding"
                                : "Manual"}
                          </Badge>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            {/* Storyboard */}
            {activeRevision.storyboardPaths.length > 0 ? (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Film className="h-4 w-4 text-ink-subtle" />
                    Fotogramas clave
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {storyboardUrls.length > 0 ? (
                    <div className="grid grid-cols-3 gap-2.5">
                      {storyboardUrls.map((src, i) => (
                        <img
                          key={`${src}-${i}`}
                          src={src}
                          alt={`Fotograma ${i + 1}`}
                          className="aspect-[4/5] w-full rounded-lg border border-border object-cover bg-muted"
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-ink-muted">
                      Los {activeRevision.storyboardPaths.length} fotogramas del storyboard están
                      disponibles solo en el equipo local.
                    </p>
                  )}
                </CardContent>
              </Card>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
