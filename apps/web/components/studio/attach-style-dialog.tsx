"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ArrowUpRight, CheckCircle2, Clapperboard } from "lucide-react";
import { toast } from "sonner";
import type { ContentItem } from "@mos/schemas";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";

export interface AttachStyleDialogProps {
  businessId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  styleName: string;
  selection: { styleId?: string; styleReferenceId?: string };
  onAttached?: (content: ContentItem) => void;
}

export function AttachStyleDialog({
  businessId,
  open,
  onOpenChange,
  styleName,
  selection,
  onAttached,
}: AttachStyleDialogProps) {
  const [contents, setContents] = React.useState<ContentItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [selectedContentId, setSelectedContentId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [attachedContent, setAttachedContent] = React.useState<ContentItem | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);
    setAttachedContent(null);
    void (async () => {
      try {
        const campaigns = await api.listCampaigns(businessId);
        const details = await Promise.all(
          campaigns.map((camp) => api.getCampaign(camp.id).catch(() => null))
        );
        if (!active) return;
        const items = details
          .flatMap((detail) => detail?.contents ?? [])
          .filter((item) => item.businessId === businessId);
        setContents(items);
        setSelectedContentId((current) =>
          items.some((item) => item.id === current) ? current : items[0]?.id ?? ""
        );
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "No se pudieron cargar las piezas.");
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [businessId, open]);

  const handleAttach = async () => {
    if (!selectedContentId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.attachStyleToContent(businessId, selectedContentId, selection);
      setAttachedContent(updated);
      toast.success(`Estilo aplicado a «${updated.title}»`);
      onAttached?.(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo asociar el estilo a la pieza.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!busy ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Usar estilo en una pieza</DialogTitle>
          <DialogDescription>
            Asocia «{styleName}» a una pieza de contenido. La siguiente versión aplicará este perfil respetando tus reglas activas.
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <Alert variant="destructive" className="border-destructive/30 bg-destructive-soft py-2.5">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs text-destructive">{error}</AlertDescription>
          </Alert>
        ) : null}

        {attachedContent ? (
          <div className="flex flex-col gap-3 rounded-lg border border-success/30 bg-success-soft p-3.5 text-xs">
            <div className="flex items-start gap-2">
              <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success mt-0.5" />
              <div className="flex flex-col gap-1">
                <p className="font-medium text-foreground">
                  Estilo asociado a «{attachedContent.title}»
                </p>
                <p className="text-muted-foreground leading-relaxed">
                  Abre la pestaña Estilo de la pieza para ver la configuración aplicada y los avisos de QA de la versión.
                </p>
              </div>
            </div>
            <div>
              <Button variant="outline" size="sm" asChild>
                <Link
                  href={`/app/studio/${attachedContent.id}?tab=style`}
                  onClick={() => onOpenChange(false)}
                >
                  Abrir ficha de la pieza
                  <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
                </Link>
              </Button>
            </div>
          </div>
        ) : loading ? (
          <div role="status" className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
            <Spinner className="size-4" />
            <span>Cargando piezas del negocio…</span>
          </div>
        ) : contents.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-muted/30 p-6 text-center text-xs text-muted-foreground">
            <Clapperboard aria-hidden="true" className="size-5" />
            <p>Aún no hay piezas creadas en este negocio. Crea una pieza primero desde Estudio.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="attach-style-content">Pieza de destino</Label>
            <Select
              value={selectedContentId}
              onValueChange={setSelectedContentId}
              disabled={busy}
            >
              <SelectTrigger id="attach-style-content" className="h-9 w-full">
                <SelectValue placeholder="Elige una pieza" />
              </SelectTrigger>
              <SelectContent>
                {contents.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={busy}>
              {attachedContent ? "Cerrar" : "Cancelar"}
            </Button>
          </DialogClose>
          {!attachedContent ? (
            <Button
              type="button"
              disabled={busy || loading || !selectedContentId}
              onClick={() => void handleAttach()}
            >
              {busy ? <Spinner data-icon="inline-start" /> : null}
              {busy ? "Asociando…" : "Aplicar a la pieza"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
