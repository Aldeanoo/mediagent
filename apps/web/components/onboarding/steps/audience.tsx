"use client";

import * as React from "react";
import { ChipSelect } from "../chip-select";
import { AUDIENCE_OPTIONS, GOAL_OPTIONS, mergeChips, TONE_OPTIONS } from "../options";
import { ProvenanceTag } from "../research-ui";
import { FieldGroup } from "@/components/ui/field";
import type { StepProps } from "./types";

/** Screen 3 · A quién le hablas: audience, 1-3 goals and the tone. */
export function AudienceStep({ draft, update, suggestions, errors }: StepProps) {
  const audiences = React.useMemo(() => mergeChips(suggestions.audiences, AUDIENCE_OPTIONS), [suggestions.audiences]);
  const goals = React.useMemo(() => mergeChips(suggestions.goals, GOAL_OPTIONS), [suggestions.goals]);
  const tones = React.useMemo(() => mergeChips(suggestions.tones, TONE_OPTIONS), [suggestions.tones]);
  const { provenance } = suggestions;
  return (
    <FieldGroup>
      <div className="flex flex-col gap-2">
        <ChipSelect
          legend="¿A quién le hablas?"
          hint="Hasta 3 públicos."
          max={3}
          options={audiences}
          value={draft.audience}
          onChange={(audience) => update({ audience })}
          otherLabel="Otro"
        />
        {provenance.audience?.value ? <ProvenanceTag suggestion={provenance.audience} /> : null}
      </div>
      <div className="flex flex-col gap-2">
        <ChipSelect
          legend="Objetivos"
          hint="Elige de 1 a 3 objetivos para tu marketing."
          required
          max={3}
          options={goals}
          value={draft.goals}
          onChange={(next) => update({ goals: next })}
          otherLabel="Añadir el mío"
          error={errors.goals}
        />
        {provenance.goals?.value ? <ProvenanceTag suggestion={provenance.goals} /> : null}
      </div>
      <div className="flex flex-col gap-2">
        <ChipSelect
          legend="Tono de tu marca"
          hint="Cómo suena tu negocio. Hasta 3."
          max={3}
          options={tones}
          value={draft.tone}
          onChange={(tone) => update({ tone })}
          otherLabel="Otro"
        />
        {provenance.tone?.value ? <ProvenanceTag suggestion={provenance.tone} /> : null}
      </div>
    </FieldGroup>
  );
}
