"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Send } from "lucide-react";
import { toast } from "sonner";
import type { JobHandle, RevisionMode, StyleRule } from "@mos/schemas";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { JOB_STATUS_LABELS } from "@/lib/utils";

export interface FeedbackFormPayload {
  revisionId: string;
  feedback: string;
  learnRule: boolean;
  ruleText?: string;
  /** "new" creates another version; "replace" works on the current one */
  mode: RevisionMode;
}

export interface FeedbackFormResult {
  job?: JobHandle;
  rule?: StyleRule;
}

export interface FeedbackFormProps {
  revisionId: string;
  revisionNumber: number;
  onSubmitFeedback: (payload: FeedbackFormPayload) => Promise<FeedbackFormResult>;
  disabled?: boolean;
  onCancel?: () => void;
  /** Shows where the changes go, next to the submit button. */
  withMode?: boolean;
  /** Why the current version cannot be reworked; it disables "Trabajar en la actual". */
  replaceBlockedReason?: string;
}

const nativeSelectClass =
  "flex h-8 w-auto rounded-md border border-input bg-card px-2.5 py-1 text-sm text-foreground shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export function FeedbackForm({
  revisionId,
  revisionNumber,
  onSubmitFeedback,
  disabled,
  onCancel,
  withMode = false,
  replaceBlockedReason,
}: FeedbackFormProps) {
  const [feedback, setFeedback] = React.useState("");
  const [learnRule, setLearnRule] = React.useState(true);
  const [ruleText, setRuleText] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<FeedbackFormResult | null>(null);
  const [chosenMode, setChosenMode] = React.useState<RevisionMode>("new");
  const mode: RevisionMode = replaceBlockedReason ? "new" : chosenMode;

  React.useEffect(() => {
    setError(null);
    setResult(null);
  }, [revisionId]);

  const feedbackId = `feedback-text-${revisionId}`;
  const learnRuleId = `learn-rule-${revisionId}`;
  const ruleTextId = `rule-text-${revisionId}`;
  const modeId = `revision-mode-${revisionId}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);

    const trimmed = feedback.trim();
    if (!trimmed) {
      setError("Describe qué cambio quieres aplicar en esta versión.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await onSubmitFeedback({
        revisionId,
        feedback: trimmed,
        learnRule,
        ruleText: learnRule && ruleText.trim() ? ruleText.trim() : undefined,
        mode,
      });
      setResult(res);
      setFeedback("");
      setRuleText("");
      toast.success(
        res.rule
          ? "Cambios registrados y guardados como regla"
          : "Cambios registrados"
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudieron enviar los cambios."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={feedbackId}>
          Qué quieres cambiar de v{revisionNumber}
        </Label>
        <Textarea
          id={feedbackId}
          name="feedback"
          placeholder="Ej. El gancho es lento, empieza con la pizza entrando al horno…"
          value={feedback}
          disabled={disabled || submitting}
          onChange={(e) => setFeedback(e.target.value)}
          maxLength={2000}
          rows={3}
          aria-invalid={Boolean(error)}
        />
      </div>

      <div className="flex items-start gap-3 rounded-lg border border-border bg-secondary/40 p-3">
        <Checkbox
          id={learnRuleId}
          aria-labelledby={`${learnRuleId}-label`}
          checked={learnRule}
          disabled={disabled || submitting}
          onCheckedChange={(checked) => setLearnRule(checked === true)}
          className="mt-0.5"
        />
        <div className="flex flex-col gap-0.5 leading-snug">
          <Label id={`${learnRuleId}-label`} htmlFor={learnRuleId} className="cursor-pointer font-medium">
            Guardar como regla del negocio
          </Label>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Aplica este criterio automáticamente en futuras ediciones y controles QA.
          </p>
        </div>
      </div>

      {learnRule ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ruleTextId}>
            Texto resumido de la regla (opcional)
          </Label>
          <Input
            id={ruleTextId}
            name="ruleText"
            autoComplete="off"
            placeholder="Si lo dejas vacío, se usará tu comentario como texto de la regla…"
            value={ruleText}
            disabled={disabled || submitting}
            onChange={(e) => setRuleText(e.target.value)}
            maxLength={300}
          />
        </div>
      ) : null}

      {error ? (
        <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2.5">
          <AlertCircle aria-hidden="true" />
          <AlertDescription className="text-xs text-destructive">
            {error}
          </AlertDescription>
        </Alert>
      ) : null}

      {result ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-success/25 bg-success-soft p-3 text-xs"
        >
          <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success mt-0.5" />
          <div className="flex flex-col gap-0.5">
            <p className="font-medium text-foreground">Cambios registrados.</p>
            {result.rule ? (
              <p className="text-muted-foreground">Regla guardada: «{result.rule.text}»</p>
            ) : null}
            {result.job ? (
              <p className="text-muted-foreground font-mono tabular-nums">
                Trabajo {result.job.jobId} · {JOB_STATUS_LABELS[result.job.status]}
              </p>
            ) : (
              <p className="text-muted-foreground">Ejecución pendiente.</p>
            )}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={disabled || submitting}>
          <Send aria-hidden="true" data-icon="inline-start" />
          {submitting ? "Enviando cambios…" : "Enviar cambios"}
        </Button>
        {withMode ? (
          <>
            <label htmlFor={modeId} className="sr-only">
              Dónde aplicar los cambios
            </label>
            <select
              id={modeId}
              name="mode"
              className={nativeSelectClass}
              value={mode}
              disabled={disabled || submitting}
              aria-describedby={replaceBlockedReason ? `${modeId}-reason` : undefined}
              onChange={(e) => setChosenMode(e.target.value === "replace" ? "replace" : "new")}
            >
              <option value="new">Crear nueva versión</option>
              <option value="replace" disabled={Boolean(replaceBlockedReason)} title={replaceBlockedReason}>
                Trabajar en la actual
              </option>
            </select>
            {replaceBlockedReason ? (
              <span id={`${modeId}-reason`} className="text-xs text-muted-foreground">
                {replaceBlockedReason}
              </span>
            ) : null}
          </>
        ) : null}
        {onCancel ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={submitting}
            onClick={onCancel}
          >
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  );
}
