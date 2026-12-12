"use client";

import { useState, type FormEvent } from "react";
import { Users } from "lucide-react";
import { AnalyticsPlatform, Competitor, type Business, type SocialAnalyticsResponse } from "@mos/schemas";
import { api } from "@/lib/api";
import { businessPatch } from "@/lib/business-patch";
import { Button } from "@/components/ui/button";
import { PAGE_SUBNAV_SCROLL_MARGIN } from "@/components/workspace/page-subnav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { networkLabels, sourceLabel } from "./extension-settings";
import { dateLabel, numberLabel } from "./report-format";

type Entry = NonNullable<Business["competitors"]>[number];

export function Competitors({ business, comparison, onSaved }: {
  business: Business;
  comparison: SocialAnalyticsResponse["comparison"];
  onSaved: (business: Business) => void;
}) {
  const [editing, setEditing] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const competitors = business.competitors ?? [];
  const current = editing === undefined ? undefined : competitors[editing];

  function open(index: number) {
    setError("");
    setEditing(index);
  }

  async function save(next: Entry[]) {
    setError("");
    setBusy(true);
    try {
      const updated = await api.updateBusiness(business.id, businessPatch(business, { competitors: next }));
      onSaved(updated);
      setEditing(undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo guardar el competidor.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || editing === undefined) return;
    const form = new FormData(event.currentTarget);
    const entry = Competitor.safeParse({
      name: form.get("name"),
      socialLinks: Object.fromEntries(AnalyticsPlatform.options.map((platform) => [platform, form.get(platform)])),
    });
    if (!entry.success || !Object.values(entry.data.socialLinks).some(Boolean)) {
      setError(entry.success ? "Añade al menos un perfil." : entry.error.issues[0]?.message ?? "Revisa los datos del competidor.");
      return;
    }
    const next = competitors.slice();
    next[editing] = entry.data;
    void save(next);
  }

  return (
    <Card id="competencia" className={`${PAGE_SUBNAV_SCROLL_MARGIN} min-w-0`}>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
              <Users aria-hidden="true" className="size-4 shrink-0 text-primary" />
              Competencia
            </CardTitle>
            <CardDescription>Compara los perfiles del negocio con otras cuentas del sector.</CardDescription>
          </div>
          <Button size="sm" variant="outline" disabled={competitors.length >= 11} onClick={() => open(competitors.length)}>Añadir competidor</Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {competitors.length > 0 ? (
          <ul className="divide-y rounded-lg border">
            {competitors.map((entry, index) => (
              <li key={entry.name + index} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 break-words font-medium">{entry.name}</span>
                <Button aria-label={`Editar ${entry.name}`} variant="ghost" size="sm" onClick={() => open(index)}>Editar</Button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Añade un perfil para empezar a comparar.</p>}
        {comparison?.length ? (
          <ul className="grid gap-3 xl:grid-cols-2" aria-label="Comparación de perfiles">
            {comparison.map((profile) => (
              <li key={profile.profileUrl} className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
                <span className="break-all font-medium">{profile.name} · {networkLabels[profile.platform]}{profile.isOwn ? " · Propio" : ""}</span>
                <dl className="grid grid-cols-2 gap-3">
                  {([
                    ["Seguidores", profile.followers], ["Crecimiento", profile.growth],
                    ["Vistas medias", profile.averageViews], ["Publicaciones por semana", profile.postsPerWeek],
                  ] as const).map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-xs text-muted-foreground">{label}</dt>
                      <dd className="font-medium tabular-nums">{value === undefined ? "—" : numberLabel(Math.round(value * 10) / 10)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-xs text-muted-foreground">{profile.source ? sourceLabel(profile.source) + " · " + (profile.collectedAt ? dateLabel(profile.collectedAt) : "Fecha sin registrar") : "Pendiente de lectura"}</p>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
      <Dialog open={editing !== undefined} onOpenChange={(value) => { if (!value && !busy) setEditing(undefined); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{current ? "Editar competidor" : "Añadir competidor"}</DialogTitle>
            <DialogDescription>Escribe el nombre y al menos un usuario o enlace de perfil.</DialogDescription>
          </DialogHeader>
          <form key={editing} onSubmit={submit} className="flex flex-col gap-4">
            <FieldGroup className="gap-3">
              <Field>
                <FieldLabel htmlFor="competitor-name">Nombre</FieldLabel>
                <Input id="competitor-name" name="name" defaultValue={current?.name} required maxLength={120} />
              </Field>
              {AnalyticsPlatform.options.map((platform) => (
                <Field key={platform}>
                  <FieldLabel htmlFor={`competitor-${platform}`}>{networkLabels[platform]}</FieldLabel>
                  <Input id={`competitor-${platform}`} name={platform} defaultValue={current?.socialLinks[platform]} placeholder="@usuario" />
                </Field>
              ))}
            </FieldGroup>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              {current && <Button type="button" variant="outline" disabled={busy} onClick={() => void save(competitors.filter((_, index) => index !== editing))}>Quitar competidor</Button>}
              <Button type="submit" disabled={busy}>{busy ? "Guardando…" : "Guardar competidor"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
