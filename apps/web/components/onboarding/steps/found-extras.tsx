"use client";

import * as React from "react";
import { Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ProvenanceTag } from "../research-ui";
import { EXTRA_KEYS, EXTRA_LABELS, type ExtraKey, type FlowExtras, type FoundExtra } from "../research-types";

/**
 * Data the AI found that no question asks for (phone, address, colors…). Nothing is saved
 * unless the owner sees it here and leaves it marked; what is discarded or unmarked stays pending.
 * Renders nothing when the research brought no extras.
 */
export function FoundExtrasBlock({ extras, onChange }: { extras: FlowExtras; onChange: (next: FlowExtras) => void }) {
  const headingId = React.useId();
  const keys = EXTRA_KEYS.filter((key) => extras[key]);
  if (keys.length === 0) return null;

  const change = (key: ExtraKey, patch: Partial<FoundExtra>) => {
    const current = extras[key];
    if (current) onChange({ ...extras, [key]: { ...current, ...patch } });
  };
  const discard = (key: ExtraKey) => {
    const { [key]: _removed, ...rest } = extras;
    onChange(rest);
  };

  return (
    <section role="group" aria-labelledby={headingId} className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-4">
      <div className="flex flex-col gap-1">
        <h3 id={headingId} className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
          Datos que encontró la IA
        </h3>
        <p className="text-xs text-muted-foreground">
          La IA puede equivocarse, sobre todo si hay negocios con el mismo nombre. Solo se guardan los que dejes marcados con «Usar»; el resto queda pendiente en Configuración → Completa tu perfil.
        </p>
      </div>
      <ul className="flex flex-col gap-3">
        {keys.map((key) => {
          const extra = extras[key]!;
          const inputId = `found-${key}`;
          return (
            <li key={key} className="flex flex-col gap-2 rounded-md border border-border bg-background p-3">
              <Field>
                <FieldLabel htmlFor={inputId}>{EXTRA_LABELS[key]}</FieldLabel>
                <Input
                  id={inputId}
                  value={extra.value}
                  onChange={(event) => change(key, { value: event.target.value })}
                  placeholder={key === "brandColors" ? "#9E3321, #3D5229" : undefined}
                />
              </Field>
              <ProvenanceTag suggestion={{ value: extra.value, confidence: extra.confidence, sourceUrl: extra.sourceUrl, sourceLabel: extra.sourceLabel }} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={extra.use}
                    onCheckedChange={(state) => change(key, { use: state === true })}
                    aria-label={`Usar ${EXTRA_LABELS[key].toLowerCase()}`}
                  />
                  Usar
                </label>
                <Button type="button" variant="ghost" size="sm" onClick={() => discard(key)} aria-label={`Descartar ${EXTRA_LABELS[key].toLowerCase()}`}>
                  <X data-icon="inline-start" aria-hidden="true" />
                  Descartar
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
