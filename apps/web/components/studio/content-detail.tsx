"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  BookMarked,
  CheckCircle2,
  Download,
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
  Deliverable,
  Job,
  JobHandle,
  JobStatus,
  Revision,
  StyleRule,
} from "@mos/schemas";
import { api, ApiClientError } from "@/lib/api";
import { useSignedMedia } from "@/hooks/use-signed-media";
import { demoImagePath, isExpired } from "@/lib/signed-media";
import {
  cn,
  formatBytes,
  formatDateShort,
  formatDuration,
  JOB_STATUS_LABELS,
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

function isRenderInProgress(status: JobStatus) {
  return status === "queued" || status === "analyzing" || status === "processing";
}

function approvalBlocker(revision: Revision | null) {
  const preview = revision?.preview;
  if (!preview || preview.revisionId !== revision.id || preview.kind !== "preview" ||
      preview.sizeBytes <= 0 || (!preview.path && !preview.objectKey)) {
    return "Genera la vista previa antes de aprobar la revisión.";
  }
  if (!preview.qa) return "Falta el control de calidad de la vista previa.";
  if (preview.qa.fileSha256 && preview.qa.fileSha256 !== preview.sha256) {
    return "El control de calidad corresponde a otros bytes. Genera y revisa una vista previa nueva.";
  }
  if (!preview.qa.passed || preview.qa.checks.some((check) => !check.passed && check.severity === "blocker")) {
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
      const response = await fetch(media.url, { signal: request.signal, referrerPolicy: "no-referrer" });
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
      if (!request.signal.aborted) setError("No se pudo descargar el máster. Vuelve a intentarlo.");
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void download()}>
        <Download className="h-4 w-4" /> {busy ? "Preparando descarga…" : "Descargar máster"}
      </Button>
      {error ? <p role="alert" className="text-error">{error}</p> : null}
    </div>
  );
}

export interface ContentDetailProps {
  contentId: string;
  businessId: string;
  rules: StyleRule[];
  jobs: Job[];
  initialRevisionId?: string;
  onDataChanged?: () => void;
}

export function ContentDetail({
  contentId,
  businessId,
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
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionBusy, setActionBusy] = React.useState(false);
  const [actionMessage, setActionMessage] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [submittedFinal, setSubmittedFinal] = React.useState<(JobHandle & { revisionId: string }) | null>(null);

  const contentRequest = React.useRef(0);
  const mutationInFlight = React.useRef(false);
  const mounted = React.useRef(false);
  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const loadContent = React.useCallback(async (silent = false) => {
    const request = ++contentRequest.current;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const data = await api.getContent(contentId);
      if (request !== contentRequest.current) return;
      if (data.content.id !== contentId || data.content.businessId !== businessId) {
        setContent(null);
        setRevisions([]);
        throw new Error("Esta pieza pertenece a otro negocio. Selecciona su negocio para revisarla.");
      }
      const sortedRevisions = data.revisions
        .filter((revision) => revision.contentId === contentId)
        .sort((a, b) => a.number - b.number);
      setContent(data.content);
      setRevisions(sortedRevisions);
    } catch (err) {
      if (request === contentRequest.current) {
        setError(err instanceof Error ? err.message : "No se pudo cargar el contenido.");
      }
    } finally {
      if (request === contentRequest.current) setLoading(false);
    }
  }, [businessId, contentId]);

  const jobVersion = jobs.filter((job) => job.input.contentId === contentId || job.id === submittedFinal?.jobId)
    .map((job) => `${job.id}:${job.status}`).sort().join(",");

  React.useEffect(() => {
    void loadContent(true);
    return () => { contentRequest.current++; };
  }, [loadContent, jobVersion]);

  const activeRevision = revisions.find((item) => item.id === selectedRevId) ??
    revisions.find((item) => item.id === content?.currentRevisionId) ??
    revisions.at(-1) ?? null;
  const activeDeliverable = activeRevision?.final ?? activeRevision?.preview ?? null;
  const deliverableId = activeDeliverable?.id;
  const loadPreview = React.useCallback(() => api.deliverableUrl(deliverableId!), [deliverableId, activeDeliverable?.objectKey, activeDeliverable?.location]);
  const { state: media, retry: retryMedia, reportMediaError } = useSignedMedia(deliverableId ? loadPreview : null);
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

  const previewJob = relatedJobs.filter((job) => job.type === "render_preview" && job.input.revisionId === activeRevision?.id)
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

  const retryPreview = async () => {
    if (!content || !activeRevision || !previewJob || mutationInFlight.current) return;
    mutationInFlight.current = true;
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
      mutationInFlight.current = false;
      setActionBusy(false);
    }
  };
  const isCurrentRevision = Boolean(activeRevision && content?.currentRevisionId === activeRevision.id);
  const isApprovedRevision = Boolean(activeRevision && content?.approvedRevisionId === activeRevision.id);
  const reviewBlocker = approvalBlocker(activeRevision);
  const canApprove = isCurrentRevision && content?.status === "in_review" && !reviewBlocker;
  const canCorrect = isCurrentRevision && (content?.status === "in_review" || content?.status === "changes_requested");
  const trackedFinal = submittedFinal && submittedFinal.revisionId === activeRevision?.id ? submittedFinal : null;
  const trackedJob = trackedFinal && jobs.find((job) => job.id === trackedFinal.jobId);
  const finalInProgress = trackedFinal
    ? isRenderInProgress(trackedJob?.status ?? trackedFinal.status)
    : relatedJobs.some((job) => job.type === "render_final" &&
        job.input.revisionId === activeRevision?.id && isRenderInProgress(job.status));
  const visibleJobs = trackedJob ? [trackedJob, ...relatedJobs.filter((job) => job.id !== trackedJob.id)] : relatedJobs;
  const canRenderFinal = isCurrentRevision && isApprovedRevision &&
    (content?.status === "approved" || content?.status === "final_ready");

  const handleApprove = async () => {
    if (!content || !activeRevision || !canApprove || mutationInFlight.current) return;
    mutationInFlight.current = true;
    setActionBusy(true);
    setActionMessage(null);
    setActionError(null);
    try {
      const updated = await api.approve(content.id, activeRevision.id);
      if (updated.id !== contentId || updated.businessId !== businessId ||
          updated.approvedRevisionId !== activeRevision.id) {
        throw new Error("La API no confirmó la aprobación de esta revisión.");
      }
      setContent(updated);
      setActionMessage(
        `Revisión v${activeRevision.number} aprobada. Ya puedes lanzar el render final.`
      );
      if (mounted.current) onDataChanged?.();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        const messages: Record<string, string> = {
          preview_required: "Genera la vista previa antes de aprobar la revisión.",
          qa_failed: "La vista previa requiere un control de calidad aprobado que corresponda a sus bytes.",
          stale_revision: "La revisión seleccionada ya no es la actual.",
        };
        setActionError(messages[err.code] ?? err.message);
        if (mounted.current) await loadContent(true);
      } else {
        setActionError(err instanceof Error ? err.message : "No se pudo aprobar la revisión.");
      }
    } finally {
      mutationInFlight.current = false;
      setActionBusy(false);
    }
  };

  const handleRenderFinal = async () => {
    if (!activeRevision || !canRenderFinal || finalInProgress || api.isMock || mutationInFlight.current) return;
    mutationInFlight.current = true;
    setActionBusy(true);
    setActionMessage(null);
    setActionError(null);
    try {
      const handle = await api.renderFinal(activeRevision.id);
      setSubmittedFinal({ ...handle, revisionId: activeRevision.id });
      if (handle.status === "failed" || handle.status === "cancelled") {
        setActionError(`El render final no se reanudó. Estado del trabajo ${handle.jobId}: ${JOB_STATUS_LABELS[handle.status]}.`);
      } else {
        setActionMessage(`La API devolvió el trabajo ${handle.jobId} con estado: ${JOB_STATUS_LABELS[handle.status]}.`);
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
        <CardContent role="alert" className="p-6 text-sm text-error space-y-3">
          <p>{error ?? "Contenido no encontrado."}</p>
          <Button variant="outline" size="sm" onClick={() => void loadContent()}>Reintentar</Button>
        </CardContent>
      </Card>
    );
  }

  const ruleMap = new Map(rules.map((r) => [r.id, r]));
  const appliedRuleIds = activeRevision?.editPlan?.rulesApplied ?? [];
  const qa = activeDeliverable?.qa;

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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-ink-muted">Historial de revisiones</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadContent(true)} disabled={actionBusy}>
            <RefreshCw className="h-3.5 w-3.5" /> Actualizar revisiones
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {revisions.map((rev) => {
            const active = rev.id === activeRevision?.id;
            const approved = content.approvedRevisionId === rev.id;
            return (
              <button
                key={rev.id}
                type="button"
                disabled={actionBusy}
                aria-pressed={active}
                onClick={() => {
                  setActionError(null);
                  setActionMessage(null);
                  setSelectedRevId(rev.id === content.currentRevisionId ? null : rev.id);
                }}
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
                {activeDeliverable && media.status === "loading" ? (
                  <div className="aspect-[9/16] max-h-[520px] mx-auto flex items-center justify-center text-sm text-canvas/70">
                    Cargando vista previa...
                  </div>
                ) : media.status === "error" ? (
                  <div className="aspect-[9/14] max-h-[480px] flex flex-col items-center justify-center p-6 text-center space-y-3 bg-[#241f1c]">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-error/20 text-error">
                      <AlertCircle className="h-6 w-6" />
                    </div>
                    <Badge variant="error">Error de carga</Badge>
                    <p className="text-sm font-medium text-canvas">
                      No se pudo abrir la vista previa remota.
                    </p>
                    <p className="text-xs text-canvas/75 max-w-xs leading-relaxed">
                      {media.message}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={retryMedia}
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
                      onError={reportMediaError}
                      controls
                      playsInline
                      className="aspect-[9/16] max-h-[520px] w-full object-contain bg-ink"
                    />
                  ) : (
                    <img
                      src={signedUrl.url}
                      alt={content.title}
                      onError={reportMediaError}
                      referrerPolicy="no-referrer"
                      className="aspect-[4/5] max-h-[520px] w-full object-cover"
                    />
                  )
                ) : !activeDeliverable ? (
                  <div className="p-6 text-center text-sm">Esta revisión todavía no tiene un archivo de vista previa.</div>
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
                  {activeDeliverable.kind === "final" && isApprovedRevision && signedUrl?.location !== "local" ? (
                    <MasterDownload key={activeDeliverable.id} file={activeDeliverable} />
                  ) : null}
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
                  La aprobación habilita el render final. Puedes registrar cambios sobre la revisión actual.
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
                      disabled={actionBusy || finalInProgress || content.status === "final_ready" || api.isMock}
                      onClick={() => void handleRenderFinal()}
                    >
                      <Sparkles className="h-4 w-4" />
                      {content.status === "final_ready"
                        ? "Versión final lista"
                        : finalInProgress ? "Render final en curso" : "Renderizar versión final"}
                    </Button>
                  ) : null}
                </div>

                {api.isMock && canRenderFinal && content.status !== "final_ready" ? (
                  <p className="text-xs text-ink-muted">El render final requiere un equipo vinculado a la API real.</p>
                ) : null}
                {!isCurrentRevision ? (
                  <p className="text-xs text-ink-muted">Estás consultando una revisión del historial.</p>
                ) : null}
                {isCurrentRevision && content.status === "in_review" && reviewBlocker ? (
                  <p className="text-xs text-ink-muted">{reviewBlocker}</p>
                ) : null}

                {/* Live jobs linked to this content */}
                {visibleJobs.length > 0 ? (
                  <div className="space-y-2 pt-2 border-t border-border">
                    <p className="text-xs font-medium text-ink-muted">
                      Progreso de trabajos de esta pieza
                    </p>
                    {visibleJobs.slice(0, 3).map((job) => (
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
                          {job.error?.message ?? job.progressLabel ?? JOB_STATUS_LABELS[job.status]} · {Math.round(job.progress * 100)}%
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

                {activeRevision.feedback ? (
                  <div className="rounded-xl border border-[#ebd2a2] bg-warn-soft/65 p-3.5 text-xs space-y-2">
                    <p className="font-medium text-ink">Corrección registrada en v{activeRevision.number}</p>
                    <p className="text-ink-muted">«{activeRevision.feedback}»</p>
                    {activeRevision.learnedRuleIds.map((id) => {
                      const rule = ruleMap.get(id);
                      return rule ? <p key={id} className="text-ink-muted">Regla guardada «{rule.text}»</p> : null;
                    })}
                    {isCurrentRevision && content.status === "changes_requested" ? (
                      <div className="space-y-2">
                        <p>Ejecución pendiente. La siguiente revisión aparecerá aquí cuando esté disponible.</p>
                        {api.isMock ? (
                          <p>Puedes consultar el historial de la demostración.</p>
                        ) : (
                          <details>
                            <summary className="cursor-pointer font-medium text-accent">Continuar revisión con el agente local</summary>
                            <p className="mt-2">Sincroniza el repositorio vinculado y pide al agente que prepare una vista previa para esta pieza respetando la corrección registrada.</p>
                            <Link href="/app/settings" className="font-medium text-accent">Abrir vinculación del repositorio</Link>
                                </details>
                        )}
                      </div>
                    ) : null}
                  </div>
                ) : canCorrect ? (
                  <div className="pt-3 border-t border-border">
                    <FeedbackForm
                      key={activeRevision.id}
                      revisionId={activeRevision.id}
                      revisionNumber={activeRevision.number}
                      disabled={actionBusy}
                      onSubmitFeedback={async (payload) => {
                        if (mutationInFlight.current) throw new Error("Espera a que termine la operación en curso.");
                        mutationInFlight.current = true;
                        setActionBusy(true);
                        try {
                          const res = await api.sendFeedback(content.id, payload);
                          if (!api.isMock && activeRevision.editPlan && mounted.current) {
                            const job = await prepareRevision(payload.revisionId);
                            if (job) return { ...res, job };
                          }
                          if (res.job) setActionMessage(`Trabajo de revisión registrado (${res.job.jobId}).`);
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
            {activeRevision.posterPath || activeRevision.storyboardPaths.length > 0 ? (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Film className="h-4 w-4 text-ink-subtle" />
                    Fotogramas clave
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-3 gap-2.5">
                    {activeRevision.posterPath ? (
                      <RevisionImage key={activeRevision.id + ":poster"} revisionId={activeRevision.id}
                        path={activeRevision.posterPath} file="poster" label="Póster de la revisión" />
                    ) : null}
                    {activeRevision.storyboardPaths.slice(0, 10).map((path, index) => (
                      <RevisionImage key={`${activeRevision.id}:${index}`} revisionId={activeRevision.id}
                        path={path} file={`storyboard-${String(index + 1).padStart(2, "0")}`} label={`Fotograma ${index + 1}`} />
                    ))}
                  </div>
                </CardContent>
              </Card>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function RevisionImage({ revisionId, file, path, label }: {
  revisionId: string;
  file: string;
  path: string;
  label: string;
}) {
  const localDemo = api.isMock ? demoImagePath(path) : undefined;
  const load = React.useCallback(() => api.revisionImageUrl(revisionId, file), [file, revisionId]);
  const { state, retry, reportMediaError } = useSignedMedia(localDemo ? null : load);
  const src = localDemo ?? (state.status === "ready" && state.media.location === "remote" ? state.media.url : undefined);

  if (src) {
    return <img src={src} alt={label} onError={reportMediaError} referrerPolicy="no-referrer"
      className="aspect-[4/5] w-full rounded-lg border border-border object-cover bg-muted" />;
  }
  if (state.status === "error") {
    return <Button variant="outline" size="sm" onClick={retry} aria-label={`Reintentar ${label.toLowerCase()}`}>Reintentar</Button>;
  }
  return <p className="text-xs text-ink-muted">{label} · {state.status === "loading" ? "Cargando…" : "Solo en local"}</p>;
}
