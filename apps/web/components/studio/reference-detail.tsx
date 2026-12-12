"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  BookmarkPlus,
  Bot,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Film,
  HardDrive,
  Maximize2,
  Palette,
  RefreshCw,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { Job, StyleProfile, StyleReference, StyleReferenceMedia } from "@mos/schemas";
import { AttachStyleDialog } from "@/components/studio/attach-style-dialog";
import { ReferenceTimeline } from "@/components/studio/reference-timeline";
import { StyleProfileForm } from "@/components/studio/style-profile-form";
import {
  EntityStatusBadge,
  ErrorBanner,
  LoadingSkeleton,
  SectionHeading,
  TechnicalDetailDisclosure,
  ToneBadge,
} from "@/components/studio/ui-primitives";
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
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { api, ApiClientError } from "@/lib/api";
import { isExpired } from "@/lib/signed-media";
import {
  agentVisualInstruction,
  formatDecimal,
  formatPercent,
  formatTimecode,
  KEYFRAME_REASON_LABELS,
  MOTION_LABELS,
  POSITION_LABELS,
  referenceDisplayTitle,
  resolveKeyframeImageUrl,
  STYLE_PLATFORM_NAMES,
  SUBTITLE_STYLE_LABELS,
  TEXT_ROLE_LABELS,
  TRANSITION_LABELS,
} from "@/lib/style-reference-helpers";
import { formatBytes, formatDateShort, JOB_STATUS_LABELS } from "@/lib/utils";

const ACTIVE_STATUSES = new Set<StyleReference["status"]>([
  "pending",
  "downloading",
  "analysing",
]);

function MetricBar({
  label,
  value,
  bipolar = false,
}: {
  label: string;
  value?: number;
  bipolar?: boolean;
}) {
  if (value === undefined) return null;
  const pct = bipolar
    ? Math.max(0, Math.min(100, ((value + 1) / 2) * 100))
    : Math.max(0, Math.min(100, value * 100));
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono text-[11px] font-medium text-foreground tabular-nums">
          {bipolar && value > 0 ? `+${formatDecimal(value, 2)}` : formatDecimal(value, 2)}
        </span>
      </div>
      <div className="relative h-2 w-full overflow-hidden rounded-full bg-muted">
        {bipolar ? (
          <>
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-1/2 w-px bg-border"
            />
            <div
              className="absolute inset-y-0 rounded-full bg-primary"
              style={{
                left: value >= 0 ? "50%" : `${pct}%`,
                width: `${Math.abs(pct - 50)}%`,
              }}
            />
          </>
        ) : (
          <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
        )}
      </div>
    </div>
  );
}

export interface ReferenceDetailViewProps {
  businessId: string;
  referenceId: string;
  jobs: Job[];
  onDataChanged?: () => void;
}

export function ReferenceDetailView({
  businessId,
  referenceId,
  jobs,
  onDataChanged,
}: ReferenceDetailViewProps) {
  const router = useRouter();
  const [reference, setReference] = React.useState<StyleReference | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [currentTimeSec, setCurrentTimeSec] = React.useState(0);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);

  const [lightboxIndex, setLightboxIndex] = React.useState<number | null>(null);
  const [copiedPrompt, setCopiedPrompt] = React.useState(false);

  const [savingProfile, setSavingProfile] = React.useState(false);
  const [saveProfileError, setSaveProfileError] = React.useState<string | null>(null);

  const [saveStyleOpen, setSaveStyleOpen] = React.useState(false);
  const [businessStyleName, setBusinessStyleName] = React.useState("");
  const [savingBusinessStyle, setSavingBusinessStyle] = React.useState(false);
  const [saveBusinessStyleError, setSaveBusinessStyleError] = React.useState<string | null>(null);

  const [attachOpen, setAttachOpen] = React.useState(false);

  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  const reqSeq = React.useRef(0);

  const loadReference = React.useCallback(
    async (silent = false) => {
      const seq = ++reqSeq.current;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const data = await api.getStyleReference(businessId, referenceId);
        if (seq !== reqSeq.current) return;
        setReference(data);
        setBusinessStyleName((current) => current || data.profile?.name || "");
      } catch (err) {
        if (seq === reqSeq.current) {
          setError(
            err instanceof Error ? err.message : "No se pudo cargar la referencia de estilo."
          );
        }
      } finally {
        if (seq === reqSeq.current) setLoading(false);
      }
    },
    [businessId, referenceId]
  );

  React.useEffect(() => {
    void loadReference(false);
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      reqSeq.current++;
    };
  }, [loadReference]);

  const relatedJob = React.useMemo(
    () =>
      jobs
        .filter(
          (job) =>
            job.businessId === businessId &&
            job.type === "analyze_reference" &&
            job.input.referenceId === referenceId
        )
        .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0],
    [businessId, jobs, referenceId]
  );

  const relatedJobKey = relatedJob
    ? `${relatedJob.id}:${relatedJob.status}:${Math.round(relatedJob.progress * 100)}`
    : "";

  React.useEffect(() => {
    if (relatedJobKey) void loadReference(true);
  }, [relatedJobKey, loadReference]);

  const isInProgress = Boolean(reference && ACTIVE_STATUSES.has(reference.status));
  React.useEffect(() => {
    if (!isInProgress || api.isMock) return;
    const timer = window.setInterval(() => void loadReference(true), 4500);
    return () => window.clearInterval(timer);
  }, [isInProgress, loadReference]);

  const [mediaAttempt, retryMedia] = React.useReducer((count: number) => count + 1, 0);
  const [mediaState, setMediaState] = React.useState<
    | { status: "loading"; key: string }
    | { status: "ready"; key: string; media: StyleReferenceMedia }
    | { status: "error"; key: string; message: string }
  >({ status: "loading", key: "" });
  const [videoPlaybackFailedKey, setVideoPlaybackFailedKey] = React.useState<string | null>(null);
  const mediaRequestKey = reference ? `${businessId}:${reference.id}:v${reference.version}:${mediaAttempt}` : "";

  React.useEffect(() => {
    if (!mediaRequestKey) return;
    let active = true;
    void api
      .styleReferenceMedia(businessId, referenceId)
      .then((media) => {
        if (!active) return;
        if (media.video.location === "remote" && isExpired(media.video.expiresAt)) {
          setMediaState({
            status: "error",
            key: mediaRequestKey,
            message: "El enlace del vídeo ha caducado. Solicita uno nuevo.",
          });
          return;
        }
        setMediaState({ status: "ready", key: mediaRequestKey, media });
      })
      .catch(() => {
        if (active) {
          setMediaState({
            status: "error",
            key: mediaRequestKey,
            message: "No se pudo obtener el enlace firmado de los medios de referencia.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [businessId, referenceId, mediaRequestKey]);

  const currentMediaState =
    mediaState.key === mediaRequestKey ? mediaState : { status: "loading" as const, key: mediaRequestKey };
  const resolvedMedia = currentMediaState.status === "ready" ? currentMediaState.media : null;
  const videoPlaybackFailed = videoPlaybackFailedKey === mediaRequestKey;
  const videoMedia =
    videoPlaybackFailed
      ? { status: "error" as const, message: "No se pudo abrir el vídeo de referencia. Solicita un enlace nuevo." }
      : currentMediaState.status === "error"
        ? { status: "error" as const, message: currentMediaState.message }
        : currentMediaState.status === "ready"
          ? { status: "ready" as const, media: currentMediaState.media.video }
          : { status: "loading" as const };
  const retryVideo = () => {
    setVideoPlaybackFailedKey(null);
    retryMedia();
  };
  const reportMediaError = () => {
    setVideoPlaybackFailedKey(mediaRequestKey);
  };

  const seekTo = React.useCallback((sec: number) => {
    setCurrentTimeSec(sec);
    const video = videoRef.current;
    if (video && Number.isFinite(sec)) {
      try {
        video.currentTime = sec;
      } catch {
        // Ignore seek errors before metadata is loaded.
      }
    }
  }, []);

  const handleCopyPrompt = async () => {
    if (!reference) return;
    try {
      await navigator.clipboard.writeText(agentVisualInstruction(reference));
      setCopiedPrompt(true);
      toast.success("Instrucción para el agente copiada");
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      toast.error("No se pudo copiar la instrucción.");
    }
  };

  const handleSaveProfile = async (nextProfile: StyleProfile) => {
    if (!reference || savingProfile) return;
    setSavingProfile(true);
    setSaveProfileError(null);
    try {
      const updated = await api.updateStyleReference(businessId, reference.id, {
        profile: nextProfile,
        expectedVersion: reference.version,
      });
      setReference(updated);
      setBusinessStyleName(updated.profile?.name ?? nextProfile.name);
      toast.success("Perfil de estilo guardado");
      onDataChanged?.();
    } catch (err) {
      if (err instanceof ApiClientError && err.isVersionConflict) {
        setSaveProfileError("La referencia cambió en otra sesión. Recargando versión actual…");
        await loadReference(true);
      } else {
        setSaveProfileError(
          err instanceof Error ? err.message : "No se pudo guardar el perfil de estilo."
        );
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveBusinessStyle = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!reference?.profile || savingBusinessStyle) return;
    const trimmed = businessStyleName.trim();
    if (!trimmed) {
      setSaveBusinessStyleError("Escribe un nombre para identificar este estilo en tu negocio.");
      return;
    }
    setSavingBusinessStyle(true);
    setSaveBusinessStyleError(null);
    try {
      const saved = await api.saveBusinessStyle(businessId, {
        name: trimmed,
        referenceId: reference.id,
        profile: { ...reference.profile, name: trimmed },
      });
      toast.success(`Estilo «${saved.name}» guardado para el negocio`);
      setSaveStyleOpen(false);
      onDataChanged?.();
    } catch (err) {
      setSaveBusinessStyleError(
        err instanceof Error ? err.message : "No se pudo guardar el estilo del negocio."
      );
    } finally {
      setSavingBusinessStyle(false);
    }
  };

  const handleDelete = async () => {
    if (!reference || deleting) return;
    setDeleting(true);
    try {
      await api.deleteStyleReference(businessId, reference.id);
      toast.success("Referencia eliminada");
      onDataChanged?.();
      router.push("/app/studio?tab=styles");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo eliminar la referencia.");
      setDeleting(false);
    }
  };

  if (loading && !reference) {
    return <LoadingSkeleton rows={4} />;
  }

  if (error || !reference) {
    return (
      <div className="flex flex-col gap-4">
        <div>
          <Button variant="ghost" size="sm" asChild className="-ml-2">
            <Link href="/app/studio?tab=styles">
              <ArrowLeft aria-hidden="true" data-icon="inline-start" />
              Volver a Estilos
            </Link>
          </Button>
        </div>
        <ErrorBanner
          message={error ?? "No se encontró la referencia de estilo."}
          onRetry={() => void loadReference(false)}
        />
      </div>
    );
  }

  const title = referenceDisplayTitle(reference);
  const metrics = reference.metrics;
  const stats = metrics?.shotStats;
  const color = metrics?.color;
  const audio = metrics?.audio;
  const hook = metrics?.hook;
  const visual = reference.visual;
  const keyframes = reference.keyframes ?? [];
  const activeLightbox = lightboxIndex !== null ? keyframes[lightboxIndex] ?? null : null;
  const signedVideo = videoMedia.status === "ready" ? videoMedia.media : null;
  const keyframeUrlByPath = new Map<string, string>();
  for (const item of resolvedMedia?.keyframes ?? []) {
    if (item.media.location === "remote" && !isExpired(item.media.expiresAt)) {
      keyframeUrlByPath.set(item.path, item.media.url);
    }
  }
  const signedContactSheetUrl =
    resolvedMedia?.contactSheet?.location === "remote" && !isExpired(resolvedMedia.contactSheet.expiresAt)
      ? resolvedMedia.contactSheet.url
      : null;
  const resolveFrameSrc = (path?: string): string | null => {
    if (!path) return null;
    return keyframeUrlByPath.get(path) ?? resolveKeyframeImageUrl(path);
  };
  const posterUrl =
    resolveFrameSrc(keyframes[0]?.path) ??
    signedContactSheetUrl ??
    resolveKeyframeImageUrl(reference.contactSheetPath) ??
    undefined;

  return (
    <div className="workspace-view-enter flex flex-col gap-6">
      {/* Top breadcrumb / back bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2 text-muted-foreground hover:text-foreground">
          <Link href="/app/studio?tab=styles">
            <ArrowLeft aria-hidden="true" data-icon="inline-start" />
            Volver a Estilos
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadReference(true)}
          >
            <RefreshCw aria-hidden="true" data-icon="inline-start" />
            Actualizar
          </Button>
          {reference.status === "ready" && reference.profile ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setBusinessStyleName(reference.profile?.name ?? "");
                  setSaveBusinessStyleError(null);
                  setSaveStyleOpen(true);
                }}
              >
                <BookmarkPlus aria-hidden="true" data-icon="inline-start" />
                Guardar como estilo del negocio
              </Button>
              <Button type="button" size="sm" onClick={() => setAttachOpen(true)}>
                <Sparkles aria-hidden="true" data-icon="inline-start" />
                Usar en una pieza
              </Button>
            </>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive hover:bg-destructive-soft"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 aria-hidden="true" data-icon="inline-start" />
            Eliminar
          </Button>
        </div>
      </div>

      {/* Header */}
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <EntityStatusBadge domain="style_reference" status={reference.status} />
          <ToneBadge tone="neutral">
            {reference.source.kind === "link"
              ? STYLE_PLATFORM_NAMES[reference.source.platform] ?? reference.source.platform
              : `Archivo · ${formatBytes(reference.source.sizeBytes)}`}
          </ToneBadge>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            v{reference.version} · {formatDateShort(reference.updatedAt)}
          </span>
        </div>

        <h1 className="font-display text-2xl sm:text-[1.75rem] font-semibold tracking-[-0.025em] text-foreground leading-tight text-balance">
          {title}
        </h1>

        <p className="text-sm text-muted-foreground leading-relaxed max-w-3xl text-pretty">
          «{reference.userBrief}»
        </p>

        {reference.source.kind === "link" ? (
          <a
            href={reference.source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1 font-mono text-xs text-primary hover:underline underline-offset-4 break-all"
          >
            {reference.source.url}
            <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
          </a>
        ) : null}
      </header>

      {/* Status banners */}
      {isInProgress ? (
        <Card className="py-4 gap-3">
          <CardContent className="px-4 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">
                {relatedJob?.progressLabel ??
                  (reference.status === "downloading"
                    ? "Descargando vídeo de referencia en el equipo local…"
                    : reference.status === "analysing"
                      ? "Analizando cortes, color, movimiento y fotogramas clave…"
                      : "Trabajo en cola esperando al trabajador local…")}
              </span>
              <span className="font-mono text-muted-foreground tabular-nums">
                {relatedJob
                  ? `${Math.round(relatedJob.progress * 100)}% · ${JOB_STATUS_LABELS[relatedJob.status]}`
                  : "En curso"}
              </span>
            </div>
            <Progress
              value={relatedJob ? Math.round(relatedJob.progress * 100) : 25}
              aria-label="Progreso del análisis de la referencia"
              className="h-2"
            />
          </CardContent>
        </Card>
      ) : null}

      {reference.status === "failed" ? (
        <ErrorBanner
          title="No se pudo analizar esta referencia"
          message={
            reference.error ??
            "El análisis se interrumpió. Prueba a subir el archivo directamente o analizarlo desde el equipo local."
          }
        />
      ) : null}

      {reference.status === "awaiting_visual" ? (
        <Card className="border-primary/30 bg-primary-soft/45 py-4 gap-3">
          <CardHeader className="px-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bot aria-hidden="true" className="size-4 text-primary" />
                <CardTitle as="h2" className="font-sans text-sm font-semibold">
                  Esperando análisis visual del agente
                </CardTitle>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 bg-background text-xs"
                onClick={() => void handleCopyPrompt()}
              >
                {copiedPrompt ? (
                  <Check aria-hidden="true" className="size-3.5 text-success" />
                ) : (
                  <Copy aria-hidden="true" className="size-3.5" />
                )}
                {copiedPrompt ? "Instrucción copiada" : "Copiar instrucción"}
              </Button>
            </div>
            <CardDescription className="text-xs text-foreground/85">
              Las mediciones cuantitativas y los fotogramas ya están listos. Da esta instrucción a tu agente local conectado por MCP para completar el análisis visual y generar el perfil editable:
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4">
            <pre className="overflow-x-auto rounded-md border border-border bg-code p-3 font-mono text-xs text-[#F7F3EC] whitespace-pre-wrap break-words">
              {agentVisualInstruction(reference)}
            </pre>
          </CardContent>
        </Card>
      ) : null}

      {/* Video Player + Stats + Timeline + Color */}
      {metrics ? (
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          {/* Left: Video Player */}
          <div className="lg:col-span-4 lg:sticky lg:top-20 flex flex-col gap-3 min-w-0">
            <Card className="overflow-hidden py-0 gap-0">
              <div className="bg-code text-[#F7F3EC]">
                {videoMedia.status === "loading" ? (
                  <div className="aspect-[9/16] max-h-[500px] mx-auto flex items-center justify-center text-xs text-[#F7F3EC]/75">
                    Cargando vídeo de referencia…
                  </div>
                ) : videoMedia.status === "error" ? (
                  <div className="aspect-[9/14] max-h-[440px] flex flex-col items-center justify-center p-6 text-center gap-3">
                    <AlertCircle aria-hidden="true" className="size-5 text-destructive" />
                    <p className="text-xs text-[#F7F3EC]/85">{videoMedia.message}</p>
                    <Button type="button" variant="outline" size="sm" onClick={retryVideo}>
                      Reintentar
                    </Button>
                  </div>
                ) : signedVideo?.location === "remote" ? (
                  <video
                    ref={videoRef}
                    key={signedVideo.url}
                    src={signedVideo.url}
                    poster={posterUrl}
                    controls
                    playsInline
                    preload="metadata"
                    onTimeUpdate={(event) => setCurrentTimeSec(event.currentTarget.currentTime)}
                    onSeeked={(event) => setCurrentTimeSec(event.currentTarget.currentTime)}
                    onError={reportMediaError}
                    aria-label={`Vídeo de referencia ${title}`}
                    className="aspect-[9/16] max-h-[500px] w-full object-contain bg-[#161311]"
                  />
                ) : (
                  <div className="aspect-[9/14] max-h-[440px] flex flex-col items-center justify-center p-6 text-center gap-3 bg-[#1f1a17]">
                    <div className="flex size-10 items-center justify-center rounded-full bg-white/10 text-[#F7F3EC]">
                      <HardDrive aria-hidden="true" className="size-5" />
                    </div>
                    <ToneBadge tone="warning">Solo en el equipo local</ToneBadge>
                    <p className="text-xs text-[#F7F3EC]/85 leading-relaxed max-w-xs">
                      El vídeo original de referencia permanece en el equipo local vinculado. Puedes navegar por los planos y fotogramas desde la línea de tiempo.
                    </p>
                  </div>
                )}
              </div>

              <div className="border-t border-border bg-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                <span>
                  {metrics.probe.width && metrics.probe.height
                    ? `${metrics.probe.width}×${metrics.probe.height}`
                    : "Vídeo de referencia"}
                </span>
                <span>
                  {metrics.probe.fps ? `${Math.round(metrics.probe.fps)} fps · ` : ""}
                  {formatDecimal(metrics.probe.durationSec)} s
                </span>
              </div>
            </Card>
          </div>

          {/* Right: Stats Cards + Synced Timeline + Palette & Color */}
          <div className="lg:col-span-8 flex flex-col gap-5 min-w-0">
            {/* Stats Cards */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              <Card className="py-3 gap-1">
                <CardContent className="px-3.5 flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">Cortes/min</span>
                  <span className="font-mono text-lg font-semibold text-foreground tabular-nums">
                    {stats ? formatDecimal(stats.cutsPerMin) : "—"}
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {stats ? `${stats.count} planos` : "Sin datos"}
                  </span>
                </CardContent>
              </Card>

              <Card className="py-3 gap-1">
                <CardContent className="px-3.5 flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">Plano medio</span>
                  <span className="font-mono text-lg font-semibold text-foreground tabular-nums">
                    {stats ? `${formatDecimal(stats.meanShotSec)} s` : "—"}
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {stats
                      ? `p10–p90: ${formatDecimal(stats.p10ShotSec)}–${formatDecimal(stats.p90ShotSec)} s`
                      : "Sin datos"}
                  </span>
                </CardContent>
              </Card>

              <Card className="py-3 gap-1">
                <CardContent className="px-3.5 flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">BPM</span>
                  <span className="font-mono text-lg font-semibold text-foreground tabular-nums">
                    {audio?.bpm !== undefined ? Math.round(audio.bpm) : "—"}
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {audio?.loudnessLufs !== undefined
                      ? `${formatDecimal(audio.loudnessLufs)} LUFS`
                      : "Tempo audio"}
                  </span>
                </CardContent>
              </Card>

              <Card className="py-3 gap-1">
                <CardContent className="px-3.5 flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">Cortes al ritmo</span>
                  <span className="font-mono text-lg font-semibold text-foreground tabular-nums">
                    {formatPercent(audio?.cutOnBeatRatio)}
                  </span>
                  <span className="text-[11px] text-muted-foreground">Tolerancia ±80 ms</span>
                </CardContent>
              </Card>

              <Card className="py-3 gap-1 col-span-2 sm:col-span-1">
                <CardContent className="px-3.5 flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">Gancho</span>
                  <span className="font-mono text-lg font-semibold text-foreground tabular-nums">
                    {hook?.firstCutSec !== undefined
                      ? `${formatDecimal(hook.firstCutSec)} s`
                      : reference.profile
                        ? `${formatDecimal(reference.profile.hook.seconds)} s`
                        : "—"}
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {hook?.peakSec !== undefined
                      ? `Pico en ${formatDecimal(hook.peakSec)} s`
                      : "Primer corte"}
                  </span>
                </CardContent>
              </Card>
            </div>

            {/* Shot Timeline */}
            <Card className="py-4 gap-3">
              <CardHeader className="px-4">
                <CardTitle as="h2" className="font-sans text-sm font-semibold">
                  Línea de tiempo de planos, pulsos y bandas de texto
                </CardTitle>
                <CardDescription className="text-xs">
                  Haz clic en cualquier segmento para situar el reproductor en ese plano.
                </CardDescription>
              </CardHeader>
              <CardContent className="px-4">
                <ReferenceTimeline
                  metrics={metrics}
                  currentTimeSec={currentTimeSec}
                  onSeek={seekTo}
                />
              </CardContent>
            </Card>

            {/* Color Palette & Grading */}
            {color ? (
              <Card className="py-4 gap-3">
                <CardHeader className="px-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Palette aria-hidden="true" className="size-4 text-primary" />
                      <CardTitle as="h2" className="font-sans text-sm font-semibold">
                        Paleta de color y etalonaje
                      </CardTitle>
                    </div>
                    {color.description ? (
                      <ToneBadge tone="neutral">{color.description}</ToneBadge>
                    ) : null}
                  </div>
                </CardHeader>
                <CardContent className="px-4 flex flex-col gap-4">
                  {color.palette.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {color.palette.map((hex) => (
                        <div
                          key={hex}
                          className="flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
                        >
                          <span
                            aria-hidden="true"
                            className="size-5 rounded-sm border border-border shrink-0"
                            style={{ backgroundColor: hex }}
                          />
                          <span translate="no" className="font-mono text-[11px] text-foreground">
                            {hex}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <MetricBar label="Brillo" value={color.brightness} />
                    <MetricBar label="Contraste" value={color.contrast} />
                    <MetricBar label="Saturación" value={color.saturation} />
                    <MetricBar label="Calidez" value={color.warmth} bipolar />
                  </div>
                </CardContent>
              </Card>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Keyframes Grid */}
      {keyframes.length > 0 ? (
        <section className="flex flex-col gap-3" aria-label="Fotogramas clave">
          <SectionHeading title="Fotogramas clave" count={keyframes.length} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {keyframes.map((frame, index) => {
              const src = resolveFrameSrc(frame.path);
              const reasonLabel = KEYFRAME_REASON_LABELS[frame.reason] ?? frame.reason;
              return (
                <button
                  key={`${frame.path}-${index}`}
                  type="button"
                  onClick={() => {
                    seekTo(frame.atSec);
                    setLightboxIndex(index);
                  }}
                  className="group flex flex-col overflow-hidden rounded-lg border border-border bg-card text-left transition-[border-color,transform] duration-150 hover:border-foreground/30 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                >
                  <div className="relative aspect-[9/16] w-full overflow-hidden bg-muted">
                    {src ? (
                      <img
                        src={src}
                        alt={`Fotograma ${index + 1} en ${formatTimecode(frame.atSec)}`}
                        width={180}
                        height={320}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-[11px] text-muted-foreground">
                        <Film aria-hidden="true" className="size-4" />
                        <span>Solo local</span>
                      </div>
                    )}
                    <span className="absolute left-1.5 top-1.5">
                      <ToneBadge
                        tone={frame.reason === "hook" ? "primary" : "neutral"}
                        className="px-1.5 py-0 text-[10px]"
                      >
                        {reasonLabel}
                      </ToneBadge>
                    </span>
                    <span
                      aria-hidden="true"
                      className="absolute right-1.5 bottom-1.5 flex size-6 items-center justify-center rounded-md bg-foreground/75 text-background opacity-0 transition-opacity group-hover:opacity-100"
                    >
                      <Maximize2 className="size-3" />
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1 px-2 py-1.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                    <span>{formatTimecode(frame.atSec)}</span>
                    <span>P{frame.shotIndex + 1}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Visual Analysis by Agent */}
      {visual ? (
        <section className="flex flex-col gap-3" aria-label="Análisis visual del agente">
          <SectionHeading title="Análisis visual del agente" />

          <Card className="py-4 gap-4">
            <CardHeader className="px-4">
              <CardTitle as="h3" className="font-sans text-sm font-semibold">
                Resumen editorial
              </CardTitle>
              <CardDescription className="text-sm text-foreground leading-relaxed text-pretty">
                {visual.summary}
              </CardDescription>
            </CardHeader>

            <CardContent className="px-4 flex flex-col gap-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-lg border border-border bg-muted/20 p-3 flex flex-col gap-1">
                  <span className="font-medium text-foreground">Encuadre</span>
                  <p className="text-muted-foreground leading-relaxed">{visual.framing}</p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3 flex flex-col gap-1">
                  <span className="font-medium text-foreground">Movimiento de cámara</span>
                  <p className="text-muted-foreground leading-relaxed">{visual.cameraMovement}</p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3 flex flex-col gap-1">
                  <span className="font-medium text-foreground">Subtítulos observados</span>
                  <p className="text-muted-foreground leading-relaxed">
                    {SUBTITLE_STYLE_LABELS[visual.subtitleStyle.style]}
                    {visual.subtitleStyle.position
                      ? ` · ${POSITION_LABELS[visual.subtitleStyle.position]}`
                      : ""}
                    {visual.subtitleStyle.fontLook ? ` · ${visual.subtitleStyle.fontLook}` : ""}
                    {visual.subtitleStyle.size ? ` · ${visual.subtitleStyle.size}` : ""}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3 flex flex-col gap-1">
                  <span className="font-medium text-foreground">Etalonaje</span>
                  <p className="text-muted-foreground leading-relaxed">{visual.colorGrade}</p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3 flex flex-col gap-1">
                  <span className="font-medium text-foreground">Música y audio</span>
                  <p className="text-muted-foreground leading-relaxed">{visual.music}</p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3 flex flex-col gap-1">
                  <span className="font-medium text-foreground">Transiciones y efectos</span>
                  <p className="text-muted-foreground leading-relaxed">
                    {[...visual.transitions, ...visual.effects].join(" · ") || "Sin efectos añadidos."}
                  </p>
                </div>
              </div>

              {/* Structure */}
              <div className="rounded-lg border border-border p-3.5 flex flex-col gap-2.5">
                <span className="font-medium text-foreground">Estructura narrativa</span>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div>
                    <span className="text-[11px] font-medium text-primary">Gancho</span>
                    <p className="text-muted-foreground leading-relaxed mt-0.5">
                      {visual.structure.hook}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-foreground">Desarrollo</span>
                    <p className="text-muted-foreground leading-relaxed mt-0.5">
                      {visual.structure.development}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-foreground">Cierre</span>
                    <p className="text-muted-foreground leading-relaxed mt-0.5">
                      {visual.structure.closing}
                    </p>
                  </div>
                </div>
                {visual.structure.beats.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-2 border-t border-border">
                    {visual.structure.beats.map((beat, idx) => (
                      <button
                        key={`${beat.atSec}-${idx}`}
                        type="button"
                        onClick={() => seekTo(beat.atSec)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-[11px] hover:border-primary cursor-pointer"
                      >
                        <span className="font-mono font-medium text-primary tabular-nums">
                          {formatTimecode(beat.atSec)}
                        </span>
                        <span className="text-foreground">{beat.description}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* On-screen text detected */}
              {visual.onScreenText.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  <span className="font-medium text-foreground">Texto en pantalla observado</span>
                  <div className="flex flex-wrap gap-2">
                    {visual.onScreenText.map((entry, idx) => (
                      <button
                        key={`${entry.atSec}-${idx}`}
                        type="button"
                        onClick={() => seekTo(entry.atSec)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2.5 py-1 text-[11px] hover:border-primary cursor-pointer"
                      >
                        <span className="font-mono text-muted-foreground tabular-nums">
                          {formatTimecode(entry.atSec)}
                        </span>
                        <ToneBadge tone="neutral" className="text-[10px]">
                          {TEXT_ROLE_LABELS[entry.role] ?? entry.role} ·{" "}
                          {POSITION_LABELS[entry.position] ?? entry.position}
                        </ToneBadge>
                        <span className="font-medium text-foreground">«{entry.text}»</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Do / Don't lists */}
              {visual.doList.length > 0 || visual.dontList.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-success/30 bg-success-soft p-3.5 flex flex-col gap-2">
                    <div className="flex items-center gap-1.5 font-medium text-success">
                      <CheckCircle2 aria-hidden="true" className="size-4" />
                      <span>Así sí</span>
                    </div>
                    <ul className="flex flex-col gap-1.5 text-foreground leading-relaxed list-disc pl-4">
                      {visual.doList.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-lg border border-destructive/30 bg-destructive-soft p-3.5 flex flex-col gap-2">
                    <div className="flex items-center gap-1.5 font-medium text-destructive">
                      <XCircle aria-hidden="true" className="size-4" />
                      <span>Así no</span>
                    </div>
                    <ul className="flex flex-col gap-1.5 text-foreground leading-relaxed list-disc pl-4">
                      {visual.dontList.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </section>
      ) : null}

      {/* Editable StyleProfile Form */}
      {reference.status === "ready" && reference.profile ? (
        <section className="flex flex-col gap-3" aria-label="Perfil de estilo editable">
          <SectionHeading title="Perfil de estilo editable" />
          <StyleProfileForm
            key={`${reference.id}:${reference.version}`}
            profile={reference.profile}
            busy={savingProfile}
            error={saveProfileError}
            submitLabel="Guardar perfil de referencia"
            onSave={handleSaveProfile}
          />
        </section>
      ) : null}

      {/* Technical details sheet */}
      <TechnicalDetailDisclosure
        summary="Detalle técnico e identificadores"
        entries={[
          { label: "Referencia", value: reference.id },
          { label: "Versión", value: `v${reference.version}`, copyable: false },
          {
            label: "Origen",
            value:
              reference.source.kind === "upload"
                ? reference.source.fileName
                : reference.source.url,
          },
          {
            label: "SHA-256",
            value: reference.source.kind === "upload" ? reference.source.sha256 : undefined,
          },
          {
            label: "Hoja de contacto",
            value: reference.contactSheetPath,
          },
          {
            label: "Planos detectados",
            value: metrics?.shots.length
              ? metrics.shots
                  .slice(0, 5)
                  .map(
                    (s, idx) =>
                      `#${idx + 1} ${formatDecimal(s.durationSec)}s (${TRANSITION_LABELS[s.transition] ?? s.transition}${s.motion ? ` / ${MOTION_LABELS[s.motion] ?? s.motion}` : ""})`
                  )
                  .join(" · ")
              : undefined,
            copyable: false,
          },
        ]}
      />

      {/* Keyframe Lightbox Dialog */}
      <Dialog
        open={activeLightbox !== null}
        onOpenChange={(open) => {
          if (!open) setLightboxIndex(null);
        }}
      >
        <DialogContent className="sm:max-w-xl overscroll-contain">
          {activeLightbox && lightboxIndex !== null ? (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2 pr-6">
                  <ToneBadge tone={activeLightbox.reason === "hook" ? "primary" : "neutral"}>
                    {KEYFRAME_REASON_LABELS[activeLightbox.reason] ?? activeLightbox.reason}
                  </ToneBadge>
                  <DialogTitle className="font-sans text-base">
                    Fotograma {lightboxIndex + 1} de {keyframes.length}
                  </DialogTitle>
                </div>
                <DialogDescription className="font-mono text-xs tabular-nums">
                  {formatTimecode(activeLightbox.atSec)} · Plano {activeLightbox.shotIndex + 1}
                </DialogDescription>
              </DialogHeader>

              <div className="relative flex min-h-56 items-center justify-center overflow-hidden rounded-lg border border-border bg-code">
                {resolveFrameSrc(activeLightbox.path) ? (
                  <img
                    src={resolveFrameSrc(activeLightbox.path)!}
                    alt={`Fotograma ampliado ${lightboxIndex + 1}`}
                    width={540}
                    height={960}
                    referrerPolicy="no-referrer"
                    className="max-h-[58dvh] w-auto max-w-full object-contain"
                  />
                ) : (
                  <div className="p-8 text-center text-xs text-[#F7F3EC]/80 flex flex-col items-center gap-2">
                    <HardDrive aria-hidden="true" className="size-5" />
                    <p>Este fotograma solo está almacenado en el equipo local.</p>
                    <code className="font-mono text-[11px]">{activeLightbox.path}</code>
                  </div>
                )}

                {keyframes.length > 1 ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Fotograma anterior"
                      onClick={() =>
                        setLightboxIndex((lightboxIndex - 1 + keyframes.length) % keyframes.length)
                      }
                      className="absolute left-2 top-1/2 -translate-y-1/2 size-8 bg-background/90"
                    >
                      <ChevronLeft aria-hidden="true" className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Fotograma siguiente"
                      onClick={() => setLightboxIndex((lightboxIndex + 1) % keyframes.length)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 size-8 bg-background/90"
                    >
                      <ChevronRight aria-hidden="true" className="size-4" />
                    </Button>
                  </>
                ) : null}
              </div>

              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline" size="sm">
                    Cerrar
                  </Button>
                </DialogClose>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Save as Business Style Dialog */}
      <Dialog
        open={saveStyleOpen}
        onOpenChange={(open) => {
          if (!open && !savingBusinessStyle) setSaveStyleOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Guardar como estilo del negocio</DialogTitle>
            <DialogDescription>
              Guarda este perfil con un nombre reconocible para reutilizarlo al crear nuevas piezas o versiones.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveBusinessStyle} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="save-business-style-name">Nombre del estilo</Label>
              <Input
                id="save-business-style-name"
                name="businessStyleName"
                maxLength={120}
                autoComplete="off"
                value={businessStyleName}
                disabled={savingBusinessStyle}
                onChange={(event) => {
                  setBusinessStyleName(event.target.value);
                  setSaveBusinessStyleError(null);
                }}
                placeholder="Ej. Estilo ASMR cocina"
              />
            </div>

            {saveBusinessStyleError ? (
              <Alert variant="destructive" className="border-destructive/30 bg-destructive-soft py-2">
                <AlertCircle aria-hidden="true" />
                <AlertDescription className="text-xs text-destructive">
                  {saveBusinessStyleError}
                </AlertDescription>
              </Alert>
            ) : null}

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={savingBusinessStyle}>
                  Cancelar
                </Button>
              </DialogClose>
              <Button type="submit" disabled={savingBusinessStyle}>
                {savingBusinessStyle ? <Spinner data-icon="inline-start" /> : null}
                {savingBusinessStyle ? "Guardando…" : "Guardar estilo"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Attach to Piece Dialog */}
      <AttachStyleDialog
        businessId={businessId}
        open={attachOpen}
        onOpenChange={setAttachOpen}
        styleName={title}
        selection={{ styleReferenceId: reference.id }}
        onAttached={() => onDataChanged?.()}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>¿Eliminar esta referencia?</DialogTitle>
            <DialogDescription>
              Se retirará el vídeo privado y sus fotogramas de «{title}». Los estilos del negocio que ya guardaste conservarán su configuración.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={deleting}>
                Cancelar
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting ? <Spinner data-icon="inline-start" /> : null}
              {deleting ? "Eliminando…" : "Confirmar eliminación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
