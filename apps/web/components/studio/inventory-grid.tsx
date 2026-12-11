"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Film, HardDrive, Image as ImageIcon, Upload } from "lucide-react";
import type { MediaAsset } from "@mos/schemas";
import { api } from "@/lib/api";
import { formatBytes, formatDuration } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export function InventoryGrid({
  businessId,
  assets,
}: {
  businessId: string;
  assets: MediaAsset[];
}) {
  const [uploadNotice, setUploadNotice] = React.useState<string | null>(null);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [posterUrls, setPosterUrls] = React.useState<Record<string, string>>({});
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    let cancelled = false;
    const toResolve = assets.filter((asset) => {
      const p = asset.derived.posterPath;
      return Boolean(p && !p.startsWith("/") && !p.startsWith("http"));
    });
    if (toResolve.length === 0) {
      setPosterUrls({});
      return;
    }
    void Promise.all(
      toResolve.map(async (asset) => {
        try {
          const signed = await api.assetPosterUrl(asset.id);
          return signed.location === "remote" ? ([asset.id, signed.url] as const) : null;
        } catch {
          return null;
        }
      })
    ).then((pairs) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const pair of pairs) {
        if (pair) next[pair[0]] = pair[1];
      }
      setPosterUrls(next);
    });
    return () => {
      cancelled = true;
    };
  }, [assets]);

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadNotice(null);
    setUploadError(null);
    setUploading(true);
    try {
      const mime = file.type || "application/octet-stream";
      const ticket = await api.requestUpload(businessId, {
        fileName: file.name,
        sizeBytes: Math.max(1, file.size),
        mime,
      });
      if (api.isMock) {
        setUploadNotice(
          `Ticket de subida generado en modo demostración (${ticket.objectKey}).`
        );
      } else {
        const putRes = await fetch(ticket.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": mime },
          body: file,
        });
        if (!putRes.ok) {
          throw new Error(
            `El almacenamiento remoto rechazó la subida (${putRes.status}).`
          );
        }
        setUploadNotice(
          `Archivo subido correctamente a Supabase Storage (${ticket.objectKey}).`
        );
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : "No se pudo subir el archivo."
      );
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-ink">
            Inventario de material ({assets.length})
          </h2>
          <p className="text-sm text-ink-muted">
            Los archivos originales nunca se modifican. Los marcados como «Solo local» viven únicamente
            en el equipo vinculado.
          </p>
        </div>

        <div className="shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,image/*"
            onChange={handleFilePicked}
            className="sr-only"
          />
          <Button
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-4 w-4" />
            {uploading ? "Solicitando subida..." : "Subir archivo"}
          </Button>
        </div>
      </div>

      {uploadError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#ecc0c0] bg-error-soft p-3.5 text-xs text-error"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{uploadError}</span>
        </div>
      ) : null}

      {uploadNotice ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-[#bdd9ca] bg-ok-soft p-3.5 text-xs text-ink"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-ok mt-0.5" />
          <span>{uploadNotice}</span>
        </div>
      ) : null}

      {assets.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-ink-muted">
            Todavía no hay vídeos ni fotos indexados para este negocio. Vincula tu repositorio en
            Configuración o sube clips desde arriba.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {assets.map((asset) => {
            const rawPoster = asset.derived.posterPath;
            const resolvedPoster =
              rawPoster && (rawPoster.startsWith("/") || rawPoster.startsWith("http"))
                ? rawPoster
                : posterUrls[asset.id];
            return (
              <Card key={asset.id} className="overflow-hidden flex flex-col">
                <div className="relative aspect-[4/3] bg-muted border-b border-border overflow-hidden">
                  {resolvedPoster ? (
                    <img
                      src={resolvedPoster}
                      alt={asset.analysis?.description ?? asset.fileName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-ink-subtle">
                      {asset.kind === "photo" ? (
                        <ImageIcon className="h-7 w-7" />
                      ) : (
                        <Film className="h-7 w-7" />
                      )}
                      <span className="text-xs">
                        {asset.location === "local"
                          ? "Vista previa solo en equipo local"
                          : "Sin póster sincronizado"}
                      </span>
                    </div>
                  )}

                  <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
                    {asset.location === "local" ? (
                      <Badge variant="ink" className="bg-ink/90 text-canvas border-ink">
                        <HardDrive className="h-3 w-3" />
                        Solo local
                      </Badge>
                    ) : null}
                    {asset.probe.hdr ? (
                      <Badge variant="neutral" className="bg-panel/90 text-ink">
                        HDR {asset.probe.hdr.toUpperCase()}
                      </Badge>
                    ) : null}
                  </div>

                  {asset.probe.durationSec !== undefined ? (
                    <span className="absolute bottom-2.5 right-2.5 rounded-md bg-ink/85 px-2 py-0.5 font-mono text-xs text-white">
                      {formatDuration(asset.probe.durationSec)}
                    </span>
                  ) : null}
                </div>

                <CardContent className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className="text-sm font-medium text-ink truncate"
                        title={asset.fileName}
                      >
                        {asset.fileName}
                      </p>
                      <span className="text-xs text-ink-subtle shrink-0">
                        {formatBytes(asset.sizeBytes)}
                      </span>
                    </div>

                    {asset.analysis?.description ? (
                      <p className="text-xs text-ink-muted leading-relaxed line-clamp-3">
                        {asset.analysis.description}
                      </p>
                    ) : (
                      <p className="text-xs text-ink-subtle">Sin análisis semántico aún.</p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {asset.analysis?.tags.slice(0, 4).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md bg-muted px-2 py-0.5 text-[11px] text-ink-muted"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
