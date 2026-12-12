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
  Palette,
  RefreshCw,
  ShieldCheck,
  SquarePlay,
  Upload,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type {
  ContentItem,
  Deliverable,
  EditPlan,
  Job,
  JobStatus,
  RenderStyle,
  Revision,
  RevisionMode,
  StyleRule,
  UploadIssue,
  UploadVersionResult,
} from "@mos/schemas";
import {
  isJobActive, isUploadedVersion, newVersionBlocker, pendingUseState, planBase, reworkBlocker, versionUseBlocker, verifiedRender,
} from "@mos/schemas";
import { api, ApiClientError } from "@/lib/api";
import { useSignedMedia } from "@/hooks/use-signed-media";
import { isExpired } from "@/lib/signed-media";
import {
  cn,
  formatBytes,
  formatDateShort,
  formatDuration,
  JOB_STATUS_LABELS,
  JOB_TYPE_LABELS,
  PLATFORM_LABELS,
} from "@/lib/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  PageSubnav,
  PageSubview,
  type PageTabList,
  type PageTabs,
} from "@/components/workspace/page-subnav";
import { FeedbackForm, type FeedbackFormPayload } from "./feedback-form.tsx";
import { MissingProfileNotice, useProfileGate } from "@/components/workspace/missing-profile-notice";
import { PieceStylePanel } from "./piece-style-panel.tsx";
import { RevisionRecovery } from "./revision-recovery.tsx";
import { UploadedVersionSummary, UploadNoticeList, useVersionUpload, VersionUploadProgress } from "./version-upload.tsx";
import {
  ContentKindBadge,
  EntityStatusBadge,
  ErrorBanner,
  formatDurationPrecise,
  formatQaCheckName,
  LoadingSkeleton,
  SectionHeading,
  studioDemoImagePath,
  TechnicalDetailDisclosure,
  ToneBadge,
} from "./ui-primitives.tsx";

/** The demo has no live updates: how often it reads a piece again while a simulated render runs. */
const DEMO_REFRESH_MS = 1_500;

function isRenderInProgress(status: JobStatus) {
  return status === "queued" || status === "analyzing" || status === "processing";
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
        toast.success("Descarga del máster iniciada");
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
    <div className="flex flex-col gap-1.5">
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void download()}
        >
          <Download aria-hidden="true" data-icon="inline-start" />
          {busy ? "Preparando descarga…" : "Descargar máster"}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Sub-views of a piece. On its own page they form the page bar; in the studio list the
 * inspector ones (all but the review) stay as tabs beside the decision. */
export const PIECE_TABS = [
  { id: "review", label: "Revisión", icon: SquarePlay },
  { id: "qa", label: "Control QA", icon: ShieldCheck },
  { id: "style", label: "Estilo", icon: Palette },
  { id: "rules", label: "Reglas aplicadas", icon: BookMarked },
  { id: "storyboard", label: "Fotogramas", icon: Film },
  { id: "plan", label: "Plan de edición", icon: ListVideo },
] as const satisfies PageTabList<string>;

export type PieceTabId = (typeof PIECE_TABS)[number]["id"];
type InspectorTab = Exclude<(typeof PIECE_TABS)[number], { id: "review" }>;

const INSPECTOR_TABS = PIECE_TABS.filter((tab): tab is InspectorTab => tab.id !== "review");

export interface ContentDetailProps {
  contentId: string;
  businessId: string;
  rules: StyleRule[];
  jobs: Job[];
  initialRevisionId?: string;
  standalone?: boolean;
  /** On the piece page: its sub-view bar state; the views then replace the inspector tabs. */
  nav?: PageTabs<PieceTabId>;
  /** Content shown before the sub-view tabs, such as the way back to the studio. */
  navLeading?: React.ReactNode;
  onDataChanged?: () => void;
}

export function ContentDetail({
  contentId,
  businessId,
  rules,
  jobs,
  initialRevisionId,
  standalone = false,
  nav,
  navLeading,
  onDataChanged,
}: ContentDetailProps) {
  const [content, setContent] = React.useState<ContentItem | null>(null);
  const [revisions, setRevisions] = React.useState<Revision[]>([]);
  const [pieceStyle, setPieceStyle] = React.useState<RenderStyle | undefined>(undefined);
  const [selectedRevId, setSelectedRevId] = React.useState<string | null>(
    initialRevisionId ?? null
  );
  const [compareOpen, setCompareOpen] = React.useState(false);
  const [changesDialogOpen, setChangesDialogOpen] = React.useState(false);
  const profileGate = useProfileGate("revise-content", businessId);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionBusy, setActionBusy] = React.useState(false);
  const [actionMessage, setActionMessage] = React.useState<string | null>(null);
  /** The version whose preview the person just asked for. Its notice only holds while that preview renders. */
  const [renderNotice, setRenderNotice] = React.useState<{ revisionId: string; number: number; mode: RevisionMode } | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  /** Last rework that failed, so the person can try again or give a manual plan. */
  const [recovery, setRecovery] = React.useState<{ revisionId: string; mode: RevisionMode } | null>(null);
  /** HQ render this view just started. It counts as preparing until the job list of the workspace shows it. */
  const [startedFinal, setStartedFinal] = React.useState<{ revisionId: string; jobId: string } | null>(null);
  /** Processing of a video this view just uploaded, with the warnings of its probe, until the content leaves rendering. */
  const [startedUpload, setStartedUpload] = React.useState<{ jobId: string; warnings: UploadIssue[] } | null>(null);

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
        setPieceStyle(data.style);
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
    .filter((job) => job.input.contentId === contentId)
    .map((job) => `${job.id}:${job.status}`)
    .sort()
    .join(",");

  React.useEffect(() => {
    void loadContent(true);
    return () => {
      // Request counter (not a DOM ref): bumping it invalidates in-flight loads.
      // eslint-disable-next-line react-hooks/exhaustive-deps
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
    // Re-sign the URL when the stored object moves, even if the deliverable id is unchanged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const activeOrFailedJobs = relatedJobs.filter(
    (job) => isRenderInProgress(job.status) || job.status === "failed"
  );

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
      toast.success("Vista previa solicitada de nuevo");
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

  const prepareRevision = async (revisionId: string, mode: RevisionMode, editPlan?: EditPlan) => {
    setActionBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const { revision, job } = await api.reviseContent(contentId, { revisionId, editPlan, mode });
      setRecovery(null);
      await loadContent(true);
      setSelectedRevId(null);
      setRenderNotice({ revisionId: revision.id, number: revision.number, mode });
      toast.success(mode === "replace" ? `Generando de nuevo v${revision.number}` : `Versión v${revision.number} creada`);
      onDataChanged?.();
      return job;
    } catch (err) {
      setRecovery({ revisionId, mode });
      setActionError(
        err instanceof Error ? err.message : "Los cambios están guardados. Vuelve a intentarlo."
      );
      if (err instanceof ApiClientError && err.status === 409 && mounted.current) await loadContent(true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleFeedbackSubmit = async ({ mode, ...feedback }: FeedbackFormPayload) => {
    if (!content || !activeRevision) {
      throw new Error("No hay ninguna versión seleccionada.");
    }
    if (mutationInFlight.current) {
      throw new Error("Espera a que termine la operación en curso.");
    }
    mutationInFlight.current = true;
    setActionBusy(true);
    try {
      const res = await api.sendFeedback(content.id, feedback);
      const job = mounted.current ? await prepareRevision(feedback.revisionId, mode) : undefined;
      setChangesDialogOpen(false);
      if (!job && mounted.current) await loadContent(true);
      return { ...res, job };
    } finally {
      mutationInFlight.current = false;
      setActionBusy(false);
    }
  };

  /** Put a version in use. Without its high quality file it waits as pending; the version in use stays. */
  const handleUse = async (revision: Revision) => {
    if (!content || mutationInFlight.current) return;
    mutationInFlight.current = true;
    setActionBusy(true);
    setActionMessage(null);
    setActionError(null);
    try {
      const result = await api.useRevision(content.id, revision.id);
      if (result.content.id !== contentId || result.content.businessId !== businessId) {
        throw new Error("La API devolvió otra pieza.");
      }
      setContent(result.content);
      if (result.job && ["queued", "analyzing", "processing"].includes(result.job.status)) {
        setStartedFinal({ revisionId: revision.id, jobId: result.job.jobId });
      }
      if (result.content.inUseRevisionId === revision.id && !result.job) {
        setActionMessage(`v${revision.number} está en uso.`);
        toast.success(`v${revision.number} en uso`);
      } else {
        // The status line under the version follows the preparation; a message here would go stale.
        toast.success(`Preparando alta calidad de v${revision.number}`);
      }
      if (mounted.current) await loadContent(true);
      if (mounted.current) onDataChanged?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "No se pudo usar esta versión.");
      if (err instanceof ApiClientError && err.status === 409 && mounted.current) await loadContent(true);
    } finally {
      mutationInFlight.current = false;
      setActionBusy(false);
    }
  };

  const versionUpload = useVersionUpload(contentId, async (result: UploadVersionResult) => {
    setActionError(null);
    setActionMessage(null);
    setStartedUpload({ jobId: result.job.jobId, warnings: result.warnings });
    toast.success("Vídeo subido. Procesando vídeo");
    if (!mounted.current) return;
    setSelectedRevId(null);
    await loadContent(true);
    if (mounted.current) onDataChanged?.();
  });

  const noticeRendering = Boolean(
    renderNotice && content?.status === "rendering" && content.currentRevisionId === renderNotice.revisionId
  );
  // Once that preview is no longer rendering the notice is over; a later render of the same version must not bring it back.
  React.useEffect(() => {
    if (renderNotice && content && !noticeRendering) setRenderNotice(null);
  }, [renderNotice, content, noticeRendering]);

  const uploadSettled = Boolean(startedUpload && content && content.status !== "rendering");
  React.useEffect(() => {
    if (uploadSettled) setStartedUpload(null);
  }, [uploadSettled]);

  // The demo has no live updates: while a simulated render runs, read the piece again.
  const waitingForRender = Boolean(
    api.isMock && content && (content.status === "rendering" || content.pendingUseRevisionId)
  );
  const onDataChangedRef = React.useRef(onDataChanged);
  React.useEffect(() => {
    onDataChangedRef.current = onDataChanged;
  }, [onDataChanged]);
  React.useEffect(() => {
    if (!waitingForRender) return;
    const timer = setInterval(() => void loadContent(true), DEMO_REFRESH_MS);
    return () => {
      clearInterval(timer);
      if (mounted.current) onDataChangedRef.current?.();
    };
  }, [waitingForRender, loadContent]);

  const pieceCounts: Partial<Record<PieceTabId, number | string>> = {};

  const renderSubnav = () =>
    nav ? (
      <PageSubnav
        nav={nav}
        label="Secciones de la pieza"
        leading={navLeading}
        counts={pieceCounts}
      />
    ) : null;

  if (loading && !content) {
    const skeleton = <LoadingSkeleton rows={4} />;
    return nav ? (
      <div className="flex flex-col gap-5">
        {renderSubnav()}
        {skeleton}
      </div>
    ) : (
      skeleton
    );
  }

  if (error || !content) {
    const banner = (
      <ErrorBanner
        message={error ?? "Contenido no encontrado."}
        onRetry={() => void loadContent()}
      />
    );
    return nav ? (
      <div className="flex flex-col gap-5">
        {renderSubnav()}
        {banner}
      </div>
    ) : (
      banner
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

  const isCurrentRevision = Boolean(activeRevision && content.currentRevisionId === activeRevision.id);
  const isInUse = Boolean(activeRevision && content.inUseRevisionId === activeRevision.id);
  const isPendingUse = Boolean(activeRevision && content.pendingUseRevisionId === activeRevision.id);
  const hasVerifiedFinal = Boolean(verifiedRender(activeRevision ?? undefined, "final"));
  const pendingRevision = revisions.find((rev) => rev.id === content.pendingUseRevisionId);
  const startedUnlisted = Boolean(startedFinal && content.pendingUseRevisionId === startedFinal.revisionId
    && !jobs.some((job) => job.id === startedFinal.jobId));
  const highQuality = startedUnlisted ? "preparing" : pendingUseState(content, jobs);
  const createBlocker = newVersionBlocker(content);
  const replaceBlocker = activeRevision ? reworkBlocker(content, activeRevision) : undefined;
  // Another version starts from the plan of the current one, or of the latest generated one after an upload.
  const planSource = planBase(revisions, content.currentRevisionId);
  const activeUploaded = isUploadedVersion(activeRevision ?? undefined);
  const latestImport = relatedJobs
    .filter((job) => job.type === "import_version")
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const processingUpload = content.status === "rendering"
    && Boolean(startedUpload || (latestImport && isJobActive(latestImport)));
  const uploading = versionUpload.state.phase === "uploading";
  const useReason = activeRevision ? versionUseBlocker(content, activeRevision) : undefined;
  const showUse = Boolean(activeRevision) && !isPendingUse && !(isInUse && hasVerifiedFinal);
  const currentRev = revisions.find((rev) => rev.id === content.currentRevisionId);

  // A new version starts from the plan of its base; a rework from the plan of the version itself.
  const recoveryPlan = recovery?.mode === "new" && isCurrentRevision ? planSource.base?.editPlan : activeRevision?.editPlan;

  const firstRev = revisions[0];
  const latestRev = revisions.at(-1);
  const canCompare =
    revisions.length >= 2 && firstRev && latestRev && firstRev.id !== latestRev.id;

  const styleQaWarningsCount =
    qa?.checks.filter((check) => check.name.startsWith("style_") && !check.passed).length ?? 0;
  const activeStyleName =
    pieceStyle?.profile?.name ?? activeRevision?.editPlan?.style?.profile?.name;

  if (activeRevision) {
    if (qa) pieceCounts.qa = `${qaPassedCount}/${qaTotal}`;
    if (styleQaWarningsCount > 0) pieceCounts.style = `${styleQaWarningsCount} avisos`;
    else if (activeStyleName) pieceCounts.style = "1";
    pieceCounts.rules = appliedRuleIds.length;
    pieceCounts.storyboard = activeRevision.storyboardPaths.length;
    if (activeRevision.editPlan) pieceCounts.plan = activeRevision.editPlan.clips.length;
  } else if (activeStyleName) {
    pieceCounts.style = "1";
  }

  const inspectorTabs = activeUploaded
    ? INSPECTOR_TABS.filter(({ id }) => id === "qa" || id === "style" || id === "storyboard")
    : INSPECTOR_TABS;

  const styleView = (
    <PieceStylePanel
      businessId={businessId}
      content={content}
      resolvedStyle={pieceStyle}
      revision={activeRevision}
      onUpdated={async () => {
        await loadContent(true);
        onDataChanged?.();
      }}
    />
  );

  // Inspector views of the active revision: tabs inside the studio list, sub-views on the piece page.
  const inspector = activeRevision
    ? {
        qa: (
          <>
            {qa && qaOrderedChecks.length > 0 ? (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <p className="text-muted-foreground">
                    <span className="font-mono font-semibold text-foreground tabular-nums">
                      {qaPassedCount}/{qaTotal}
                    </span>{" "}
                    comprobaciones superadas
                    {qaWarnings.length > 0
                      ? ` · ${qaWarnings.length} aviso no bloqueante`
                      : " · sin avisos"}
                  </p>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {formatDateShort(qa.at)}
                  </span>
                </div>

                <div
                  role="region"
                  aria-label="Resultados de control QA"
                  tabIndex={0}
                  className="max-h-[440px] overflow-auto rounded-lg border border-border focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                >
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-3.5">Control</TableHead>
                        <TableHead className="pr-3.5 text-right">Resultado</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {qaOrderedChecks.map((check, i) => {
                        const isWarn = !check.passed && check.severity === "warning";
                        const isFail = !check.passed && check.severity === "blocker";
                        return (
                          <TableRow
                            key={`${check.name}-${i}`}
                            className={cn(
                              isWarn && "bg-warning-soft",
                              isFail && "bg-destructive/6"
                            )}
                          >
                            <TableCell className="pl-3.5 whitespace-normal">
                              <div className="flex items-start gap-2.5">
                                {check.passed ? (
                                  <CheckCircle2
                                    aria-hidden="true"
                                    className="size-4 shrink-0 text-success mt-0.5"
                                  />
                                ) : isWarn ? (
                                  <AlertTriangle
                                    aria-hidden="true"
                                    className="size-4 shrink-0 text-warning-foreground mt-0.5"
                                  />
                                ) : (
                                  <XCircle
                                    aria-hidden="true"
                                    className="size-4 shrink-0 text-destructive mt-0.5"
                                  />
                                )}
                                <div className="flex flex-col gap-0.5 min-w-0">
                                  <span className="text-xs font-medium text-foreground">
                                    {formatQaCheckName(check.name)}
                                  </span>
                                  {check.detail ? (
                                    <span className="text-xs text-muted-foreground leading-relaxed">
                                      {check.detail}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="pr-3.5 text-right align-top pt-2.5">
                              {isWarn ? (
                                <ToneBadge tone="warning">Aviso</ToneBadge>
                              ) : isFail ? (
                                <ToneBadge tone="destructive">Bloqueante</ToneBadge>
                              ) : (
                                <ToneBadge tone="success">Correcto</ToneBadge>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Todavía no hay comprobaciones QA registradas para esta revisión.
              </p>
            )}
          </>
        ),
        style: styleView,
        rules: (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">
                Criterios del negocio respetados en esta revisión
              </span>
              <Link
                href="/app/rules"
                className="font-medium text-primary hover:underline underline-offset-4"
              >
                Gestionar reglas
              </Link>
            </div>
            {appliedRuleIds.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {activeUploaded
                  ? "Las versiones subidas no tienen reglas de edición aplicadas automáticamente."
                  : "No se declararon reglas específicas en el plan de edición de esta revisión."}
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-border rounded-lg border border-border overflow-hidden">
                {appliedRuleIds.map((ruleId) => {
                  const rule = ruleMap.get(ruleId);
                  const isLearned = rule?.source.kind === "correction";
                  return (
                    <div
                      key={ruleId}
                      className={cn(
                        "px-3.5 py-2.5 text-xs flex items-start justify-between gap-3",
                        isLearned ? "bg-primary/5" : "bg-card"
                      )}
                    >
                      <p className="text-foreground leading-relaxed">
                        {rule?.text ?? "Regla registrada del negocio"}
                      </p>
                      {rule ? (
                        <ToneBadge
                          tone={isLearned ? "primary" : "neutral"}
                          className="shrink-0"
                        >
                          {isLearned
                            ? "Aprendida"
                            : rule.source.kind === "onboarding"
                              ? "Configuración inicial"
                              : "Manual"}
                        </ToneBadge>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ),
        storyboard: (
          <>
            {activeRevision.storyboardPaths.length > 0 || activeRevision.posterPath ? (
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
              <p className="text-xs text-muted-foreground">
                Esta revisión todavía no tiene fotogramas extraídos.
              </p>
            )}
          </>
        ),
        plan: (
          <>
            {activeRevision.editPlan ? (
              <div className="flex flex-col gap-3 text-xs">
                <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                  <ToneBadge tone="neutral">
                    Formato {activeRevision.editPlan.format}
                  </ToneBadge>
                  <ToneBadge tone="neutral">
                    {activeRevision.editPlan.fps} fps
                  </ToneBadge>
                  {activeRevision.editPlan.subtitles?.enabled ? (
                    <ToneBadge tone="neutral">
                      Subtítulos {activeRevision.editPlan.subtitles.style} (
                      {(activeRevision.editPlan.subtitles.language ?? "it").toUpperCase()})
                    </ToneBadge>
                  ) : null}
                  {activeRevision.editPlan.closingCard?.enabled ? (
                    <ToneBadge tone="neutral">
                      Cierre {activeRevision.editPlan.closingCard.durationSec} s
                    </ToneBadge>
                  ) : null}
                </div>

                <div className="rounded-lg border border-border overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12 pl-3.5">#</TableHead>
                        <TableHead>Plano</TableHead>
                        <TableHead className="pr-3.5 text-right">Duración</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activeRevision.editPlan.clips.map((clip, i) => (
                        <TableRow key={`${clip.assetId}-${clip.start}-${i}`}>
                          <TableCell className="pl-3.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                            {String(i + 1).padStart(2, "0")}
                          </TableCell>
                          <TableCell className="whitespace-normal text-xs text-foreground leading-relaxed">
                            {clip.note ?? "Segmento de vídeo"}
                          </TableCell>
                          <TableCell className="pr-3.5 text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                            {formatDurationPrecise(clip.end - clip.start)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {activeUploaded
                  ? "Las versiones subidas no tienen plan de edición."
                  : "Esta revisión no incluye un plan de edición estructurado."}
              </p>
            )}
          </>
        ),
        technical: (
          <TechnicalDetailDisclosure
            summary="Detalle técnico e identificadores"
            entries={[
              { label: "Pieza", value: content.id },
              { label: "Revisión", value: activeRevision.id },
              { label: "Entregable", value: activeDeliverable?.id },
              { label: "Archivo subido", value: activeRevision.upload?.fileName, copyable: false },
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
        ),
      }
    : null;

  const reviewBody = (
    <>
      {/* Revision selector (shadcn ToggleGroup) & v1/v2 compare toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-medium text-muted-foreground">Versiones</span>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={activeRevision?.id ?? ""}
            onValueChange={(nextId) => {
              if (!nextId) return;
              setActionError(null);
              setActionMessage(null);
              setChangesDialogOpen(false);
              setSelectedRevId(nextId === content.currentRevisionId ? null : nextId);
            }}
            aria-label="Seleccionar versión"
          >
            {revisions.map((rev) => {
              const dur = (rev.final ?? rev.preview)?.durationSec;
              const inUse = content.inUseRevisionId === rev.id;
              const preparing = content.pendingUseRevisionId === rev.id && highQuality === "preparing";
              return (
                <ToggleGroupItem
                  key={rev.id}
                  value={rev.id}
                  disabled={actionBusy}
                  className="gap-2 px-3 text-xs data-[state=on]:bg-primary/10 data-[state=on]:text-foreground data-[state=on]:border-primary/40"
                >
                  <span className="font-mono tabular-nums">
                    <span className="font-semibold">v{rev.number}</span>
                    {dur !== undefined ? (
                      <span className="text-muted-foreground"> · {formatDuration(dur)}</span>
                    ) : null}
                  </span>
                  {isUploadedVersion(rev) ? (
                    <span className="rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      Subida
                    </span>
                  ) : null}
                  {inUse ? (
                    <span className="rounded-full bg-success-soft px-1.5 py-0.5 text-[10px] font-medium text-success">
                      En uso
                    </span>
                  ) : null}
                  {preparing ? (
                    <span className="rounded-full bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning-foreground">
                      Preparando alta calidad
                    </span>
                  ) : null}
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
        </div>

        {canCompare ? (
          <Button
            type="button"
            variant={compareOpen ? "secondary" : "outline"}
            size="sm"
            aria-expanded={compareOpen}
            onClick={() => setCompareOpen((prev) => !prev)}
          >
            <ArrowLeftRight aria-hidden="true" data-icon="inline-start" />
            Comparar v{firstRev.number} y v{latestRev.number}
          </Button>
        ) : null}
      </div>

      {/* Inline side-by-side comparison panel */}
      {compareOpen && canCompare ? (
        <RevisionComparePanel
          inUseRevisionId={content.inUseRevisionId}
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
          <div className="lg:col-span-5 lg:sticky lg:top-30 flex flex-col gap-4 min-w-0">
            <Card className="overflow-hidden py-0 gap-0">
              <div className="bg-code text-[#F7F3EC]">
                {activeDeliverable && media.status === "loading" ? (
                  <div className="aspect-[9/16] max-h-[560px] mx-auto flex items-center justify-center text-xs text-[#F7F3EC]/75">
                    Cargando vista previa…
                  </div>
                ) : media.status === "error" ? (
                  <div className="aspect-[9/14] max-h-[480px] flex flex-col items-center justify-center p-6 text-center gap-3 bg-[#1f1a17]">
                    <div className="flex size-11 items-center justify-center rounded-full bg-destructive/20 text-destructive">
                      <AlertCircle aria-hidden="true" className="size-5" />
                    </div>
                    <ToneBadge tone="destructive">Error de carga</ToneBadge>
                    <p className="text-sm font-medium text-[#F7F3EC]">
                      No se pudo abrir la vista previa remota.
                    </p>
                    <p className="text-xs text-[#F7F3EC]/75 max-w-xs leading-relaxed">
                      {media.message}
                    </p>
                    <Button type="button" variant="outline" size="sm" onClick={retryMedia}>
                      <RefreshCw aria-hidden="true" data-icon="inline-start" />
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
                      width={1080}
                      height={1350}
                      onError={reportMediaError}
                      referrerPolicy="no-referrer"
                      className="aspect-[4/5] max-h-[560px] w-full object-cover"
                    />
                  )
                ) : !activeDeliverable ? (
                  <div className="aspect-[9/14] max-h-[420px] flex items-center justify-center p-6 text-center text-sm text-[#F7F3EC]/80">
                    {isCurrentRevision && content.status === "rendering"
                      ? "Generando la vista previa de esta versión…"
                      : "Esta versión todavía no tiene un archivo de vista previa."}
                  </div>
                ) : (
                  <div className="aspect-[9/14] max-h-[480px] flex flex-col items-center justify-center p-6 text-center gap-3 bg-[#1f1a17]">
                    <div className="flex size-11 items-center justify-center rounded-full bg-white/10 text-[#F7F3EC]">
                      <HardDrive aria-hidden="true" className="size-5" />
                    </div>
                    <ToneBadge tone="warning">Solo en local</ToneBadge>
                    <p className="text-sm font-medium text-[#F7F3EC]">
                      Esta versión está almacenada únicamente en tu equipo local.
                    </p>
                    <p className="text-xs text-[#F7F3EC]/75 max-w-xs leading-relaxed">
                      El archivo aún no se ha sincronizado en almacenamiento remoto.
                    </p>
                  </div>
                )}
              </div>

              {activeDeliverable ? (
                <div className="border-t border-border bg-card px-4 py-3 flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-foreground tabular-nums">
                      <span className="font-sans font-medium">
                        {activeDeliverable.kind === "final" ? "Alta calidad" : "Vista previa"}
                      </span>
                      <span className="text-muted-foreground">·</span>
                      <span>
                        {activeDeliverable.width}×{activeDeliverable.height}
                      </span>
                      {activeDeliverable.durationSec !== undefined ? (
                        <>
                          <span className="text-muted-foreground">·</span>
                          <span>{formatDurationPrecise(activeDeliverable.durationSec)}</span>
                        </>
                      ) : null}
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {formatBytes(activeDeliverable.sizeBytes)}
                      {activeDeliverable.encoder ? ` · ${activeDeliverable.encoder}` : ""}
                    </span>
                  </div>

                  {activeDeliverable.kind === "final" &&
                  isInUse &&
                  signedUrl?.location !== "local" ? (
                    <MasterDownload key={activeDeliverable.id} file={activeDeliverable} />
                  ) : null}
                </div>
              ) : null}
            </Card>

            {/* Proposed caption card */}
            {content.copy.caption ? (
              <Card className="py-4 gap-2">
                <CardHeader className="px-4">
                  <div className="flex items-center justify-between gap-2">
                    <CardDescription className="text-xs font-medium">
                      Texto de la publicación
                    </CardDescription>
                    {activeRevision.editPlan?.subtitles?.enabled ? (
                      <span className="font-mono text-[11px] text-muted-foreground uppercase">
                        Subtítulos {activeRevision.editPlan.subtitles.style} ·{" "}
                        {activeRevision.editPlan.subtitles.language ?? "it"}
                      </span>
                    ) : null}
                  </div>
                </CardHeader>
                <CardContent className="px-4 flex flex-col gap-2">
                  <p
                    lang={activeRevision.editPlan?.subtitles?.language}
                    className="text-sm text-foreground leading-relaxed text-pretty"
                  >
                    {content.copy.caption}
                  </p>
                  {content.copy.hashtags.length > 0 ? (
                    <p className="text-xs text-primary font-medium">
                      {content.copy.hashtags.join(" ")}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            ) : null}
          </div>

          {/* Right: Decision block first, Secondary Inspector Tabs, Technical Sheet */}
          <div className="lg:col-span-7 flex flex-col gap-5 min-w-0">
            {/* 1. Decision Card */}
            <Card className="py-5 gap-4">
              <CardHeader className="px-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <CardTitle className="font-sans text-base font-semibold">
                      Versión v{activeRevision.number}
                    </CardTitle>
                    <CardDescription className="text-xs tabular-nums">
                      Creada el {formatDateShort(activeRevision.createdAt)}
                      {activeUploaded
                        ? " · Vídeo subido"
                        : activeRevision.editPlan
                          ? ` · ${activeRevision.editPlan.clips.length} clips · ${appliedRuleIds.length} reglas`
                          : ""}
                    </CardDescription>
                  </div>
                  {qa ? (
                    <ToneBadge
                      tone={
                        qaBlockers.length > 0
                          ? "destructive"
                          : qaWarnings.length > 0
                            ? "warning"
                            : "success"
                      }
                      className="font-mono text-[11px] tabular-nums"
                    >
                      QA {qaPassedCount}/{qaTotal}
                      {qaWarnings.length > 0 ? ` · ${qaWarnings.length} aviso` : ""}
                    </ToneBadge>
                  ) : null}
                </div>
              </CardHeader>

              <CardContent className="px-5 flex flex-col gap-4">
                {actionError ? (
                  <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2.5">
                    <AlertCircle aria-hidden="true" />
                    <AlertDescription className="text-xs text-destructive">
                      {actionError}
                    </AlertDescription>
                  </Alert>
                ) : null}

                {actionMessage ? (
                  <div
                    role="status"
                    className="rounded-lg border border-success/25 bg-success-soft px-3.5 py-2.5 text-xs text-foreground"
                  >
                    {actionMessage}
                  </div>
                ) : null}
                {renderNotice && noticeRendering ? (
                  <div
                    role="status"
                    className="rounded-lg border border-success/25 bg-success-soft px-3.5 py-2.5 text-xs text-foreground"
                  >
                    {renderNotice.mode === "replace"
                      ? `Generando de nuevo v${renderNotice.number}. Su vista previa anterior se conserva hasta que termine.`
                      : `Versión v${renderNotice.number} creada. Se está generando su vista previa.`}
                  </div>
                ) : null}

                {activeUploaded ? <UploadedVersionSummary upload={activeRevision.upload} /> : null}

                {processingUpload ? (
                  <div
                    role="status"
                    className="flex flex-col gap-2 rounded-lg border border-border bg-secondary/35 px-3.5 py-2.5 text-xs text-foreground"
                  >
                    <p>Procesando vídeo. La versión nueva aparecerá cuando termine; la versión en uso no cambia.</p>
                    <UploadNoticeList notices={startedUpload?.warnings ?? []} />
                  </div>
                ) : null}

                {pendingRevision && highQuality === "preparing" ? (
                  <p role="status" className="text-xs text-muted-foreground">
                    Preparando alta calidad de v{pendingRevision.number}. La versión en uso no cambia hasta que esté lista.
                  </p>
                ) : null}
                {pendingRevision && highQuality === "failed" ? (
                  <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-xs">
                    <p className="text-destructive">
                      No se pudo preparar la alta calidad de v{pendingRevision.number}. La versión en uso no ha cambiado.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={actionBusy}
                      onClick={() => void handleUse(pendingRevision)}
                    >
                      <RefreshCw aria-hidden="true" data-icon="inline-start" />
                      Reintentar alta calidad
                    </Button>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2.5">
                  {showUse ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="success"
                      disabled={actionBusy || Boolean(useReason)}
                      onClick={() => void handleUse(activeRevision)}
                    >
                      <CheckCircle2 aria-hidden="true" data-icon="inline-start" />
                      Usar esta versión
                    </Button>
                  ) : null}

                  <Dialog open={changesDialogOpen} onOpenChange={setChangesDialogOpen}>
                    <DialogTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={actionBusy || uploading || !isCurrentRevision || Boolean(createBlocker) || Boolean(planSource.blocker)}
                      >
                        <MessageSquarePlus aria-hidden="true" data-icon="inline-start" />
                        Crear otra versión
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="sm:max-w-lg">
                      <DialogHeader>
                        <DialogTitle className="font-sans text-base">
                          Crear otra versión a partir de v{planSource.base?.number ?? activeRevision.number}
                        </DialogTitle>
                        <DialogDescription>
                          {activeUploaded && planSource.base
                            ? `v${activeRevision.number} es un vídeo subido: la nueva versión parte de v${planSource.base.number}, la última generada. `
                            : ""}
                          Describe los cambios. La versión en uso no cambia hasta que elijas «Usar esta versión».
                        </DialogDescription>
                      </DialogHeader>
                      <MissingProfileNotice action="revise-content" missing={profileGate.missing} />
                      <FeedbackForm
                        key={activeRevision.id}
                        revisionId={activeRevision.id}
                        revisionNumber={planSource.base?.number ?? activeRevision.number}
                        disabled={actionBusy}
                        withMode
                        replaceBlockedReason={
                          replaceBlocker?.code === "version_in_use"
                            ? "Esta versión está en uso"
                            : replaceBlocker?.message
                        }
                        onCancel={() => setChangesDialogOpen(false)}
                        onSubmitFeedback={handleFeedbackSubmit}
                      />
                    </DialogContent>
                  </Dialog>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={actionBusy || uploading || Boolean(createBlocker)}
                    onClick={() => {
                      versionUpload.clearError();
                      versionUpload.pick();
                    }}
                  >
                    <Upload aria-hidden="true" data-icon="inline-start" />
                    {uploading
                      ? `Subiendo… ${Math.round((versionUpload.state.phase === "uploading" ? versionUpload.state.progress : 0) * 100)} %`
                      : processingUpload
                        ? "Procesando vídeo"
                        : "Subir vídeo"}
                  </Button>
                  {versionUpload.input}
                  {uploading ? (
                    <Button type="button" variant="ghost" size="sm" onClick={versionUpload.cancel}>
                      Cancelar subida
                    </Button>
                  ) : null}
                </div>

                {versionUpload.state.phase === "uploading" ? (
                  <VersionUploadProgress
                    fileName={versionUpload.state.fileName}
                    sizeBytes={versionUpload.state.sizeBytes}
                    progress={versionUpload.state.progress}
                  />
                ) : versionUpload.state.error ? (
                  <p role="alert" className="text-xs text-destructive">
                    {versionUpload.state.error}
                  </p>
                ) : null}

                {/* While an upload is processed its own notice explains why nothing can change. */}
                {showUse && useReason && !(processingUpload && useReason.code === "content_rendering") ? (
                  <p className="text-xs text-muted-foreground">{useReason.message}</p>
                ) : null}
                {isCurrentRevision && createBlocker && !processingUpload ? (
                  <p className="text-xs text-muted-foreground">{createBlocker.message}</p>
                ) : null}
                {isCurrentRevision && !createBlocker && planSource.blocker ? (
                  <p className="text-xs text-muted-foreground">{planSource.blocker.message}</p>
                ) : null}
                {isCurrentRevision && !createBlocker && activeUploaded && planSource.base ? (
                  <p className="text-xs text-muted-foreground">
                    Crear otra versión parte de v{planSource.base.number}, la última versión generada.
                  </p>
                ) : null}
                {!isCurrentRevision && currentRev ? (
                  <p className="text-xs text-muted-foreground">
                    Estás viendo una versión anterior. Puedes usarla; para crear otra versión, selecciona la actual (v{currentRev.number}).
                  </p>
                ) : null}

                {/* Active or failed jobs linked to this piece */}
                {activeOrFailedJobs.length > 0 ? (
                  <div className="flex flex-col gap-2.5 pt-3 border-t border-border">
                    <p className="text-xs font-medium text-muted-foreground">
                      Trabajos en curso de esta pieza
                    </p>
                    {activeOrFailedJobs.slice(0, 3).map((job) => {
                      const pct = Math.round(job.progress * 100);
                      return (
                        <div
                          key={job.id}
                          className="rounded-lg border border-border bg-secondary/35 p-3 flex flex-col gap-2"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-foreground">
                              {JOB_TYPE_LABELS[job.type] ?? job.type}
                            </span>
                            <EntityStatusBadge domain="job" status={job.status} />
                          </div>
                          <Progress
                            value={pct}
                            aria-label={`Progreso de ${JOB_TYPE_LABELS[job.type] ?? job.type}`}
                            className="h-1.5"
                          />
                          <p className="text-[11px] text-muted-foreground">
                            {job.error?.message ??
                              job.progressLabel ??
                              JOB_STATUS_LABELS[job.status]}{" "}
                            ·{" "}
                            <span className="font-mono tabular-nums">{pct}%</span>
                          </p>
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {!api.isMock &&
                content.currentRevisionId === activeRevision.id &&
                content.status === "rendering" &&
                previewJob?.status === "failed" &&
                // A failed render waiting for its automatic retry still holds the version; the API refuses another.
                !isJobActive(previewJob) ? (
                  <div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={actionBusy}
                      onClick={() => void retryPreview()}
                    >
                      Reintentar vista previa
                    </Button>
                  </div>
                ) : null}

                {activeRevision.feedback ? (
                  <div className="rounded-lg border border-warning/30 bg-warning-soft p-3.5 text-xs flex flex-col gap-2">
                    <p className="font-medium text-foreground">
                      Comentario sobre v{activeRevision.number}
                    </p>
                    <p className="text-foreground leading-relaxed">
                      «{activeRevision.feedback}»
                    </p>
                    {activeRevision.learnedRuleIds.map((id) => {
                      const rule = ruleMap.get(id);
                      return rule ? (
                        <div
                          key={id}
                          className="flex flex-wrap items-start justify-between gap-2 border-t border-[#B7791F]/25 pt-2"
                        >
                          <p className="text-muted-foreground leading-relaxed">
                            <span className="font-medium text-foreground">Regla guardada:</span> «
                            {rule.text}»
                          </p>
                          <Link
                            href="/app/rules"
                            className="font-medium text-primary hover:underline underline-offset-4 shrink-0"
                          >
                            Ver en Reglas
                          </Link>
                        </div>
                      ) : null;
                    })}
                  </div>
                ) : null}

                {recovery?.revisionId === activeRevision.id && recoveryPlan ? (
                  <RevisionRecovery
                    key={activeRevision.id + recovery.mode}
                    plan={recoveryPlan}
                    rules={rules}
                    busy={actionBusy}
                    onGenerate={async (plan) => {
                      await prepareRevision(recovery.revisionId, recovery.mode, plan);
                    }}
                  />
                ) : null}
              </CardContent>
            </Card>

            {nav ? null : (
              <>
                {/* 2. Secondary Inspector using shadcn Tabs */}
                <Card className="overflow-hidden py-0 gap-0">
                  <Tabs key={activeUploaded ? "upload" : "generated"} defaultValue="qa" className="gap-0">
                    <div className="border-b border-border bg-secondary/40 px-3 py-2">
                      <TabsList className="group-data-[orientation=horizontal]/tabs:h-auto w-full flex-wrap justify-start border-0 bg-transparent p-0 gap-1">
                        {inspectorTabs.map(({ id, label, icon: Icon }) => (
                          <TabsTrigger
                            key={id}
                            value={id}
                            className="flex-none h-8 gap-1.5 px-2.5 text-xs data-[state=active]:bg-card data-[state=active]:shadow-2xs"
                          >
                            <Icon aria-hidden="true" className="size-3.5" />
                            <span>{label}</span>
                            {pieceCounts[id] !== undefined ? (
                              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                {pieceCounts[id]}
                              </span>
                            ) : null}
                          </TabsTrigger>
                        ))}
                      </TabsList>
                    </div>

                    <CardContent className="p-4 sm:p-5">
                      {inspectorTabs.map(({ id }) => (
                        <TabsContent key={id} value={id} className="mt-0">
                          {inspector?.[id]}
                        </TabsContent>
                      ))}
                    </CardContent>
                  </Tabs>
                </Card>

                {/* 3. Technical IDs & Hashes Sheet */}
                {inspector?.technical}
              </>
            )}
          </div>
        </div>
      ) : null}
    </>
  );

  return (
    <div className="flex flex-col gap-5">
      {renderSubnav()}

      {/* Piece Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <EntityStatusBadge domain="content" status={content.status} />
            <ContentKindBadge kind={content.kind} />
            {activeStyleName ? (
              <ToneBadge tone="primary" className="gap-1">
                <Palette aria-hidden="true" className="size-3" />
                {activeStyleName}
              </ToneBadge>
            ) : null}
            {content.platforms.map((pl) => (
              <ToneBadge key={pl} tone="neutral">
                {PLATFORM_LABELS[pl] ?? pl}
              </ToneBadge>
            ))}
          </div>
          {standalone ? (
            <h1 className="font-display text-2xl sm:text-[1.75rem] font-semibold tracking-[-0.02em] text-foreground leading-tight text-balance">
              {content.title}
            </h1>
          ) : (
            <h2 className="font-sans text-xl sm:text-2xl font-semibold tracking-[-0.015em] text-foreground leading-tight text-balance">
              {content.title}
            </h2>
          )}
          {content.concept ? (
            <p className="text-sm text-muted-foreground leading-relaxed max-w-2xl text-pretty">
              {content.concept}
            </p>
          ) : null}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            void loadContent(true);
            onDataChanged?.();
          }}
          disabled={actionBusy}
          className="shrink-0 self-start"
        >
          <RefreshCw aria-hidden="true" data-icon="inline-start" />
          Actualizar
        </Button>
      </div>

      {nav ? (
        <>
          <PageSubview nav={nav} id="review" className="flex flex-col gap-5">
            {reviewBody}
          </PageSubview>
          {INSPECTOR_TABS.map(({ id, label }) => (
            <PageSubview key={id} nav={nav} id={id} className="flex flex-col gap-3">
              <SectionHeading
                title={label}
                action={
                  activeRevision ? (
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      Revisión v{activeRevision.number}
                    </span>
                  ) : null
                }
              />
              <Card className="py-0 gap-0">
                <CardContent className="p-4 sm:p-5">
                  {id === "style" ? (
                    styleView
                  ) : inspector ? (
                    inspector[id]
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Esta pieza todavía no tiene revisiones.
                    </p>
                  )}
                </CardContent>
              </Card>
              {id === "plan" ? inspector?.technical : null}
            </PageSubview>
          ))}
        </>
      ) : (
        reviewBody
      )}
    </div>
  );
}

function RevisionComparePanel({
  inUseRevisionId,
  base,
  next,
  activeRevisionId,
  onSelect,
}: {
  inUseRevisionId?: string;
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
      tag: base.id === inUseRevisionId ? "En uso" : "Anterior",
      hook: isUploadedVersion(base) ? "Vídeo subido" : base.editPlan?.clips[0]?.note ?? "Apertura original",
      rulesLabel: `${baseRules} reglas`,
      durLabel: formatDurationPrecise(baseDur),
    },
    {
      rev: next,
      dlv: nextDlv,
      tag: next.id === inUseRevisionId ? "En uso" : "Actual",
      hook: isUploadedVersion(next) ? "Vídeo subido" : next.editPlan?.clips[0]?.note ?? "Apertura actualizada",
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
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="font-sans text-sm font-semibold">
            Comparación v{base.number} → v{next.number}
          </CardTitle>
          {base.feedback ? (
            <span className="text-xs text-muted-foreground">
              Comentario: «{base.feedback}»
            </span>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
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
                  "flex items-start gap-3 rounded-lg border p-3 text-left transition-[border-color,background-color,transform] duration-150 ease-out active:scale-[0.99] motion-reduce:transition-none cursor-pointer",
                  isSelected
                    ? "border-primary bg-primary/5"
                    : "border-border bg-background hover:bg-accent/50"
                )}
              >
                {poster ? (
                  <img
                    src={poster}
                    alt={`Apertura de la versión v${rev.number}`}
                    width={56}
                    height={96}
                    className="h-24 w-14 shrink-0 rounded-md border border-border object-cover bg-muted"
                  />
                ) : null}
                <div className="min-w-0 flex-1 flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs font-semibold text-foreground">
                      v{rev.number}
                    </span>
                    <ToneBadge tone={rev.id === inUseRevisionId ? "success" : "neutral"}>{tag}</ToneBadge>
                  </div>
                  <p className="text-xs text-foreground leading-snug line-clamp-2">{hook}</p>
                  <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {durLabel} · {isUploadedVersion(rev) ? "sin plan de edición" : `${rev.editPlan?.clips.length ?? 0} clips · ${rulesLabel}`}
                  </p>
                  {dlv ? (
                    <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {dlv.width}×{dlv.height}
                    </p>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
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
      <Dialog>
        <DialogTrigger asChild>
          <button
            type="button"
            aria-label={`Ampliar ${label.toLowerCase()} ${String(index).padStart(2, "0")}`}
            className="group relative overflow-hidden rounded-lg border border-border bg-muted text-left transition-transform duration-150 ease-out active:scale-[0.98] motion-reduce:transition-none cursor-pointer"
          >
            <img
              src={src}
              alt={label}
              width={270}
              height={420}
              loading="lazy"
              onError={reportMediaError}
              referrerPolicy="no-referrer"
              className="aspect-[9/14] w-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.03] motion-reduce:transition-none"
            />
            <span className="absolute bottom-1.5 left-1.5 rounded bg-foreground/80 px-1.5 py-0.5 font-mono text-[10px] text-background tabular-nums">
              {String(index).padStart(2, "0")}
            </span>
          </button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-md p-3">
          <DialogHeader className="px-2 pt-1">
            <DialogTitle className="font-sans text-sm">{label}</DialogTitle>
            <DialogDescription className="sr-only">
              Vista ampliada del {label.toLowerCase()} de la revisión.
            </DialogDescription>
          </DialogHeader>
          <div className="overflow-hidden rounded-lg bg-[#161311]">
            <img
              src={src}
              alt={label}
              width={540}
              height={960}
              referrerPolicy="no-referrer"
              className="max-h-[75dvh] w-full object-contain"
            />
          </div>
        </DialogContent>
      </Dialog>
    );
  }
  if (state.status === "error") {
    return (
      <Button
        type="button"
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
    <div className="aspect-[9/14] flex items-center justify-center rounded-lg border border-border bg-secondary/40 p-2 text-center text-[11px] text-muted-foreground">
      {label} · {state.status === "loading" ? "Cargando…" : "Solo en local"}
    </div>
  );
}
