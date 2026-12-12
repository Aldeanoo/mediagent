"use client";

import * as React from "react";
import { ChipSelect } from "../chip-select";
import { CAMERA_OPTIONS, NEVER_OPTIONS, NEVER_RULE_MAX_LENGTH } from "../options";
import { EMPTY_FLOW_SOCIALS, type NeverItem, type OnboardingFlowDraft } from "../research-types";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { StepProps } from "./types";

const PRIMARY_SOCIALS = [
  { key: "instagram", label: "Instagram", placeholder: "@tunegocio o https://instagram.com/tunegocio" },
  { key: "tiktok", label: "TikTok", placeholder: "@tunegocio" },
  { key: "youtube", label: "YouTube", placeholder: "https://youtube.com/@tunegocio" },
  { key: "facebook", label: "Facebook", placeholder: "https://facebook.com/tunegocio" },
  { key: "website", label: "Web", placeholder: "https://tunegocio.com" },
] as const satisfies ReadonlyArray<{ key: keyof OnboardingFlowDraft["socials"]; label: string; placeholder: string }>;

export function neverRuleLength(never: readonly NeverItem[]): number {
  const texts = never.map((item) => item.text.trim()).filter(Boolean);
  return texts.length === 0 ? 0 : `No quiero ver nunca: ${texts.join("; ")}.`.length;
}

/** Screen 4 · Redes y cámara: links (optional), who talks to the camera, and what to never show. */
export function SocialCameraStep({ draft, update, errors }: StepProps) {
  const cameraValue = draft.dialogueLed === null ? [] : [draft.dialogueLed ? "dialogue" : "ambient"];
  const neverLength = neverRuleLength(draft.never);
  const neverOptions = React.useMemo(() => NEVER_OPTIONS, []);

  const setNever = (values: string[]) => {
    update({
      never: values.map((text) => {
        const known = NEVER_OPTIONS.find((option) => option.value.toLowerCase() === text.toLowerCase());
        return { text, scope: known?.scope ?? null };
      }),
    });
  };

  return (
    <FieldGroup>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium text-foreground">Tus redes</legend>
        <p className="text-xs text-muted-foreground">Opcional. Ponlas solo si ya existen; puedes saltar este bloque.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {PRIMARY_SOCIALS.map(({ key, label, placeholder }) => (
            <Field key={key}>
              <FieldLabel htmlFor={`onboarding-social-${key}`}>{label}</FieldLabel>
              <Input
                id={`onboarding-social-${key}`}
                value={draft.socials[key]}
                placeholder={placeholder}
                aria-invalid={errors.socials ? true : undefined}
                onChange={(event) => update({ socials: { ...draft.socials, [key]: event.target.value } })}
              />
            </Field>
          ))}
        </div>
        {errors.socials ? (
          <p role="alert" className="text-xs text-destructive">
            {errors.socials}
          </p>
        ) : null}
        <div>
          <Button type="button" variant="ghost" size="sm" onClick={() => update({ socials: { ...EMPTY_FLOW_SOCIALS } })}>
            Saltar redes
          </Button>
        </div>
      </fieldset>

      <ChipSelect
        legend="¿Se habla a cámara en tus vídeos?"
        required
        mode="single"
        options={CAMERA_OPTIONS}
        value={cameraValue}
        onChange={(next) => update({ dialogueLed: next[0] === undefined ? null : next[0] === "dialogue" })}
        error={errors.camera}
      />

      <div className="flex flex-col gap-1.5">
        <ChipSelect
          legend="¿Algo que no quieras ver nunca?"
          hint="Opcional. Se guarda como regla de tu negocio."
          options={neverOptions}
          value={draft.never.map((item) => item.text)}
          onChange={setNever}
          otherLabel="Añadir otra"
          error={errors.never}
        />
        {neverLength > 0 ? (
          <FieldDescription aria-live="polite">
            {neverLength} de {NEVER_RULE_MAX_LENGTH} caracteres
          </FieldDescription>
        ) : null}
      </div>
    </FieldGroup>
  );
}
