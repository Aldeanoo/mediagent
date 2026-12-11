"use client";

import { useState } from "react";
import { EditPlan, type StyleRule } from "@mos/schemas";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";

export function RevisionRecovery({ plan, rules, busy, onGenerate }: {
  plan: EditPlan;
  rules: StyleRule[];
  busy: boolean;
  onGenerate: (plan?: EditPlan) => Promise<void>;
}) {
  const [manualPlan, setManualPlan] = useState<string>();
  const [error, setError] = useState<string>();
  const currentPlan = JSON.stringify({ ...plan, rulesApplied: rules.filter(({ active, scope }) =>
    active && (scope === "video" || scope === "all")).map(({ id }) => id) }, null, 2);

  function generateManual() {
    setError(undefined);
    try {
      void onGenerate(EditPlan.parse(JSON.parse(manualPlan ?? currentPlan)));
    } catch {
      setError("Revisa el JSON y los campos del plan de edición antes de continuar.");
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-border p-3">
      <Button type="button" size="sm" disabled={busy} onClick={() => void onGenerate()}>
        {busy ? "Preparando la revisión…" : "Generar nueva revisión"}
      </Button>
      <details className="space-y-2">
        <summary className="cursor-pointer text-sm text-ink-muted">Usar un plan de edición manual</summary>
        <Textarea aria-label="Plan de edición en JSON" className="min-h-44 font-mono text-xs" value={manualPlan ?? currentPlan}
          disabled={busy} onChange={(event) => setManualPlan(event.target.value)} />
        {error ? <p role="alert" className="text-xs text-error">{error}</p> : null}
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={generateManual}>Generar con este plan</Button>
      </details>
    </div>
  );
}
