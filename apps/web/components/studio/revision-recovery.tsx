"use client";

import { useState } from "react";
import { AlertCircle } from "lucide-react";
import { EditPlan, type StyleRule } from "@mos/schemas";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function RevisionRecovery({
  plan,
  rules,
  busy,
  onGenerate,
}: {
  plan: EditPlan;
  rules: StyleRule[];
  busy: boolean;
  onGenerate: (plan?: EditPlan) => Promise<void>;
}) {
  const [manualPlan, setManualPlan] = useState<string>();
  const [error, setError] = useState<string>();
  const currentPlan = JSON.stringify(
    {
      ...plan,
      rulesApplied: rules
        .filter(({ active, scope }) => active && (scope === "video" || scope === "all"))
        .map(({ id }) => id),
    },
    null,
    2
  );

  function generateManual() {
    setError(undefined);
    try {
      void onGenerate(EditPlan.parse(JSON.parse(manualPlan ?? currentPlan)));
    } catch {
      setError("Revisa el JSON y los campos del plan de edición antes de continuar.");
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-secondary/35 p-3.5">
      <div>
        <Button type="button" size="sm" disabled={busy} onClick={() => void onGenerate()}>
          {busy ? "Preparando la revisión…" : "Generar nueva revisión"}
        </Button>
      </div>
      <details className="flex flex-col gap-2">
        <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
          Usar un plan de edición manual
        </summary>
        <div className="mt-2 flex flex-col gap-2.5">
          <Textarea
            aria-label="Plan de edición en JSON"
            className="min-h-44 font-mono text-xs"
            value={manualPlan ?? currentPlan}
            disabled={busy}
            spellCheck={false}
            onChange={(event) => setManualPlan(event.target.value)}
          />
          {error ? (
            <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2">
              <AlertCircle aria-hidden="true" />
              <AlertDescription className="text-xs text-destructive">
                {error}
              </AlertDescription>
            </Alert>
          ) : null}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={generateManual}
            >
              Generar con este plan
            </Button>
          </div>
        </div>
      </details>
    </div>
  );
}
