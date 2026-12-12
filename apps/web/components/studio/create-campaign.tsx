"use client";

import * as React from "react";
import { CreateCampaignBody, type Campaign } from "@mos/schemas";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { intakeError } from "@/lib/intake-upload";

type FieldErrors = Partial<Record<"title" | "objective", string>>;

/** Inline form: also reused inside the "Crear pieza" dialog, where nesting a second dialog would trap focus. */
export function CreateCampaignForm({ businessId, onCreated, onCancel, onWorkingChange, autoFocus = true }: {
  businessId: string; onCreated(campaign: Campaign): void; onCancel?(): void; onWorkingChange?(working: boolean): void; autoFocus?: boolean;
}) {
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [failure, setFailure] = React.useState("");
  const [working, setWorking] = React.useState(false);
  const busy = React.useRef(false);
  const prefix = React.useId();
  const titleRef = React.useRef<HTMLInputElement>(null);
  const objectiveRef = React.useRef<HTMLTextAreaElement>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (busy.current) return;
    const form = new FormData(event.currentTarget);
    const parsed = CreateCampaignBody.safeParse({ title: form.get("title"), objective: form.get("objective") });
    if (!parsed.success) {
      const next: FieldErrors = {};
      if (parsed.error.issues.some(({ path }) => path[0] === "title")) {
        next.title = String(form.get("title") ?? "").trim() ? "El título admite hasta 120 caracteres." : "Escribe un título.";
      }
      if (parsed.error.issues.some(({ path }) => path[0] === "objective")) {
        next.objective = String(form.get("objective") ?? "").trim() ? "El objetivo admite hasta 1000 caracteres." : "Escribe el objetivo de la campaña.";
      }
      setErrors(next);
      setFailure("");
      (next.title ? titleRef : objectiveRef).current?.focus();
      return;
    }
    busy.current = true;
    setWorking(true);
    onWorkingChange?.(true);
    setErrors({});
    setFailure("");
    try { onCreated(await api.createCampaign(businessId, parsed.data)); }
    catch (reason) { setFailure(intakeError(reason)); }
    finally { busy.current = false; setWorking(false); onWorkingChange?.(false); }
  }

  return (
    <form onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-4" aria-label="Crear campaña">
      <FieldGroup className="gap-4">
        <Field data-invalid={errors.title ? true : undefined}>
          <FieldLabel htmlFor={prefix + "-title"}>Título</FieldLabel>
          <Input id={prefix + "-title"} ref={titleRef} name="title" maxLength={120} autoComplete="off" autoFocus={autoFocus}
            required aria-required="true" aria-invalid={errors.title ? true : undefined}
            aria-describedby={errors.title ? prefix + "-title-error" : undefined} />
          {errors.title && <FieldError id={prefix + "-title-error"}>{errors.title}</FieldError>}
        </Field>
        <Field data-invalid={errors.objective ? true : undefined}>
          <FieldLabel htmlFor={prefix + "-objective"}>Objetivo</FieldLabel>
          <Textarea id={prefix + "-objective"} ref={objectiveRef} name="objective" maxLength={1000} rows={3}
            required aria-required="true" aria-invalid={errors.objective ? true : undefined}
            aria-describedby={prefix + "-objective-help" + (errors.objective ? " " + prefix + "-objective-error" : "")} />
          <FieldDescription id={prefix + "-objective-help"}>Qué quieres conseguir con este lote de piezas.</FieldDescription>
          {errors.objective && <FieldError id={prefix + "-objective-error"}>{errors.objective}</FieldError>}
        </Field>
      </FieldGroup>
      {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
      <div className="flex justify-end gap-2">
        {onCancel && <Button type="button" variant="outline" disabled={working} onClick={onCancel}>Cancelar</Button>}
        <Button type="submit" disabled={working}>{working ? "Creando campaña…" : "Crear campaña"}</Button>
      </div>
    </form>
  );
}

export function CreateCampaignDialog({ businessId, open, onOpenChange, onCreated }: {
  businessId: string; open: boolean; onOpenChange(open: boolean): void; onCreated(campaign: Campaign): void;
}) {
  const [working, setWorking] = React.useState(false);
  // Esc, an outside click or the close button must not hide a request that is still creating the campaign.
  const requestOpenChange = (next: boolean) => { if (!next && working) return; onOpenChange(next); };
  return (
    <Dialog open={open} onOpenChange={requestOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:max-w-lg sm:p-6">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="text-xl">Crear campaña</DialogTitle>
          <DialogDescription>Una campaña agrupa las piezas que persiguen un mismo objetivo.</DialogDescription>
        </DialogHeader>
        <CreateCampaignForm businessId={businessId} onCancel={() => onOpenChange(false)} onWorkingChange={setWorking}
          onCreated={(campaign) => { onOpenChange(false); onCreated(campaign); }} />
      </DialogContent>
    </Dialog>
  );
}
