"use client";

import * as React from "react";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { slugify } from "@/lib/utils";
import type { StepProps } from "./types";

export interface BusinessStepProps extends StepProps {
  nameRef: React.RefObject<HTMLInputElement | null>;
  link: string;
  onLinkChange: (next: string) => void;
}

/** Screen 1 · Tu negocio: name, city and the one link the research starts from. */
export function BusinessStep({ draft, update, errors, nameRef, link, onLinkChange }: BusinessStepProps) {
  // slugify of an empty name is random, so nothing is shown (or hydrated) until there is a name.
  const slug = draft.name.trim() ? slugify(draft.name) : "";
  return (
    <FieldGroup>
      <Field data-invalid={errors.name ? true : undefined}>
        <FieldLabel htmlFor="onboarding-name">Nombre del negocio *</FieldLabel>
        <Input
          id="onboarding-name"
          ref={nameRef}
          autoComplete="organization"
          value={draft.name}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "onboarding-name-error" : slug ? "onboarding-name-folder" : undefined}
          onChange={(event) => update({ name: event.target.value })}
          placeholder="Por ejemplo: Fuoco Lento"
        />
        {errors.name ? (
          <FieldError id="onboarding-name-error">{errors.name}</FieldError>
        ) : slug ? (
          <FieldDescription id="onboarding-name-folder">Carpeta: workspaces/{slug}</FieldDescription>
        ) : null}
      </Field>
      <Field>
        <FieldLabel htmlFor="onboarding-city">Ciudad</FieldLabel>
        <Input
          id="onboarding-city"
          autoComplete="address-level2"
          value={draft.city}
          onChange={(event) => update({ city: event.target.value })}
          placeholder="Por ejemplo: Valencia"
        />
        <FieldDescription>Ayuda a encontrar tu negocio entre otros con el mismo nombre.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="onboarding-link">Tu web o Instagram (opcional)</FieldLabel>
        <Input
          id="onboarding-link"
          inputMode="url"
          value={link}
          onChange={(event) => onLinkChange(event.target.value)}
          placeholder="https://tunegocio.com o @tunegocio"
        />
        <FieldDescription>
          La IA lo usa para sugerirte el resto. Si lo pones, también lo guardamos como tu perfil.
        </FieldDescription>
      </Field>
    </FieldGroup>
  );
}
