"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  BookMarked,
  CheckCircle2,
  Download,
  Film,
  HardDrive,
  ListVideo,
  MessageSquarePlus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import type {
  ContentItem,
  Deliverable,
  EditPlan,
  Job,
  JobHandle,
  JobStatus,
  Revision,
  StyleRule,
} from "@mos/schemas";
import { api, ApiClientError } from "@/lib/api";
import { useSignedMedia } from "@/hooks/use-signed-media";
import { isExpired } from "@/lib/signed-media";
import {
  cn,
  formatBytes,
  formatDateShort,
  JOB_STATUS_LABELS,
  JOB_TYPE_LABELS,
  PLATFORM_LABELS,
} from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FeedbackForm } from "./feedback-form.tsx";
import { RevisionRecovery } from "./revision-recovery.tsx";
import {
  ContentKindBadge,
  EntityStatusBadge,
  ErrorBanner,
  formatDurationPrecise,
  formatQaCheckName,
  LoadingSkeleton,
  studioDemoImagePath,
  TechnicalDetailDisclosure,
} from "./ui-primitives.tsx";

function isRenderInProgress(status: JobStatus) {
  return status === "queued" || status === "analyzing" || status === "processing";
}

function approvalBlocker(revision: Revision | null) {
  const preview = revision?.preview;
  if (
    !preview ||
    preview.revisionId !== revision.id ||
    preview.kind !== "preview" ||
    preview.sizeBytes <= 0 ||
    (!preview.path && !preview.objectKey)
  ) {
    return "Genera la vista previa antes de aprobar la revisión.";
  }
  if (!preview.qa) return "Falta el control de calidad de la vista previa.";
  if (preview.qa.fileSha256 && preview.qa.fileSha256 !== preview.sha256) {
    return "El control de calidad corresponde a otros bytes. Genera y revisa una vista previa nueva.";
  }
  if (
    !preview.qa.passed ||
    preview.qa.checks.some((check) => !check.passed && check.severity === "blocker")
  ) {
    return "La vista previa tiene controles de calidad fallidos.";
  }
}

function MasterDownload({ file }: { file: Deliverable }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const pending = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => pending.current?.abort(), []);

  const download = async () => {
    if (pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setError(null);
    try {
      const media = await api.deliverableUrl(file.id);
      if (request.signal.aborted) return;
      if (media.location !== "remote") {
        setError("El máster solo está disponible en el equipo vinculado.");
        return;
      }
      if (isExpired(media.expiresAt)) {
        setError("El enlace de descarga ha caducado. Vuelve a intentarlo.");
        return;
      }
      const response = await fetch(media.url, {
        signal: request.signal,
        referrerPolicy: "no-referrer",
      });
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      if (request.signal.aborted) return;
      if (!blob.size) throw new Error();

      const extension = file.mime === "image/jpeg" ? "jpg" : file.mime.split("/")[1];
      const url = URL.createObjectURL(blob);
      const revokeObjectURL = URL.revokeObjectURL.bind(URL);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${file.id}.${extension && /^[a-z0-9]+$/i.test(extension) ? extension : "bin"}`;
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        setTimeout(() => revokeObjectURL(url), 1_000);
      }
    } catch {
      if (!request.signal.aborted) {
        setError("No se pudo descargar el máster. Vuelve a intentarlo.");
      }
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => void download()}
      >
        <Download className="h-3.5 w-3.5" />
        {busy ? "Preparando descarga…" : "Descargar máster"}
      </Button>
      {error ? (
        <p role="alert" className="text-xs text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface ContentDetailProps {
  contentId: string;
  businessId: string;
  rules: StyleRule[];
  jobs: Job[];
  initialRevisionId?: string;
  standalone?: boolean;
  onDataChanged?: () => void;
}

type InspectorTab = "qa" | "rules" | "storyboard" | "plan";

export function ContentDetail({
  contentId,
  businessId,
  rules,
  jobs,
  initialRevisionId,
  standalone = false,
  onDataChanged,
}: ContentDetailProps) {
  const [content, setContent] = React.useState<ContentItem | null>(null);
  const [revisions, setRevisions] = React.useState<Revision[]>([]);
  const [selectedRevId, setSelectedRevId] = React.useState<string | null>(
    initialRevisionId ?? null
  );
  const [compareOpen, setCompareOpen] = React.useState(false);
  const [showRequestChanges, setShowRequestChanges] = React.useState(false);
  const [inspectorTab, setInspectorTab] = React.useState<InspectorTab>("qa");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionBusy, setActionBusy] = React.useState(false);
  const [actionMessage, setActionMessage] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [submittedFinal, setSubmittedFinal] = React.useState<
    (JobHandle & { revisionId: string }) | null
  >(null);

  const contentRequest = React.useRef(0);
  const mutationInFlight = React.useRef(false);
  const mounted = React.useRef(false);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const loadContent = React.useCallback(
    async (silent = false) => {
      const request = ++contentRequest.current;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const data = await api.getContent(contentId);
        if (request !== contentRequest.current) return;
        if (data.content.id !== contentId || data.content.businessId !== businessId) {
          setContent(null);
          setRevisions([]);
          throw new Error(
            "Esta pieza pertenece a otro negocio. Selecciona su negocio para revisarla."
          );
        }
        const sortedRevisions = data.revisions
          .filter((revision) => revision.contentId === contentId)
          .sort((a, b) => a.number - b.number);
        setContent(data.content);
        setRevisions(sortedRevisions);
      } catch (err) {
        if (request === contentRequest.current) {
          setError(
            err instanceof Error ? err.message : "No se pudo cargar el contenido."
          );
        }
      } finally {
        if (request === contentRequest.current) setLoading(false);
      }
    },
    [businessId, contentId]
  );

  const jobVersion = jobs
    .filter((job) => job.input.contentId === contentId || job.id === submittedFinal?.jobId)
    .map((job) => `${job.id}:${job.status}`)
    .sort()
    .join(",");

  React.useEffect(() => {
    void loadContent(true);
    return () => {
      contentRequest.current++;
    };
  }, [loadContent, jobVersion]);

  const activeRevision =
    revisions.find((item) => item.id === selectedRevId) ??
    revisions.find((item) => item.id === content?.currentRevisionId) ??
    revisions.at(-1) ??
    null;
  const activeDeliverable = activeRevision?.final ?? activeRevision?.preview ?? null;
  const deliverableId = activeDeliverable?.id;
  const loadPreview = React.useCallback(
    () => api.deliverableUrl(deliverableId!),
    [deliverableId, activeDeliverable?.objectKey, activeDeliverable?.location]
  );
  const {
    state: media,
    retry: retryMedia,
    reportMediaError,
  } = useSignedMedia(deliverableId ? loadPreview : null);
  const signedUrl = media.status === "ready" ? media.media : null;

  const relatedJobs = React.useMemo(
    () =>
      jobs.filter(
        (j) =>
          j.input.contentId === contentId ||
          (activeRevision && j.input.revisionId === activeRevision.id)
      ),
    [jobs, contentId, activeRevision]
  );

  const previewJob = relatedJobs
    .filter(
      (job) =>
        job.type === "render_preview" && job.input.revisionId === activeRevision?.id
    )
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

  const retryPreview = async () => {
    if (!content || !activeRevision || !previewJob || mutationInFlight.current) return;
    mutationInFlight.current = true;
    setActionBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const handle = await api.createJob({
        businessId: content.businessId,
        compute: "local",
        type: "render_preview",
        input: { revisionId: activeRevision.id },
        idempotencyKey: previewJob.idempotencyKey,
      });
      if (handle.status === "failed") {
        throw new Error("El trabajo sigue en estado fallido.");
      }
      setActionMessage("El trabajo de vista previa se ha vuelto a solicitar.");
      await loadContent(true);
      onDataChanged?.();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "No se pudo reintentar la vista previa."
      );
    } finally {
      mutationInFlight.current = false;
      setActionBusy(false);
    }
  };

  const isCurrentRevision = Boolean(
    activeRevision && content?.currentRevisionId === activeRevision.id
  );
  const isApprovedRevision = Boolean(
    activeRevision && content?.approvedRevisionId === activeRevision.id
  );
  const reviewBlocker = approvalBlocker(activeRevision);
  const canApprove =
    isCurrentRevision && content?.status === "in_review" && !reviewBlocker;
  const canCorrect =
    isCurrentRevision &&
    (content?.status === "in_review" || content?.status === "changes_requested");
  const canRequestNewIteration =
    isCurrentRevision &&
    !activeRevision?.feedback &&
    (content?.status === "approved" || content?.status === "final_ready");
  const trackedFinal =
    submittedFinal && submittedFinal.revisionId === activeRevision?.id
      ? submittedFinal
      : null;
  const trackedJob =
    trackedFinal && jobs.find((job) => job.id === trackedFinal.jobId);
  const finalInProgress = trackedFinal
    ? isRenderInProgress(trackedJob?.status ?? trackedFinal.status)
    : relatedJobs.some(
        (job) =>
          job.type === "render_final" &&
          job.input.revisionId === activeRevision?.id &&
          isRenderInProgress(job.status)
      );
  const visibleJobs = trackedJob
    ? [trackedJob, ...relatedJobs.filter((job) => job.id !== trackedJob.id)]
    : relatedJobs;
  const activeOrFailedJobs = visibleJobs.filter(
    (job) => isRenderInProgress(job.status) || job.status === "failed"
  );
  const canRenderFinal =
    isCurrentRevision &&
    isApprovedRevision &&
    (content?.status === "approved" || content?.status === "final_ready");

  const handleApprove = async () => {
    if (!content || !activeRevision || !canApprove || mutationInFlight.current) return;
    mutationInFlight.current = true;
    setActionBusy(true);
    setActionMessage(null);
    setActionError(null);
    try {
      const updated = await api.approve(content.id, activeRevision.id);
      if (
        updated.id !== contentId ||
        updated.businessId !== businessId ||
        updated.approvedRevisionId !== activeRevision.id
      ) {
        throw new Error("La API no confirmó la aprobación de esta revisión.");
      }
      setContent(updated);
      setShowRequestChanges(false);
      setActionMessage(
        `Revisión v${activeRevision.number} aprobada. Ya puedes lanzar el render final.`
      );
      if (mounted.current) onDataChanged?.();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        const messages: Record<string, string> = {
          preview_required: "Genera la vista previa antes de aprobar la revisión.",
          qa_failed:
            "La vista previa requiere un control de calidad aprobado que corresponda a sus bytes.",
          stale_revision: "La revisión seleccionada ya no es la actual.",
        };
        setActionError(messages[err.code] ?? err.message);
        if (mounted.current) await loadContent(true);
      } else {
        setActionError(
          err instanceof Error ? err.message : "No se pudo aprobar la revisión."
        );
      }
    } finally {
      mutationInFlight.current = false;
      setActionBusy(false);
    }
  };

  const handleRenderFinal = async () => {
    if (
      !activeRevision ||
      !canRenderFinal ||
      finalInProgress ||
      api.isMock ||
      mutationInFlight.current
    ) {
      return;
    }
    mutationInFlight.current = true;
    setActionBusy(true);
    setActionMessage(null);
    setActionError(null);
    try {
      const handle = await api.renderFinal(activeRevision.id);
      setSubmittedFinal({ ...handle, revisionId: activeRevision.id });
      if (handle.status === "failed" || handle.status === "cancelled") {
        setActionError(
          `El render final no se reanudó. Estado del trabajo ${handle.jobId}: ${JOB_STATUS_LABELS[handle.status]}.`
        );
      } else {
        setActionMessage(
          `La API devolvió el trabajo ${handle.jobId} con estado: ${JOB_STATUS_LABELS[handle.status]}.`
        );
      }
      if (mounted.current) await loadContent(true);
      if (mounted.current) onDataChanged?.();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "No se pudo lanzar el render final."
      );
    } finally {
      mutationInFlight.current = false;
      setActionBusy(false);
    }
  };

  const prepareRevision = async (revisionId: string, editPlan?: EditPlan) => {
    setActionBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const { revision, job } = await api.reviseContent(contentId, {
        revisionId,
        editPlan,
      });
      await loadContent(true);
      setSelectedRevId(revision.id);
      setActionMessage(
        `Revisión v${revision.number} creada. Consulta el estado del trabajo de vista previa.`
      );
      onDataChanged?.();
      return job;
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "La corrección está guardada. Vuelve a preparar la revisión."
      );
    } finally {
      setActionBusy(false);
    }
  };

  if (loading && !content) {
    return <LoadingSkeleton rows={4} />;
  }

  if (error || !content) {
    return (
      <ErrorBanner
        message={error ?? "Contenido no encontrado."}
        onRetry={() => void loadContent()}
      />
    );
  }

  const ruleMap = new Map(rules.map((r) => [r.id, r]));
  const appliedRuleIds = activeRevision?.editPlan?.rulesApplied ?? [];
  const qa = activeDeliverable?.qa;
  const qaTotal = qa?.checks.length ?? 0;
  const qaPassedCount = qa?.checks.filter((c) => c.passed).length ?? 0;
  const qaWarnings = qa?.checks.filter((c) => !c.passed && c.severity === "warning") ?? [];
  const qaBlockers = qa?.checks.filter((c) => !c.passed && c.severity === "blocker") ?? [];
  const qaOrderedChecks = qa
    ? [...qaBlockers, ...qaWarnings, ...qa.checks.filter((c) => c.passed)]
    : [];

  const isVideo =
    activeDeliverable?.mime.startsWith("video/") ?? content.kind === "reel";
  const posterSrc = api.isMock
    ? studioDemoImagePath(activeRevision?.posterPath)
    : undefined;

  const firstRev = revisions[0];
  const latestRev = revisions.at(-1);
  const canCompare = revisions.length >= 2 && firstRev && latestRev && firstRev.id !== latestRev.id;

  return (
    <div className="space-y-5">
      {/* Piece Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <EntityStatusBadge domain="content" status={content.status} />
            <ContentKindBadge kind={content.kind} />
            {content.platforms.map((pl) => (
              <Badge key={pl} variant="neutral">
                {PLATFORM_LABELS[pl] ?? pl}
              </Badge>
            ))}
          </div>
          {standalone ? (
            <h1 className="font-display text-2xl sm:text-[1.75rem] font-semibold tracking-[-0.02em] text-ink leading-tight">
              {content.title}
            </h1>
          ) : (
            <h2 className="font-sans text-xl sm:text-2xl font-semibold tracking-[-0.015em] text-ink leading-tight">
              {content.title}
            </h2>
          )}
          {content.concept ? (
            <p className="text-sm text-ink-muted leading-relaxed max-w-2xl">
              {content.concept}
            </p>
          ) : null}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadContent(true)}
          disabled={actionBusy}
          className="shrink-0 self-start"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Actualizar
        </Button>
      </div>

      {/* Revision selector & v1/v2 comparison trigger */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-panel px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-ink-muted mr-1">Versiones</span>
          {revisions.map((rev) => {
            const active = rev.id === activeRevision?.id;
            const approved = content.approvedRevisionId === rev.id;
            const dur = (rev.final ?? rev.preview)?.durationSec;
            const hasFinal = Boolean(rev.final);
            return (
              <button
                key={rev.id}
                type="button"
                disabled={actionBusy}
                aria-pressed={active}
                onClick={() => {
                  setActionError(null);
                  setActionMessage(null);
                  setShowRequestChanges(false);
                  setSelectedRevId(rev.id === content.currentRevisionId ? null : rev.id);
                }}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  active
                    ? "border-accent bg-accent-soft/50 text-ink"
                    : "border-border bg-canvas text-ink-muted hover:bg-muted/70 hover:text-ink"
                )}
              >
                <span className="font-mono font-semibold text-ink">v{rev.number}</span>
                {dur !== undefined ? (
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                    {formatDurationPrecise(dur)}
                  </span>
                ) : null}
                {approved ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-0.5 text-[11px] font-medium text-ok">
                    {hasFinal ? "Final" : "Aprobada"}
                  </span>
                ) : rev.feedback ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 text-[11px] font-medium text-warn">
                    Con cambios
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {canCompare ? (
          <Button
            type="button"
            variant={compareOpen ? "secondary" : "outline"}
            size="sm"
            aria-expanded={compareOpen}
            onClick={() => setCompareOpen((prev) => !prev)}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Comparar v{firstRev.number} y v{latestRev.number}
          </Button>
        ) : null}
      </div>

      {/* Inline side-by-side comparison panel */}
      {compareOpen && canCompare ? (
        <RevisionComparePanel
          base={firstRev}
          next={latestRev}
          activeRevisionId={activeRevision?.id}
          onSelect={(revId) =>
            setSelectedRevId(revId === content.currentRevisionId ? null : revId)
          }
        />
      ) : null}

      {activeRevision ? (
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          {/* Left: 9:16 Protagonist Player + Caption */}
          <div className="lg:col-span-5 space-y-4">
            <Card className="overflow-hidden">
              <div className="bg-[#161311] text-canvas">
                {activeDeliverable && media.status === "loading" ? (
                  <div className="aspect-[9/16] max-h-[560px] mx-auto flex items-center justify-center text-xs text-canvas/70">
                    Cargando vista previa…
                  </div>
                ) : media.status === "error" ? (
                  <div className="aspect-[9/14] max-h-[480px] flex flex-col items-center justify-center p-6 text-center space-y-3 bg-[#1f1a17]">
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-error/20 text-error">
                      <AlertCircle className="h-5 w-5" />
                    </div>
                    <Badge variant="error">Error de carga</Badge>
                    <p className="text-sm font-medium text-canvas">
                      No se pudo abrir la vista previa remota.
                    </p>
                    <p className="text-xs text-canvas/75 max-w-xs leading-relaxed">
                      {media.message}
                    </p>
                    <Button type="button" variant="outline" size="sm" onClick={retryMedia}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      Reintentar
                    </Button>
                  </div>
                ) : signedUrl?.location === "remote" ? (
                  isVideo ? (
                    <video
                      key={signedUrl.url}
                      src={signedUrl.url}
                      poster={posterSrc}
                      onError={reportMediaError}
                      controls
                      playsInline
                      preload="metadata"
                      className="aspect-[9/16] max-h-[560px] w-full object-contain bg-[#161311]"
                    />
                  ) : (
                    <img
                      src={signedUrl.url}
                      alt={content.title}
                      onError={reportMediaError}
                      referrerPolicy="no-referrer"
                      className="aspect-[4/5] max-h-[560px] w-full object-cover"
                    />
                  )
                ) : !activeDeliverable ? (
                  <div className="aspect-[9/14] max-h-[420px] flex items-center justify-center p-6 text-center text-sm text-canvas/80">
                    Esta revisión todavía no tiene un archivo de vista previa.
                  </div>
                ) : (
                  <div className="aspect-[9/14] max-h-[480px] flex flex-col items-center justify-center p-6 text-center space-y-3 bg-[#1f1a17]">
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-canvas">
                      <HardDrive className="h-5 w-5" />
                    </div>
                    <Badge variant="warn">Solo en local</Badge>
                    <p className="text-sm font-medium text-canvas">
                      Esta revisión está almacenada únicamente en tu equipo local.
                    </p>
                    <p className="text-xs text-canvas/75 max-w-xs leading-relaxed">
                      El archivo aún no se ha sincronizado en almacenamiento remoto.
                    </p>
                  </div>
                )}
              </div>

              {activeDeliverable ? (
                <div className="border-t border-border bg-panel px-4 py-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-ink">
                      <span className="font-sans font-medium text-ink">
                        {activeDeliverable.kind === "final" ? "Máster final" : "Preview"}
                      </span>
                      <span className="text-border">·</span>
                      <span>
                        {activeDeliverable.width}×{activeDeliverable.height}
                      </span>
                      {activeDeliverable.durationSec !== undefined ? (
                        <>
                          <span className="text-border">·</span>
                          <span>{formatDurationPrecise(activeDeliverable.durationSec)}</span>
                        </>
                      ) : null}
                    </div>
                    <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                      {formatBytes(activeDeliverable.sizeBytes)}
                      {activeDeliverable.encoder ? ` · ${activeDeliverable.encoder}` : ""}
                    </span>
                  </div>

                  {activeDeliverable.kind === "final" &&
                  isApprovedRevision &&
                  signedUrl?.location !== "local" ? (
                    <MasterDownload key={activeDeliverable.id} file={activeDeliverable} />
                  ) : null}
                </div>
              ) : null}
            </Card>

            {/* Lightweight copy block */}
            {content.copy.caption ? (
              <div className="rounded-xl border border-border bg-panel p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink-muted">Copy propuesto</span>
                  {activeRevision.editPlan?.subtitles?.enabled ? (
                    <span className="font-mono text-[11px] text-ink-subtle uppercase">
                      Subtítulos {activeRevision.editPlan.subtitles.style} ·{" "}
                      {activeRevision.editPlan.subtitles.language}
                    </span>
                  ) : null}
                </div>
                <p
                  lang={activeRevision.editPlan?.subtitles?.language}
                  className="text-sm text-ink leading-relaxed"
                >
                  {content.copy.caption}
                </p>
                {content.copy.hashtags.length > 0 ? (
                  <p className="text-xs text-accent font-medium">
                    {content.copy.hashtags.join(" ")}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Right: Decision first, Secondary Inspector (QA / Rules / Storyboard / Plan), Technical details */}
          <div className="lg:col-span-7 space-y-5">
            {/* 1. Decision Card */}
            <Card>
              <CardContent className="p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <h3 className="font-sans text-base font-semibold text-ink">
                      Decisión · Revisión v{activeRevision.number}
                    </h3>
                    <p className="text-xs text-ink-muted">
                      Creada el {formatDateShort(activeRevision.createdAt)}
                      {activeRevision.editPlan
                        ? ` · ${activeRevision.editPlan.clips.length} clips · ${appliedRuleIds.length} reglas`
                        : ""}
                    </p>
                  </div>
                  {qa ? (
                    <Badge
                      variant={
                        qaBlockers.length > 0
                          ? "error"
                          : qaWarnings.length > 0
                            ? "warn"
                            : "ok"
                      }
                      className="font-mono text-[11px]"
                    >
                      QA {qaPassedCount}/{qaTotal}
                      {qaWarnings.length > 0 ? ` · ${qaWarnings.length} aviso` : ""}
                    </Badge>
                  ) : null}
                </div>

                {actionError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-[#ecc0c0] bg-error-soft p-3 text-xs text-error"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{actionError}</span>
                  </div>
                ) : null}

                {actionMessage ? (
                  <div
                    role="status"
                    className="rounded-lg border border-[#bdd9ca] bg-ok-soft p-3 text-xs text-ink"
                  >
                    {actionMessage}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="success"
                    size="sm"
                    disabled={actionBusy || !canApprove}
                    onClick={() => void handleApprove()}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {isApprovedRevision
                      ? `Versión v${activeRevision.number} aprobada`
                      : "Aprobar esta versión"}
                  </Button>

                  {canRenderFinal ? (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={
                        actionBusy ||
                        finalInProgress ||
                        content.status === "final_ready" ||
                        api.isMock
                      }
                      onClick={() => void handleRenderFinal()}
                    >
                      <Sparkles className="h-4 w-4" />
                      {content.status === "final_ready"
                        ? "Versión final lista"
                        : finalInProgress
                          ? "Render final en curso"
                          : "Renderizar versión final"}
                    </Button>
                  ) : null}

                  {canRequestNewIteration ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-expanded={showRequestChanges}
                      onClick={() => setShowRequestChanges((prev) => !prev)}
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                      Pedir cambios
                    </Button>
                  ) : null}
                </div>

                {api.isMock && canRenderFinal && content.status !== "final_ready" ? (
                  <p className="text-xs text-ink-subtle">
                    El render final requiere un equipo vinculado a la API real.
                  </p>
                ) : null}
                {!isCurrentRevision ? (
                  <p className="text-xs text-ink-subtle">
                    Estás consultando una versión del historial. Selecciona la versión más reciente para aprobar o pedir cambios.
                  </p>
                ) : null}
                {isCurrentRevision && content.status === "in_review" && reviewBlocker ? (
                  <p className="text-xs text-warn">{reviewBlocker}</p>
                ) : null}

                {/* Active or failed jobs linked to this piece */}
                {activeOrFailedJobs.length > 0 ? (
                  <div className="space-y-2 pt-3 border-t border-border">
                    <p className="text-xs font-medium text-ink-muted">
                      Trabajos en curso de esta pieza
                    </p>
                    {activeOrFailedJobs.slice(0, 3).map((job) => (
                      <div
                        key={job.id}
                        className="rounded-lg border border-border bg-canvas p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-ink">
                            {JOB_TYPE_LABELS[job.type] ?? job.type}
                          </span>
                          <EntityStatusBadge domain="job" status={job.status} />
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-accent transition-all"
                            style={{ width: `${Math.round(job.progress * 100)}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-ink-muted">
                          {job.error?.message ??
                            job.progressLabel ??
                            JOB_STATUS_LABELS[job.status]}{" "}
                          ·{" "}
                          <span className="font-mono tabular-nums">
                            {Math.round(job.progress * 100)}%
                          </span>
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}

                {!api.isMock &&
                content.currentRevisionId === activeRevision.id &&
                content.status === "rendering" &&
                previewJob?.status === "failed" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={actionBusy}
                    onClick={() => void retryPreview()}
                  >
                    Reintentar vista previa
                  </Button>
                ) : null}

                {/* Recorded feedback (e.g. v1 correction) OR interactive feedback form */}
                {activeRevision.feedback ? (
                  <div className="rounded-xl border border-[#ebd2a2] bg-warn-soft/65 p-3.5 text-xs space-y-2">
                    <p className="font-medium text-ink">
                      Corrección registrada en v{activeRevision.number}
                    </p>
                    <p className="text-ink leading-relaxed">«{activeRevision.feedback}»</p>
                    {activeRevision.learnedRuleIds.map((id) => {
                      const rule = ruleMap.get(id);
                      return rule ? (
                        <div
                          key={id}
                          className="flex flex-wrap items-start justify-between gap-2 border-t border-[#ebd2a2]/80 pt-2"
                        >
                          <p className="text-ink-muted leading-relaxed">
                            <span className="font-medium text-ink">Regla guardada:</span> «
                            {rule.text}»
                          </p>
                          <Link
                            href="/app/rules"
                            className="font-medium text-accent hover:text-accent-hover shrink-0"
                          >
                            Ver en Reglas
                          </Link>
                        </div>
                      ) : null;
                    })}
                    {isCurrentRevision && content.status === "changes_requested" ? (
                      <div className="space-y-1.5 border-t border-[#ebd2a2]/80 pt-2">
                        <p className="text-ink-muted">
                          Ejecución pendiente. La siguiente revisión aparecerá aquí cuando esté disponible.
                        </p>
                        {api.isMock ? (
                          <p className="text-ink-subtle">
                            En modo demostración puedes revisar el historial de v1 y v2.
                          </p>
                        ) : (
                          <details>
                            <summary className="cursor-pointer font-medium text-accent">
                              Continuar revisión con el agente local
                            </summary>
                            <p className="mt-1.5 text-ink-muted">
                              Sincroniza el repositorio vinculado y pide al agente que prepare una vista previa para esta pieza respetando la corrección registrada.
                            </p>
                            <Link
                              href="/app/settings"
                              className="mt-1 inline-block font-medium text-accent"
                            >
                              Abrir vinculación del repositorio
                            </Link>
                          </details>
                        )}
                      </div>
                    ) : null}
                  </div>
                ) : canCorrect || showRequestChanges ? (
                  <div className="pt-3 border-t border-border">
                    <FeedbackForm
                      key={activeRevision.id}
                      revisionId={activeRevision.id}
                      revisionNumber={activeRevision.number}
                      disabled={actionBusy}
                      onCancel={
                        showRequestChanges && !canCorrect
                          ? () => setShowRequestChanges(false)
                          : undefined
                      }
                      onSubmitFeedback={async (payload) => {
                        if (mutationInFlight.current) {
                          throw new Error("Espera a que termine la operación en curso.");
                        }
                        mutationInFlight.current = true;
                        setActionBusy(true);
                        try {
                          const res = await api.sendFeedback(content.id, payload);
                          if (!api.isMock && activeRevision.editPlan && mounted.current) {
                            const job = await prepareRevision(payload.revisionId);
                            if (job) return { ...res, job };
                          }
                          if (res.job) {
                            setActionMessage(
                              `Trabajo de revisión registrado (${res.job.jobId}).`
                            );
                          }
                          setShowRequestChanges(false);
                          if (mounted.current) await loadContent(true);
                          if (mounted.current) onDataChanged?.();
                          return res;
                        } finally {
                          mutationInFlight.current = false;
                          setActionBusy(false);
                        }
                      }}
                    />
                  </div>
                ) : null}

                {!api.isMock &&
                content.currentRevisionId === activeRevision.id &&
                content.status === "changes_requested" &&
                activeRevision.editPlan ? (
                  <RevisionRecovery
                    key={activeRevision.id}
                    plan={activeRevision.editPlan}
                    rules={rules}
                    busy={actionBusy}
                    onGenerate={async (plan) => {
                      await prepareRevision(activeRevision.id, plan);
                    }}
                  />
                ) : null}
              </CardContent>
            </Card>

            {/* 2. Unified Secondary Inspector (QA / Rules / Storyboard / Plan) */}
            <Card className="overflow-hidden">
              <div
                role="tablist"
                aria-label="Inspección técnica de la revisión"
                className="flex flex-wrap items-center gap-1 border-b border-border bg-canvas/70 px-3 py-2"
              >
                {(
                  [
                    {
                      id: "qa",
                      label: "Control QA",
                      badge: qa ? `${qaPassedCount}/${qaTotal}` : undefined,
                      icon: ShieldCheck,
                    },
                    {
                      id: "rules",
                      label: "Reglas aplicadas",
                      badge: String(appliedRuleIds.length),
                      icon: BookMarked,
                    },
                    {
                      id: "storyboard",
                      label: "Fotogramas",
                      badge: String(activeRevision.storyboardPaths.length),
                      icon: Film,
                    },
                    {
                      id: "plan",
                      label: "Plan de edición",
                      badge: activeRevision.editPlan
                        ? `${activeRevision.editPlan.clips.length} clips`
                        : undefined,
                      icon: ListVideo,
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = inspectorTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setInspectorTab(item.id)}
                      className={cn(
                        "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer",
                        active
                          ? "bg-panel text-ink border border-border shadow-2xs"
                          : "border border-transparent text-ink-muted hover:text-ink"
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-3.5 w-3.5 shrink-0",
                          active ? "text-accent" : "text-ink-subtle"
                        )}
                      />
                      <span>{item.label}</span>
                      {item.badge ? (
                        <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              <CardContent className="p-4 sm:p-5">
                {/* TAB: QA */}
                {inspectorTab === "qa" ? (
                  qa && qaOrderedChecks.length > 0 ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <p className="text-ink-muted">
                          <span className="font-mono font-semibold text-ink">
                            {qaPassedCount}/{qaTotal}
                          </span>{" "}
                          comprobaciones superadas
                          {qaWarnings.length > 0
                            ? ` · ${qaWarnings.length} aviso no bloqueante`
                            : " · sin avisos"}
                        </p>
                        <span className="font-mono text-[11px] text-ink-subtle">
                          {formatDateShort(qa.at)}
                        </span>
                      </div>

                      <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                        {qaOrderedChecks.map((check, i) => {
                          const isWarn = !check.passed && check.severity === "warning";
                          const isFail = !check.passed && check.severity === "blocker";
                          return (
                            <div
                              key={`${check.name}-${i}`}
                              className={cn(
                                "flex items-start gap-2.5 px-3.5 py-2.5 text-xs",
                                isWarn
                                  ? "bg-warn-soft/55"
                                  : isFail
                                    ? "bg-error-soft/60"
                                    : "bg-panel"
                              )}
                            >
                              {check.passed ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-ok mt-0.5" />
                              ) : isWarn ? (
                                <AlertTriangle className="h-4 w-4 shrink-0 text-warn mt-0.5" />
                              ) : (
                                <XCircle className="h-4 w-4 shrink-0 text-error mt-0.5" />
                              )}
                              <div className="flex-1 min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-medium text-ink">
                                    {formatQaCheckName(check.name)}
                                  </span>
                                  {isWarn ? (
                                    <Badge variant="warn">Aviso</Badge>
                                  ) : isFail ? (
                                    <Badge variant="error">Bloqueante</Badge>
                                  ) : null}
                                </div>
                                {check.detail ? (
                                  <p className="text-ink-muted leading-relaxed">
                                    {check.detail}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-ink-muted">
                      Todavía no hay comprobaciones QA registradas para esta revisión.
                    </p>
                  )
                ) : null}

                {/* TAB: Rules */}
                {inspectorTab === "rules" ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-ink-muted">
                        Criterios del negocio respetados en esta revisión
                      </span>
                      <Link
                        href="/app/rules"
                        className="font-medium text-accent hover:text-accent-hover"
                      >
                        Gestionar reglas
                      </Link>
                    </div>
                    {appliedRuleIds.length === 0 ? (
                      <p className="text-xs text-ink-muted">
                        No se declararon reglas específicas en el plan de edición de esta revisión.
                      </p>
                    ) : (
                      <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                        {appliedRuleIds.map((ruleId) => {
                          const rule = ruleMap.get(ruleId);
                          const isLearned = rule?.source.kind === "correction";
                          return (
                            <div
                              key={ruleId}
                              className={cn(
                                "px-3.5 py-2.5 text-xs flex items-start justify-between gap-3",
                                isLearned ? "bg-accent-soft/35" : "bg-panel"
                              )}
                            >
                              <p className="text-ink leading-relaxed">
                                {rule?.text ?? "Regla registrada del negocio"}
                              </p>
                              {rule ? (
                                <Badge
                                  variant={isLearned ? "accent" : "neutral"}
                                  className="shrink-0"
                                >
                                  {isLearned
                                    ? "Aprendida"
                                    : rule.source.kind === "onboarding"
                                      ? "Onboarding"
                                      : "Manual"}
                                </Badge>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : null}

                {/* TAB: Storyboard */}
                {inspectorTab === "storyboard" ? (
                  activeRevision.storyboardPaths.length > 0 || activeRevision.posterPath ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {activeRevision.storyboardPaths.slice(0, 10).map((path, index) => (
                        <RevisionImage
                          key={`${activeRevision.id}:${index}`}
                          revisionId={activeRevision.id}
                          path={path}
                          file={`storyboard-${String(index + 1).padStart(2, "0")}`}
                          label={`Fotograma ${index + 1}`}
                          index={index + 1}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-ink-muted">
                      Esta revisión todavía no tiene fotogramas extraídos.
                    </p>
                  )
                ) : null}

                {/* TAB: Edit Plan */}
                {inspectorTab === "plan" ? (
                  activeRevision.editPlan ? (
                    <div className="space-y-3 text-xs">
                      <div className="flex flex-wrap gap-2 font-mono text-[11px] text-ink-muted">
                        <span className="rounded-md border border-border bg-canvas px-2 py-1">
                          Formato {activeRevision.editPlan.format}
                        </span>
                        <span className="rounded-md border border-border bg-canvas px-2 py-1">
                          {activeRevision.editPlan.fps} fps
                        </span>
                        {activeRevision.editPlan.subtitles?.enabled ? (
                          <span className="rounded-md border border-border bg-canvas px-2 py-1">
                            Subtítulos {activeRevision.editPlan.subtitles.style} (
                            {activeRevision.editPlan.subtitles.language.toUpperCase()})
                          </span>
                        ) : null}
                        {activeRevision.editPlan.closingCard?.enabled ? (
                          <span className="rounded-md border border-border bg-canvas px-2 py-1">
                            Cierre {activeRevision.editPlan.closingCard.durationSec} s
                          </span>
                        ) : null}
                      </div>

                      <ol className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                        {activeRevision.editPlan.clips.map((clip, i) => (
                          <li
                            key={`${clip.assetId}-${clip.start}-${i}`}
                            className="bg-panel px-3.5 py-2.5 flex items-start justify-between gap-3"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span className="font-mono text-[11px] text-ink-subtle tabular-nums mt-0.5">
                                {String(i + 1).padStart(2, "0")}
                              </span>
                              <p className="text-ink leading-relaxed">
                                {clip.note ?? "Segmento de vídeo"}
                              </p>
                            </div>
                            <span className="font-mono text-[11px] text-ink-subtle shrink-0 tabular-nums">
                              {formatDurationPrecise(clip.end - clip.start)}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : (
                    <p className="text-xs text-ink-muted">
                      Esta revisión no incluye un plan de edición estructurado.
                    </p>
                  )
                ) : null}
              </CardContent>
            </Card>

            {/* 3. Collapsible Technical IDs & Hashes */}
            <TechnicalDetailDisclosure
              summary="Detalle técnico e identificadores"
              entries={[
                { label: "Pieza", value: content.id },
                { label: "Revisión", value: activeRevision.id },
                { label: "Entregable", value: activeDeliverable?.id },
                {
                  label: "SHA-256",
                  value: activeDeliverable?.sha256,
                },
                {
                  label: "Tiempo de render",
                  value:
                    activeDeliverable?.renderSeconds !== undefined
                      ? `${activeDeliverable.renderSeconds.toFixed(1).replace(".", ",")} s`
                      : undefined,
                  copyable: false,
                },
              ]}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function RevisionComparePanel({
  base,
  next,
  activeRevisionId,
  onSelect,
}: {
  base: Revision;
  next: Revision;
  activeRevisionId?: string;
  onSelect: (revisionId: string) => void;
}) {
  const baseDlv = base.final ?? base.preview;
  const nextDlv = next.final ?? next.preview;
  const baseDur = baseDlv?.durationSec ?? 0;
  const nextDur = nextDlv?.durationSec ?? 0;
  const deltaSec = nextDur - baseDur;
  const baseRules = base.editPlan?.rulesApplied.length ?? 0;
  const nextRules = next.editPlan?.rulesApplied.length ?? 0;

  const cards = [
    {
      rev: base,
      dlv: baseDlv,
      tag: base.feedback ? "Con corrección" : "Anterior",
      hook: base.editPlan?.clips[0]?.note ?? "Apertura original",
      rulesLabel: `${baseRules} reglas`,
      durLabel: formatDurationPrecise(baseDur),
    },
    {
      rev: next,
      dlv: nextDlv,
      tag: next.final ? "Final 1080×1920" : "Actual",
      hook: next.editPlan?.clips[0]?.note ?? "Apertura actualizada",
      rulesLabel:
        nextRules > baseRules
          ? `${nextRules} reglas (+${nextRules - baseRules} aprendida)`
          : `${nextRules} reglas`,
      durLabel: `${formatDurationPrecise(nextDur)}${
        Math.abs(deltaSec) >= 0.1
          ? ` (${deltaSec > 0 ? "+" : ""}${deltaSec.toFixed(1).replace(".", ",")} s)`
          : ""
      }`,
    },
  ];

  return (
    <div className="rounded-xl border border-border bg-canvas p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-ink">
          Comparación v{base.number} → v{next.number}
        </p>
        {base.feedback ? (
          <span className="text-xs text-ink-muted">
            Cambio pedido: «{base.feedback}»
          </span>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {cards.map(({ rev, dlv, tag, hook, rulesLabel, durLabel }) => {
          const isSelected = rev.id === activeRevisionId;
          const poster = api.isMock ? studioDemoImagePath(rev.posterPath) : undefined;
          return (
            <button
              key={rev.id}
              type="button"
              onClick={() => onSelect(rev.id)}
              className={cn(
                "flex items-start gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer",
                isSelected
                  ? "border-accent bg-panel"
                  : "border-border bg-panel/70 hover:bg-panel"
              )}
            >
              {poster ? (
                <img
                  src={poster}
                  alt={`Apertura de revisión v${rev.number}`}
                  className="h-24 w-14 shrink-0 rounded-lg border border-border object-cover bg-muted"
                />
              ) : null}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs font-semibold text-ink">
                    v{rev.number}
                  </span>
                  <Badge variant={rev.final ? "ok" : "warn"}>{tag}</Badge>
                </div>
                <p className="text-xs text-ink leading-snug line-clamp-2">{hook}</p>
                <p className="font-mono text-[11px] text-ink-subtle tabular-nums">
                  {durLabel} · {rev.editPlan?.clips.length ?? 0} clips · {rulesLabel}
                </p>
                {dlv ? (
                  <p className="font-mono text-[11px] text-ink-subtle tabular-nums">
                    {dlv.width}×{dlv.height}
                  </p>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function RevisionImage({
  revisionId,
  file,
  path,
  label,
  index,
}: {
  revisionId: string;
  file: string;
  path: string;
  label: string;
  index: number;
}) {
  const localDemo = api.isMock ? studioDemoImagePath(path) : undefined;
  const load = React.useCallback(
    () => api.revisionImageUrl(revisionId, file),
    [file, revisionId]
  );
  const { state, retry, reportMediaError } = useSignedMedia(localDemo ? null : load);
  const src =
    localDemo ??
    (state.status === "ready" && state.media.location === "remote"
      ? state.media.url
      : undefined);

  if (src) {
    return (
      <figure className="relative overflow-hidden rounded-lg border border-border bg-muted">
        <img
          src={src}
          alt={label}
          onError={reportMediaError}
          referrerPolicy="no-referrer"
          className="aspect-[9/14] w-full object-cover"
        />
        <figcaption className="absolute bottom-1.5 left-1.5 rounded bg-ink/80 px-1.5 py-0.5 font-mono text-[10px] text-white tabular-nums">
          {String(index).padStart(2, "0")}
        </figcaption>
      </figure>
    );
  }
  if (state.status === "error") {
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={retry}
        aria-label={`Reintentar ${label.toLowerCase()}`}
      >
        Reintentar
      </Button>
    );
  }
  return (
    <div className="aspect-[9/14] flex items-center justify-center rounded-lg border border-border bg-canvas p-2 text-center text-[11px] text-ink-muted">
      {label} · {state.status === "loading" ? "Cargando…" : "Solo en local"}
    </div>
  );
}
