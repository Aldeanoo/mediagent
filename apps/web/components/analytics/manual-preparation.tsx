"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Download, Send } from "lucide-react";
import { toast } from "sonner";
import { Platform, type AnalyticsReport, type ManualPreparationReceipt } from "@mos/schemas";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiClientError } from "@/lib/api";
import { dateLabel, downloadText } from "./report-format";

const platforms: Record<(typeof Platform.options)[number], string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  website: "Sitio web",
  google_business: "Perfil de Empresa en Google",
};

const nativeSelectClass =
  "flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm text-foreground shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export function ManualPreparation({
  businessId,
  preparation,
}: {
  businessId: string;
  preparation: AnalyticsReport["manualPreparation"];
}) {
  const [receipt, setReceipt] = useState<ManualPreparationReceipt>();
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || preparation.status !== "ready") return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const revision = preparation.approvedRevisions.find(
      ({ revisionId }) => revisionId === fields.get("revision")
    );
    const platform = Platform.safeParse(fields.get("platform"));
    const date = String(fields.get("date") ?? "");
    const copy = String(fields.get("copy") ?? "").trim();
    if (!revision || !platform.success || !date || !copy || !confirmed) return;

    setSending(true);
    setError(undefined);
    setReceipt(undefined);
    try {
      setReceipt(
        await api.confirmManualPreparation(businessId, {
          contentId: revision.contentId,
          revisionId: revision.revisionId,
          platform: platform.data,
          scheduledFor: new Date(date + "Z").toISOString(),
          copy,
          confirmed: true,
        })
      );
      form.reset();
      setConfirmed(false);
      toast.success("Preparación manual confirmada");
    } catch (failure) {
      setError(
        failure instanceof ApiClientError && failure.code === "stale_revision"
          ? failure.message
          : "No se pudo confirmar la preparación. Revisa los datos y vuelve a intentarlo."
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
          <Send aria-hidden="true" className="size-4 shrink-0 text-primary" />
          Preparación manual
        </CardTitle>
        <CardDescription>
          Prepara una pieza para subirla manualmente a la plataforma y descarga el comprobante.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {preparation.status === "disabled" ? (
          <p className="text-muted-foreground">Preparación manual desactivada.</p>
        ) : !preparation.approvedRevisions.length ? (
          <p className="text-muted-foreground">
            Aprueba una revisión en Studio para preparar una publicación.
          </p>
        ) : (
          <form onSubmit={confirm} className="flex flex-col gap-4">
            <fieldset disabled={sending} className="grid gap-3.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="mp-revision">Revisión aprobada</Label>
                <select
                  id="mp-revision"
                  className={nativeSelectClass}
                  name="revision"
                  defaultValue=""
                  required
                >
                  <option value="" disabled>
                    Selecciona una revisión
                  </option>
                  {preparation.approvedRevisions.map(({ revisionId, number, title }) => (
                    <option key={revisionId} value={revisionId}>
                      {title} · v{number}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="mp-platform">Plataforma</Label>
                <select
                  id="mp-platform"
                  className={nativeSelectClass}
                  name="platform"
                  defaultValue=""
                  required
                >
                  <option value="" disabled>
                    Selecciona una plataforma
                  </option>
                  {Platform.options.map((platform) => (
                    <option key={platform} value={platform}>
                      {platforms[platform]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="mp-date">Fecha prevista (UTC)</Label>
                <Input
                  id="mp-date"
                  name="date"
                  type="datetime-local"
                  required
                  className="h-9"
                />
              </div>
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="mp-copy">
                  Texto de publicación ({preparation.language})
                </Label>
                <Textarea
                  id="mp-copy"
                  name="copy"
                  rows={3}
                  maxLength={5000}
                  required
                  lang={preparation.language}
                  placeholder="Escribe el copy definitivo para la publicación…"
                />
              </div>
              <div className="flex items-start gap-2.5 sm:col-span-2 rounded-lg border border-border bg-secondary/40 p-3">
                <Checkbox
                  id="mp-confirmed"
                  checked={confirmed}
                  onCheckedChange={(checked) => setConfirmed(checked === true)}
                  className="mt-0.5"
                />
                <Label htmlFor="mp-confirmed" className="cursor-pointer font-normal leading-snug">
                  Confirmo esta preparación para publicación manual.
                </Label>
              </div>
            </fieldset>
            <div>
              <Button type="submit" size="sm" disabled={sending}>
                {sending ? "Confirmando…" : "Confirmar preparación"}
              </Button>
            </div>
          </form>
        )}

        {error ? (
          <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2.5">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs text-destructive">
              {error}
            </AlertDescription>
          </Alert>
        ) : null}

        {receipt ? (
          <>
            <Separator />
            <div className="flex flex-col gap-2.5">
              <p role="status" className="flex items-center gap-2 text-xs text-foreground">
                <CheckCircle2 aria-hidden="true" className="size-4 text-success" />
                <span>Preparación confirmada el {dateLabel(receipt.confirmedAt)}.</span>
              </p>
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadText(
                      `preparacion-${receipt.id}.json`,
                      JSON.stringify(receipt, null, 2),
                      "application/json"
                    )
                  }
                >
                  <Download aria-hidden="true" data-icon="inline-start" />
                  Descargar comprobante
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
