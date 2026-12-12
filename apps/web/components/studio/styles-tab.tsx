"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  Check,
  Copy,
  Film,
  Link2,
  Music,
  Palette,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import type { BusinessStyle, Job, StyleProfile, StyleReference } from "@mos/schemas";
import { AttachStyleDialog } from "@/components/studio/attach-style-dialog";
import { NewReferenceDialog } from "@/components/studio/new-reference-dialog";
import { StyleProfileForm } from "@/components/studio/style-profile-form";
import {
  EmptyStateCard,
  EntityStatusBadge,
  ErrorBanner,
  LoadingSkeleton,
  SectionHeading,
  ToneBadge,
} from "@/components/studio/ui-primitives";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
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
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { api, ApiClientError } from "@/lib/api";
import {
  agentVisualInstruction,
  COLOR_PRESET_LABELS,
  formatDecimal,
  formatPercent,
  referenceDisplayTitle,
  resolveKeyframeImageUrl,
  STYLE_PLATFORM_NAMES,
  SUBTITLE_STYLE_LABELS,
} from "@/lib/style-reference-helpers";
import { cn, formatBytes, formatDateShort, JOB_STATUS_LABELS } from "@/lib/utils";

type ReferenceFilter = "all" | "ready" | "active" | "awaiting_visual" | "failed";

const ACTIVE_STATUSES = new Set<StyleReference["status"]>([
  "pending",
  "downloading",
  "analysing",
]);

function matchesFilter(ref: StyleReference, filter: ReferenceFilter): boolean {
  if (filter === "all") return true;
  if (filter === "active") return ACTIVE_STATUSES.has(ref.status);
  return ref.status === filter;
}

export interface StylesTabProps {
  businessId: string;
  jobs: Job[];
  openNewOnMount?: boolean;
  onConsumeOpenNew?: () => void;
  onCountsChange?: (counts: { styles: number; references: number }) => void;
  onDataChanged?: () => void;
}

export function StylesTab({
  businessId,
  jobs,
  openNewOnMount = false,
  onConsumeOpenNew,
  onCountsChange,
  onDataChanged,
}: StylesTabProps) {
  const [references, setReferences] = React.useState<StyleReference[]>([]);
  const [styles, setStyles] = React.useState<BusinessStyle[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<ReferenceFilter>("all");

  const [newOpen, setNewOpen] = React.useState(openNewOnMount);
  const newButtonRef = React.useRef<HTMLButtonElement>(null);

  const [attachTarget, setAttachTarget] = React.useState<{
    name: string;
    selection: { styleId?: string; styleReferenceId?: string };
  } | null>(null);

  const [editingStyle, setEditingStyle] = React.useState<BusinessStyle | null>(null);
  const [savingStyle, setSavingStyle] = React.useState(false);
  const [saveStyleError, setSaveStyleError] = React.useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<
    | { kind: "reference"; item: StyleReference }
    | { kind: "style"; item: BusinessStyle }
    | null
  >(null);
  const [deleting, setDeleting] = React.useState(false);
  const [copiedPromptId, setCopiedPromptId] = React.useState<string | null>(null);

  const requestSeq = React.useRef(0);

  React.useEffect(() => {
    if (!openNewOnMount) return;
    setNewOpen(true);
    onConsumeOpenNew?.();
  }, [openNewOnMount, onConsumeOpenNew]);

  const loadData = React.useCallback(
    async (silent = false) => {
      const seq = ++requestSeq.current;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [refList, styleList] = await Promise.all([
          api.listStyleReferences(businessId),
          api.listBusinessStyles(businessId),
        ]);
        if (seq !== requestSeq.current) return;
        setReferences(refList);
        setStyles(styleList);
        onCountsChange?.({ styles: styleList.length, references: refList.length });
      } catch (err) {
        if (seq === requestSeq.current) {
          setError(
            err instanceof Error
              ? err.message
              : "No se pudieron cargar los estilos y referencias."
          );
        }
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [businessId, onCountsChange]
  );

  const styleJobSignature = React.useMemo(
    () =>
      jobs
        .filter(
          (job) =>
            job.businessId === businessId &&
            (job.type === "analyze_reference" || job.type === "delete_reference")
        )
        .map((job) => `${job.id}:${job.status}:${Math.round(job.progress * 100)}`)
        .sort()
        .join(","),
    [businessId, jobs]
  );

  React.useEffect(() => {
    void loadData(false);
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      requestSeq.current++;
    };
  }, [loadData]);

  React.useEffect(() => {
    if (styleJobSignature) void loadData(true);
  }, [styleJobSignature, loadData]);

  const hasActiveReferences = references.some((ref) => ACTIVE_STATUSES.has(ref.status));
  React.useEffect(() => {
    if (!hasActiveReferences || api.isMock) return;
    const timer = window.setInterval(() => {
      void loadData(true);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [hasActiveReferences, loadData]);

  const jobByReferenceId = React.useMemo(() => {
    const map = new Map<string, Job>();
    for (const job of jobs) {
      if (job.businessId !== businessId || job.type !== "analyze_reference") continue;
      const refId = typeof job.input.referenceId === "string" ? job.input.referenceId : null;
      if (!refId) continue;
      const existing = map.get(refId);
      if (!existing || job.updatedAt.localeCompare(existing.updatedAt) > 0) {
        map.set(refId, job);
      }
    }
    return map;
  }, [businessId, jobs]);

  const handleCopyPrompt = async (ref: StyleReference) => {
    try {
      await navigator.clipboard.writeText(agentVisualInstruction(ref));
      setCopiedPromptId(ref.id);
      toast.success("Instrucción para el agente copiada");
      window.setTimeout(() => setCopiedPromptId((cur) => (cur === ref.id ? null : cur)), 2000);
    } catch {
      toast.error("No se pudo copiar la instrucción al portapapeles.");
    }
  };

  const handleSaveBusinessStyle = async (nextProfile: StyleProfile) => {
    if (!editingStyle || savingStyle) return;
    setSavingStyle(true);
    setSaveStyleError(null);
    try {
      await api.updateBusinessStyle(businessId, editingStyle.id, {
        name: nextProfile.name,
        profile: nextProfile,
        expectedVersion: editingStyle.version,
      });
      toast.success(`Estilo «${nextProfile.name}» actualizado`);
      setEditingStyle(null);
      await loadData(true);
      onDataChanged?.();
    } catch (err) {
      if (err instanceof ApiClientError && err.isVersionConflict) {
        setSaveStyleError("Este estilo cambió en otra sesión. Recarga antes de guardar.");
        await loadData(true);
      } else {
        setSaveStyleError(
          err instanceof Error ? err.message : "No se pudo guardar el estilo del negocio."
        );
      }
    } finally {
      setSavingStyle(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      if (deleteTarget.kind === "reference") {
        await api.deleteStyleReference(businessId, deleteTarget.item.id);
        toast.success("Referencia de estilo eliminada");
      } else {
        await api.deleteBusinessStyle(businessId, deleteTarget.item.id);
        toast.success(`Estilo «${deleteTarget.item.name}» eliminado`);
      }
      setDeleteTarget(null);
      await loadData(true);
      onDataChanged?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo eliminar el elemento.");
    } finally {
      setDeleting(false);
    }
  };

  const filteredReferences = references.filter((ref) => matchesFilter(ref, filter));

  if (loading && references.length === 0 && styles.length === 0) {
    return <LoadingSkeleton rows={3} />;
  }

  return (
    <div className="flex flex-col gap-6">
      {error ? <ErrorBanner message={error} onRetry={() => void loadData(false)} /> : null}

      {/* Top action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
        <div className="flex flex-col gap-0.5 min-w-0">
          <p className="text-sm font-medium text-foreground">
            Referencias de estilo y perfiles reutilizables
          </p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Usa un vídeo de referencia para guiar ritmo, gancho, color, encuadre y subtítulos en una pieza o guárdalo para todo el negocio.
          </p>
        </div>
        <Button
          ref={newButtonRef}
          type="button"
          size="sm"
          onClick={() => setNewOpen(true)}
          className="shrink-0"
        >
          <Plus aria-hidden="true" data-icon="inline-start" />
          Nueva referencia
        </Button>
      </div>

      {/* 1. Saved Business Styles */}
      <section className="flex flex-col gap-3" aria-label="Estilos del negocio">
        <SectionHeading title="Estilos del negocio" count={styles.length} />

        {styles.length === 0 ? (
          <EmptyStateCard
            icon={Palette}
            title="Sin estilos guardados todavía"
            description="Cuando una referencia de vídeo esté lista, puedes guardarla aquí con un nombre (por ejemplo, «Estilo ASMR cocina») para reutilizarla en futuras piezas."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {styles.map((style) => {
              const { profile } = style;
              const [minShot, maxShot] = profile.cutRhythm.targetShotSec;
              return (
                <Card key={style.id} className="flex flex-col justify-between py-4 gap-3">
                  <CardHeader className="px-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex flex-col gap-1">
                        <CardTitle as="h3" className="font-sans text-sm font-semibold truncate">
                          {style.name}
                        </CardTitle>
                        <CardDescription className="text-xs line-clamp-2">
                          {profile.hook.technique}
                        </CardDescription>
                      </div>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums shrink-0">
                        v{style.version}
                      </span>
                    </div>
                  </CardHeader>

                  <CardContent className="px-4 flex flex-col gap-2.5 text-xs">
                    <div className="flex flex-wrap gap-1.5">
                      <ToneBadge tone="neutral" className="font-mono text-[11px] tabular-nums">
                        {formatDecimal(minShot)}–{formatDecimal(maxShot)} s/plano
                      </ToneBadge>
                      <ToneBadge tone="neutral">
                        {COLOR_PRESET_LABELS[profile.color.preset]}
                      </ToneBadge>
                      <ToneBadge tone="neutral">
                        Subtítulos: {SUBTITLE_STYLE_LABELS[profile.subtitles.style]}
                      </ToneBadge>
                      {profile.music.bpmRange ? (
                        <ToneBadge tone="neutral" className="gap-1 font-mono text-[11px] tabular-nums">
                          <Music aria-hidden="true" className="size-3" />
                          {Math.round(profile.music.bpmRange[0])}–{Math.round(profile.music.bpmRange[1])} BPM
                        </ToneBadge>
                      ) : null}
                      {profile.music.cutOnBeat ? (
                        <ToneBadge tone="primary">Al pulso</ToneBadge>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>
                        Gancho {formatDecimal(profile.hook.seconds)} s ·{" "}
                        {style.referenceIds.length}{" "}
                        {style.referenceIds.length === 1 ? "referencia" : "referencias"}
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatDateShort(style.updatedAt)}
                      </span>
                    </div>
                  </CardContent>

                  <CardFooter className="px-4 pt-2 border-t border-border flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => {
                          setSaveStyleError(null);
                          setEditingStyle(style);
                        }}
                      >
                        <Pencil aria-hidden="true" data-icon="inline-start" />
                        Editar
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() =>
                          setAttachTarget({
                            name: style.name,
                            selection: { styleId: style.id },
                          })
                        }
                      >
                        <Sparkles aria-hidden="true" data-icon="inline-start" />
                        Usar en pieza
                      </Button>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8 text-muted-foreground hover:text-destructive"
                      aria-label={`Eliminar estilo ${style.name}`}
                      onClick={() => setDeleteTarget({ kind: "style", item: style })}
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                    </Button>
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Video References */}
      <section className="flex flex-col gap-3" aria-label="Referencias de vídeo">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading title="Referencias de vídeo" count={references.length} />
          {references.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar referencias por estado">
              {(
                [
                  { id: "all", label: "Todas" },
                  { id: "ready", label: "Listas" },
                  { id: "awaiting_visual", label: "Esperando agente" },
                  { id: "active", label: "En curso" },
                  { id: "failed", label: "Error" },
                ] as const
              ).map((item) => {
                const selected = filter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setFilter(item.id)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                      selected
                        ? "border-primary bg-primary-soft text-primary"
                        : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground"
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {references.length === 0 ? (
          <EmptyStateCard
            icon={Film}
            title="Aún no hay referencias de vídeo"
            description="Sube un vídeo de muestra o pega un enlace de TikTok, Instagram o YouTube para analizar su montaje y crear tu primer perfil."
            action={
              <Button type="button" size="sm" onClick={() => setNewOpen(true)}>
                <Plus aria-hidden="true" data-icon="inline-start" />
                Añadir primera referencia
              </Button>
            }
          />
        ) : filteredReferences.length === 0 ? (
          <EmptyStateCard
            icon={Film}
            title="Sin referencias en este estado"
            description="Cambia el filtro para ver el resto de referencias del negocio."
          />
        ) : (
          <div className="flex flex-col gap-3">
            {filteredReferences.map((ref) => {
              const title = referenceDisplayTitle(ref);
              const job = jobByReferenceId.get(ref.id);
              const pct = job ? Math.round(job.progress * 100) : ref.status === "analysing" ? 50 : ref.status === "downloading" ? 15 : 5;
              const thumbSrc = resolveKeyframeImageUrl(ref.keyframes[0]?.path ?? ref.contactSheetPath);
              const palette = ref.metrics?.color?.palette ?? [];
              const stats = ref.metrics?.shotStats;
              const bpm = ref.metrics?.audio?.bpm;
              const beatRatio = ref.metrics?.audio?.cutOnBeatRatio;
              const isInProgress = ACTIVE_STATUSES.has(ref.status);

              return (
                <Card key={ref.id} className="py-0 overflow-hidden" data-reference-id={ref.id}>
                  <div className="flex flex-col sm:flex-row">
                    {/* Compact thumbnail / media column */}
                    <div className="sm:w-32 shrink-0 bg-muted/50 border-b sm:border-b-0 sm:border-r border-border flex items-center justify-center overflow-hidden">
                      {thumbSrc ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumbSrc}
                          alt={`Fotograma de ${title}`}
                          width={128}
                          height={160}
                          className="h-36 sm:h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-24 sm:h-full w-full flex-col items-center justify-center gap-1 p-3 text-muted-foreground">
                          {ref.source.kind === "link" ? (
                            <Link2 aria-hidden="true" className="size-5" />
                          ) : (
                            <Upload aria-hidden="true" className="size-5" />
                          )}
                          <span className="font-mono text-[10px] uppercase">
                            {ref.source.kind === "link"
                              ? STYLE_PLATFORM_NAMES[ref.source.platform] ?? ref.source.platform
                              : "Archivo"}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Details column */}
                    <div className="flex-1 min-w-0 p-4 flex flex-col gap-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-col gap-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <EntityStatusBadge domain="style_reference" status={ref.status} />
                            <ToneBadge tone="neutral">
                              {ref.source.kind === "link"
                                ? STYLE_PLATFORM_NAMES[ref.source.platform] ?? ref.source.platform
                                : `Archivo · ${formatBytes(ref.source.sizeBytes)}`}
                            </ToneBadge>
                            {ref.metrics?.probe.durationSec ? (
                              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                {formatDecimal(ref.metrics.probe.durationSec)} s
                              </span>
                            ) : null}
                          </div>
                          <Link
                            href={`/app/studio/styles/${ref.id}`}
                            className="text-sm font-semibold text-foreground hover:text-primary transition-colors truncate"
                          >
                            {title}
                          </Link>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button variant="outline" size="sm" className="h-8 text-xs" asChild>
                            <Link href={`/app/studio/styles/${ref.id}`}>
                              Ver detalle
                              <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
                            </Link>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-8 text-muted-foreground hover:text-destructive"
                            aria-label={`Eliminar referencia ${title}`}
                            onClick={() => setDeleteTarget({ kind: "reference", item: ref })}
                          >
                            <Trash2 aria-hidden="true" className="size-3.5" />
                          </Button>
                        </div>
                      </div>

                      <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                        «{ref.userBrief}»
                      </p>

                      {/* Progress for pending / downloading / analysing */}
                      {isInProgress ? (
                        <div className="flex flex-col gap-1.5 rounded-md border border-border bg-secondary/35 px-3 py-2">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-foreground font-medium">
                              {job?.progressLabel ??
                                (ref.status === "downloading"
                                  ? "Descargando vídeo de referencia en el equipo local…"
                                  : ref.status === "analysing"
                                    ? "Extrayendo planos, ritmo, color y fotogramas clave…"
                                    : "En cola para el trabajador local…")}
                            </span>
                            <span className="font-mono text-muted-foreground tabular-nums">
                              {job ? `${pct}% · ${JOB_STATUS_LABELS[job.status]}` : `${pct}%`}
                            </span>
                          </div>
                          <Progress
                            value={pct}
                            aria-label={`Progreso del análisis de ${title}`}
                            className="h-1.5"
                          />
                        </div>
                      ) : null}

                      {/* Awaiting visual agent callout */}
                      {ref.status === "awaiting_visual" ? (
                        <div className="flex flex-col gap-2 rounded-md border border-primary/25 bg-primary-soft/60 px-3 py-2.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                              <Bot aria-hidden="true" className="size-3.5 text-primary" />
                              Esperando análisis visual del agente local (MCP)
                            </span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 text-[11px] bg-background"
                              onClick={() => void handleCopyPrompt(ref)}
                            >
                              {copiedPromptId === ref.id ? (
                                <Check aria-hidden="true" className="size-3 text-success" />
                              ) : (
                                <Copy aria-hidden="true" className="size-3" />
                              )}
                              {copiedPromptId === ref.id ? "Copiada" : "Copiar instrucción"}
                            </Button>
                          </div>
                          <p className="font-mono text-[11px] text-foreground/90 break-words">
                            {agentVisualInstruction(ref)}
                          </p>
                        </div>
                      ) : null}

                      {/* Ready summary metrics + palette */}
                      {ref.status === "ready" && (stats || palette.length > 0) ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                            {stats ? (
                              <>
                                <span>{formatDecimal(stats.cutsPerMin)} cortes/min</span>
                                <span>·</span>
                                <span>{formatDecimal(stats.meanShotSec)} s/plano</span>
                              </>
                            ) : null}
                            {bpm !== undefined ? (
                              <>
                                <span>·</span>
                                <span>{Math.round(bpm)} BPM</span>
                              </>
                            ) : null}
                            {beatRatio !== undefined ? (
                              <>
                                <span>·</span>
                                <span>{formatPercent(beatRatio)} al pulso</span>
                              </>
                            ) : null}
                          </div>

                          {palette.length > 0 ? (
                            <div
                              className="flex items-center gap-1"
                              aria-label="Paleta de color detectada"
                            >
                              {palette.map((hex) => (
                                <span
                                  key={hex}
                                  title={hex}
                                  style={{ backgroundColor: hex }}
                                  className="size-4 rounded-xs border border-border"
                                />
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Failed error */}
                      {ref.status === "failed" && ref.error ? (
                        <Alert
                          variant="destructive"
                          className="border-destructive/30 bg-destructive-soft py-2"
                        >
                          <AlertCircle aria-hidden="true" />
                          <AlertDescription className="text-xs text-destructive">
                            {ref.error}
                          </AlertDescription>
                        </Alert>
                      ) : null}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* New Reference Dialog */}
      <NewReferenceDialog
        businessId={businessId}
        open={newOpen}
        onOpenChange={setNewOpen}
        returnFocusRef={newButtonRef}
        onCreated={() => {
          setFilter("all");
          void loadData(true);
          onDataChanged?.();
        }}
      />

      {/* Attach style to piece Dialog */}
      {attachTarget ? (
        <AttachStyleDialog
          businessId={businessId}
          open={Boolean(attachTarget)}
          onOpenChange={(open) => {
            if (!open) setAttachTarget(null);
          }}
          styleName={attachTarget.name}
          selection={attachTarget.selection}
          onAttached={() => onDataChanged?.()}
        />
      ) : null}

      {/* Edit Business Style Dialog */}
      <Dialog
        open={Boolean(editingStyle)}
        onOpenChange={(open) => {
          if (!open && !savingStyle) {
            setEditingStyle(null);
            setSaveStyleError(null);
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Editar estilo del negocio</DialogTitle>
            <DialogDescription>
              Ajusta el perfil reutilizable «{editingStyle?.name}». Las nuevas versiones de las piezas asociadas usarán estos parámetros.
            </DialogDescription>
          </DialogHeader>
          {editingStyle ? (
            <StyleProfileForm
              key={`${editingStyle.id}:${editingStyle.version}`}
              profile={editingStyle.profile}
              busy={savingStyle}
              error={saveStyleError}
              submitLabel="Guardar cambios del estilo"
              onSave={handleSaveBusinessStyle}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {deleteTarget?.kind === "reference"
                ? "¿Eliminar referencia de estilo?"
                : "¿Eliminar estilo del negocio?"}
            </DialogTitle>
            <DialogDescription>
              {deleteTarget?.kind === "reference"
                ? `Se retirará «${referenceDisplayTitle(deleteTarget.item)}», sus fotogramas y el vídeo privado asociado. Los estilos de negocio guardados conservarán su perfil.`
                : `Se eliminará el estilo reutilizable «${deleteTarget?.item.name ?? ""}» y se desvinculará de las piezas que lo tenían asignado. Las versiones ya renderizadas no cambian.`}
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
              onClick={() => void handleConfirmDelete()}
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
