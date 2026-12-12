"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";
import type {
  BusinessStyle,
  ContentItem,
  RenderStyle,
  Revision,
  StyleReference,
} from "@mos/schemas";
import {
  EmptyStateCard,
  formatQaCheckName,
  ToneBadge,
} from "@/components/studio/ui-primitives";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import {
  COLOR_PRESET_LABELS,
  formatDecimal,
  POSITION_LABELS,
  referenceDisplayTitle,
  STYLE_APPLIED_FIELD_LABELS,
  SUBTITLE_STYLE_LABELS,
  summarizeStyleProfile,
} from "@/lib/style-reference-helpers";
import { cn } from "@/lib/utils";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring";

export interface PieceStylePanelProps {
  businessId: string;
  content: ContentItem;
  resolvedStyle?: RenderStyle;
  revision?: Revision | null;
  onUpdated: () => Promise<void> | void;
}

export function PieceStylePanel({
  businessId,
  content,
  resolvedStyle,
  revision,
  onUpdated,
}: PieceStylePanelProps) {
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [loadingOptions, setLoadingOptions] = React.useState(false);
  const [businessStyles, setBusinessStyles] = React.useState<BusinessStyle[]>([]);
  const [readyReferences, setReadyReferences] = React.useState<StyleReference[]>([]);
  const [selectedValue, setSelectedValue] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const planStyle = revision?.editPlan?.style;
  const activeStyle = resolvedStyle ?? planStyle;
  const profile = activeStyle?.profile;
  const appliedFields = planStyle?.applied ?? activeStyle?.applied ?? [];
  const activeDeliverable = revision?.final ?? revision?.preview;
  const styleQaChecks = (activeDeliverable?.qa?.checks ?? []).filter((check) =>
    check.name.startsWith("style_")
  );
  const styleWarnings = styleQaChecks.filter((check) => !check.passed);
  const stylePassed = styleQaChecks.filter((check) => check.passed);
  const orderedStyleChecks = [...styleWarnings, ...stylePassed];

  const isAttachedOnContent = Boolean(content.styleId || content.styleReferenceId);
  const styleSourceKind = content.styleId
    ? "business"
    : content.styleReferenceId
      ? "reference"
      : planStyle?.styleId
        ? "business"
        : planStyle?.styleReferenceId
          ? "reference"
          : null;
  const styleRefId = content.styleReferenceId ?? planStyle?.styleReferenceId;

  const openPicker = async () => {
    setError(null);
    setSelectedValue(
      content.styleId
        ? `style:${content.styleId}`
        : content.styleReferenceId
          ? `ref:${content.styleReferenceId}`
          : ""
    );
    setPickerOpen(true);
    setLoadingOptions(true);
    try {
      const [styles, refs] = await Promise.all([
        api.listBusinessStyles(businessId),
        api.listStyleReferences(businessId),
      ]);
      setBusinessStyles(styles);
      setReadyReferences(refs.filter((ref) => ref.status === "ready"));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudieron cargar los estilos disponibles."
      );
    } finally {
      setLoadingOptions(false);
    }
  };

  const applySelection = async (selection: { styleId?: string; styleReferenceId?: string }) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.attachStyleToContent(businessId, content.id, selection);
      setPickerOpen(false);
      toast.success(
        selection.styleId || selection.styleReferenceId
          ? "Estilo actualizado. Se aplicará en la siguiente versión."
          : "Estilo retirado de la pieza. La siguiente versión usará los valores base."
      );
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo actualizar el estilo de la pieza.");
    } finally {
      setSaving(false);
    }
  };

  const handlePickerSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedValue) {
      await applySelection({});
      return;
    }
    if (selectedValue.startsWith("style:")) {
      await applySelection({ styleId: selectedValue.slice("style:".length) });
    } else if (selectedValue.startsWith("ref:")) {
      await applySelection({ styleReferenceId: selectedValue.slice("ref:".length) });
    }
  };

  return (
    <div className="flex flex-col gap-4" data-testid="piece-style-panel">
      {!revision ? (
        <p className="text-xs text-muted-foreground">
          Esta pieza todavía no tiene revisiones. El estilo que elijas se aplicará en la primera versión.
        </p>
      ) : null}
      {error && !pickerOpen ? (
        <Alert variant="destructive" className="border-destructive/30 bg-destructive-soft py-2">
          <AlertCircle aria-hidden="true" />
          <AlertDescription className="text-xs text-destructive">{error}</AlertDescription>
        </Alert>
      ) : null}

      {!profile ? (
        <EmptyStateCard
          icon={Palette}
          title="Sin estilo asociado a esta pieza"
          description="Elige un estilo guardado del negocio o una referencia lista para orientar el ritmo, el color y los subtítulos de la siguiente versión."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button type="button" size="sm" onClick={() => void openPicker()}>
                <Sparkles aria-hidden="true" data-icon="inline-start" />
                Elegir estilo
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/app/studio?tab=styles">
                  Ir a Estilos
                  <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
                </Link>
              </Button>
            </div>
          }
        />
      ) : (
        <>
          {/* Applied style summary */}
          <div className="rounded-lg border border-border bg-muted/25 p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex flex-col gap-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <ToneBadge tone="primary">
                    {styleSourceKind === "business"
                      ? "Estilo del negocio"
                      : "Referencia de vídeo"}
                  </ToneBadge>
                  {!isAttachedOnContent ? (
                    <ToneBadge tone="neutral">Usado en v{revision?.number ?? 1}</ToneBadge>
                  ) : null}
                </div>
                <h3 className="font-sans text-sm font-semibold text-foreground">
                  {profile.name}
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {summarizeStyleProfile(profile)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  disabled={saving}
                  onClick={() => void openPicker()}
                >
                  <SlidersHorizontal aria-hidden="true" data-icon="inline-start" />
                  Cambiar estilo
                </Button>
                {isAttachedOnContent ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs text-destructive hover:text-destructive hover:bg-destructive-soft"
                    disabled={saving}
                    onClick={() => void applySelection({})}
                  >
                    <Unlink aria-hidden="true" data-icon="inline-start" />
                    Quitar estilo
                  </Button>
                ) : null}
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 border-t border-border pt-3 text-xs">
              <div>
                <dt className="text-[11px] text-muted-foreground">Ritmo objetivo</dt>
                <dd className="font-mono font-medium text-foreground tabular-nums">
                  {formatDecimal(profile.cutRhythm.targetShotSec[0])}–
                  {formatDecimal(profile.cutRhythm.targetShotSec[1])} s
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">Gancho</dt>
                <dd className="font-mono font-medium text-foreground tabular-nums">
                  {formatDecimal(profile.hook.seconds)} s
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">Color</dt>
                <dd className="font-medium text-foreground">
                  {COLOR_PRESET_LABELS[profile.color.preset]}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">Subtítulos</dt>
                <dd className="font-medium text-foreground">
                  {SUBTITLE_STYLE_LABELS[profile.subtitles.style]} ·{" "}
                  {POSITION_LABELS[profile.subtitles.position] ?? profile.subtitles.position}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[11px] text-muted-foreground">
                Las reglas activas del negocio prevalecen sobre el estilo cuando coinciden.
              </span>
              <Link
                href={styleRefId ? `/app/studio/styles/${styleRefId}` : "/app/studio?tab=styles"}
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline underline-offset-4"
              >
                {styleRefId ? "Abrir detalle de la referencia" : "Ver en Estudio › Estilos"}
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* Honoured fields (EditPlan.style.applied) */}
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-foreground">
              Campos aplicados en esta versión
              {revision ? ` (v${revision.number})` : ""}
            </p>
            {appliedFields.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {appliedFields.map((field) => (
                  <ToneBadge key={field} tone="success" className="gap-1">
                    <CheckCircle2 aria-hidden="true" className="size-3" />
                    {STYLE_APPLIED_FIELD_LABELS[field] ?? field}
                  </ToneBadge>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                El estilo está asociado a la pieza y se incorporará en la siguiente versión generada.
              </p>
            )}
          </div>

          {/* Style conformance QA checks & warnings */}
          <div className="flex flex-col gap-2.5 pt-2 border-t border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-foreground">
                Conformidad con el estilo (QA)
              </p>
              {styleQaChecks.length > 0 ? (
                <ToneBadge
                  tone={styleWarnings.length > 0 ? "warning" : "success"}
                  className="font-mono text-[11px] tabular-nums"
                >
                  {styleWarnings.length > 0
                    ? `${styleWarnings.length} ${styleWarnings.length === 1 ? "aviso" : "avisos"} · ${stylePassed.length}/${styleQaChecks.length} cumplidos`
                    : `${stylePassed.length}/${styleQaChecks.length} cumplidos`}
                </ToneBadge>
              ) : null}
            </div>

            {orderedStyleChecks.length > 0 ? (
              <div className="flex flex-col divide-y divide-border rounded-lg border border-border overflow-hidden">
                {orderedStyleChecks.map((check, idx) => {
                  const isWarn = !check.passed;
                  return (
                    <div
                      key={`${check.name}-${idx}`}
                      className={cn(
                        "flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs",
                        isWarn ? "bg-warning-soft" : "bg-card"
                      )}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        {isWarn ? (
                          <AlertTriangle
                            aria-hidden="true"
                            className="size-4 shrink-0 text-warning-foreground mt-0.5"
                          />
                        ) : (
                          <CheckCircle2
                            aria-hidden="true"
                            className="size-4 shrink-0 text-success mt-0.5"
                          />
                        )}
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <span className="font-medium text-foreground">
                            {formatQaCheckName(check.name)}
                          </span>
                          {check.detail ? (
                            <span className="text-muted-foreground leading-relaxed">
                              {check.detail}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <ToneBadge
                        tone={isWarn ? "warning" : "success"}
                        className="shrink-0"
                      >
                        {isWarn ? "Aviso" : "Cumplido"}
                      </ToneBadge>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Todavía no hay mediciones QA de estilo para esta versión. Se mostrarán tras generar la vista previa.
              </p>
            )}
          </div>
        </>
      )}

      {/* Change Style Dialog */}
      <Dialog
        open={pickerOpen}
        onOpenChange={(open) => {
          if (!open && !saving) setPickerOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Seleccionar estilo para la pieza</DialogTitle>
            <DialogDescription>
              Elige un estilo guardado del negocio o una referencia lista. El cambio se tendrá en cuenta en la siguiente versión.
            </DialogDescription>
          </DialogHeader>

          {error ? (
            <Alert variant="destructive" className="border-destructive/30 bg-destructive-soft py-2">
              <AlertCircle aria-hidden="true" />
              <AlertDescription className="text-xs text-destructive">{error}</AlertDescription>
            </Alert>
          ) : null}

          <form onSubmit={handlePickerSubmit} className="flex flex-col gap-4">
            {loadingOptions ? (
              <div role="status" className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
                <Spinner className="size-4" />
                <span>Cargando estilos y referencias listas…</span>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="piece-style-select">Estilo o referencia</Label>
                <select
                  id="piece-style-select"
                  className={selectClass}
                  value={selectedValue}
                  disabled={saving}
                  onChange={(event) => setSelectedValue(event.target.value)}
                >
                  <option value="">Sin estilo específico</option>
                  {businessStyles.length > 0 ? (
                    <optgroup label="Estilos del negocio">
                      {businessStyles.map((style) => (
                        <option key={style.id} value={`style:${style.id}`}>
                          {style.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {readyReferences.length > 0 ? (
                    <optgroup label="Referencias de vídeo listas">
                      {readyReferences.map((ref) => (
                        <option key={ref.id} value={`ref:${ref.id}`}>
                          {referenceDisplayTitle(ref)}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
              </div>
            )}

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={saving}>
                  Cancelar
                </Button>
              </DialogClose>
              <Button type="submit" disabled={saving || loadingOptions}>
                {saving ? <Spinner data-icon="inline-start" /> : null}
                {saving ? "Guardando…" : "Guardar selección"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
