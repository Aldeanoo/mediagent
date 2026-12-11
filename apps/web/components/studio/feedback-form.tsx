"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Send } from "lucide-react";
import type { JobHandle, StyleRule } from "@mos/schemas";
import { Button } from "@/components/ui/button";
import { CheckboxField } from "@/components/ui/controls";
import { Input, Label, Textarea } from "@/components/ui/input";

export interface FeedbackFormPayload {
  revisionId: string;
  feedback: string;
  learnRule: boolean;
  ruleText?: string;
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
}

export function FeedbackForm({
  revisionId,
  revisionNumber,
  onSubmitFeedback,
  disabled,
}: FeedbackFormProps) {
  const [feedback, setFeedback] = React.useState("");
  const [learnRule, setLearnRule] = React.useState(true);
  const [ruleText, setRuleText] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<FeedbackFormResult | null>(null);

  React.useEffect(() => {
    setError(null);
    setResult(null);
  }, [revisionId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);

    const trimmed = feedback.trim();
    if (!trimmed) {
      setError("Describe qué cambio quieres aplicar en esta revisión.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await onSubmitFeedback({
        revisionId,
        feedback: trimmed,
        learnRule,
        ruleText: learnRule && ruleText.trim() ? ruleText.trim() : undefined,
      });
      setResult(res);
      setFeedback("");
      setRuleText("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo enviar la solicitud de cambios."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor={`feedback-text-${revisionId}`}>
          Pedir cambios sobre la revisión v{revisionNumber}
        </Label>
        <Textarea
          id={`feedback-text-${revisionId}`}
          placeholder="Ej. Baja los subtítulos al tercio inferior para que no tapen la pala al sacar la pizza."
          value={feedback}
          disabled={disabled || submitting}
          onChange={(e) => setFeedback(e.target.value)}
          maxLength={2000}
        />
      </div>

      <CheckboxField
        id={`learn-rule-${revisionId}`}
        checked={learnRule}
        onCheckedChange={setLearnRule}
        disabled={disabled || submitting}
        label="Guardar como regla del negocio"
        description="El agente aplicará esta corrección automáticamente en los próximos reels y el control de calidad la verificará."
      />

      {learnRule ? (
        <div className="space-y-1.5">
          <Label htmlFor={`rule-text-${revisionId}`}>
            Texto resumido de la regla (opcional)
          </Label>
          <Input
            id={`rule-text-${revisionId}`}
            placeholder="Si lo dejas vacío, el agente redactará la regla a partir de tu comentario."
            value={ruleText}
            disabled={disabled || submitting}
            onChange={(e) => setRuleText(e.target.value)}
            maxLength={300}
          />
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[#ecc0c0] bg-error-soft p-3 text-xs text-error"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      ) : null}

      {result ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-[#bdd9ca] bg-ok-soft p-3 text-xs text-ok space-y-1"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium text-ink">Cambios enviados al estudio.</p>
            {result.rule ? (
              <p className="text-ink-muted">
                Regla guardada: «{result.rule.text}»
              </p>
            ) : null}
            {result.job ? (
              <p className="text-ink-muted font-mono">
                Trabajo encolado: {result.job.jobId}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      <Button type="submit" variant="secondary" disabled={disabled || submitting}>
        <Send className="h-4 w-4" />
        {submitting ? "Enviando cambios..." : "Pedir cambios"}
      </Button>
    </form>
  );
}
