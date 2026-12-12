"use client";

import * as React from "react";
import { ChipSelect } from "../chip-select";
import { CONTENT_LANGUAGE_OPTIONS, mergeChips, SECTOR_OPTIONS } from "../options";
import { ProvenanceTag } from "../research-ui";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import type { StepProps } from "./types";

/** Screen 2 · Qué haces: sector, offering and the language of the posts. */
export function OfferingStep({ draft, update, suggestions }: StepProps) {
  const sectors = React.useMemo(() => mergeChips(suggestions.sectors, SECTOR_OPTIONS), [suggestions.sectors]);
  return (
    <FieldGroup>
      <div className="flex flex-col gap-2">
        <ChipSelect
          legend="¿Qué haces?"
          hint="Elige la actividad que mejor te describe o escribe la tuya."
          mode="single"
          options={sectors}
          value={draft.sector ? [draft.sector] : []}
          onChange={(next) => update({ sector: next[0] ?? "" })}
          otherLabel="Otro"
        />
        {suggestions.provenance.sector?.value ? <ProvenanceTag suggestion={suggestions.provenance.sector} /> : null}
      </div>
      <Field>
        <FieldLabel htmlFor="onboarding-offering">¿Qué vendes o qué ofreces?</FieldLabel>
        <Textarea
          id="onboarding-offering"
          rows={3}
          value={draft.offering}
          maxLength={600}
          onChange={(event) => update({ offering: event.target.value })}
          placeholder="Por ejemplo: pizzas al horno de leña y menú del día"
        />
        <FieldDescription>Con una o dos frases basta; el agente la usa para escribir tus textos.</FieldDescription>
      </Field>
      <ChipSelect
        legend="Idioma del contenido"
        hint="El idioma de tus publicaciones y subtítulos."
        mode="single"
        options={CONTENT_LANGUAGE_OPTIONS}
        value={[draft.contentLanguage]}
        onChange={(next) => update({ contentLanguage: next[0] ?? draft.contentLanguage })}
      />
    </FieldGroup>
  );
}
