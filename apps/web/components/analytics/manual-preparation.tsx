"use client";

import { useState, type FormEvent } from "react";
import { Platform, type AnalyticsReport, type ManualPreparationReceipt } from "@mos/schemas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, ApiClientError } from "@/lib/api";
import { dateLabel, downloadText } from "./report-format";

const platforms: Record<(typeof Platform.options)[number], string> = {
  instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", youtube: "YouTube",
  website: "Sitio web", google_business: "Perfil de Empresa en Google",
};
const field = "w-full rounded-lg border border-border bg-panel px-3 py-2 text-sm text-ink";

export function ManualPreparation({ businessId, preparation }: {
  businessId: string;
  preparation: AnalyticsReport["manualPreparation"];
}) {
  const [receipt, setReceipt] = useState<ManualPreparationReceipt>();
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || preparation.status !== "ready") return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const revision = preparation.approvedRevisions.find(({ revisionId }) => revisionId === fields.get("revision"));
    const platform = Platform.safeParse(fields.get("platform"));
    const date = String(fields.get("date") ?? "");
    const copy = String(fields.get("copy") ?? "").trim();
    if (!revision || !platform.success || !date || !copy || fields.get("confirmed") !== "on") return;

    setSending(true);
    setError(undefined);
    setReceipt(undefined);
    try {
      setReceipt(await api.confirmManualPreparation(businessId, {
        contentId: revision.contentId, revisionId: revision.revisionId, platform: platform.data,
        scheduledFor: new Date(date + "Z").toISOString(), copy, confirmed: true,
      }));
      form.reset();
    } catch (failure) {
      setError(failure instanceof ApiClientError && failure.code === "stale_revision"
        ? failure.message : "No se pudo confirmar la preparación. Revisa los datos y vuelve a intentarlo.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Preparación manual</CardTitle>
        <CardDescription>Prepara una pieza para subirla manualmente a la plataforma y descarga el comprobante.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {preparation.status === "disabled" ? (
          <p className="text-ink-muted">Preparación manual desactivada.</p>
        ) : !preparation.approvedRevisions.length ? (
          <p className="text-ink-muted">Aprueba una revisión en Studio para preparar una publicación.</p>
        ) : (
          <form onSubmit={confirm} className="space-y-4">
            <fieldset disabled={sending} className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 sm:col-span-2">
                <span>Revisión aprobada</span>
                <select className={field} name="revision" defaultValue="" required>
                  <option value="" disabled>Selecciona una revisión</option>
                  {preparation.approvedRevisions.map(({ revisionId, number, title }) => (
                    <option key={revisionId} value={revisionId}>{title} · v{number}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span>Plataforma</span>
                <select className={field} name="platform" defaultValue="" required>
                  <option value="" disabled>Selecciona una plataforma</option>
                  {Platform.options.map((platform) => <option key={platform} value={platform}>{platforms[platform]}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span>Fecha prevista (UTC)</span>
                <input className={field} name="date" type="datetime-local" required />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span>Texto de publicación ({preparation.language})</span>
                <textarea className={field} name="copy" rows={3} maxLength={5000} required lang={preparation.language} />
              </label>
              <label className="flex items-start gap-2 sm:col-span-2">
                <input className="mt-1" type="checkbox" name="confirmed" required />
                <span>Confirmo esta preparación para publicación manual.</span>
              </label>
            </fieldset>
            <Button type="submit" disabled={sending}>{sending ? "Confirmando…" : "Confirmar preparación"}</Button>
          </form>
        )}
        {error && <p role="alert">{error}</p>}
        {receipt && (
          <div className="space-y-2 border-t border-border pt-3">
            <p role="status">Preparación confirmada el {dateLabel(receipt.confirmedAt)}.</p>
            <Button type="button" variant="outline" onClick={() => downloadText(
              `preparacion-${receipt.id}.json`, JSON.stringify(receipt, null, 2), "application/json",
            )}>Descargar comprobante</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
