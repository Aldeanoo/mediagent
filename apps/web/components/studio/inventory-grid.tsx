"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Film,
  HardDrive,
  Image as ImageIcon,
  RefreshCw,
  Upload,
} from "lucide-react";
import { MAX_UPLOAD_BYTES, type MediaAsset } from "@mos/schemas";
import { useSignedMedia } from "@/hooks/use-signed-media";
import { isExpired } from "@/lib/signed-media";
import { api, ApiClientError } from "@/lib/api";
import { cn, formatBytes, formatDuration } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  EmptyStateCard,
  formatDurationPrecise,
  SectionHeading,
  studioDemoImagePath,
} from "./ui-primitives.tsx";

export function InventoryGrid({
  businessId,
  assets,
  onAssetUploaded,
  onRefresh,
  listReady,
}: {
  businessId: string;
  assets: MediaAsset[];
  onAssetUploaded: (asset: MediaAsset) => void;
  onRefresh: () => void;
  listReady: boolean;
}) {
  const [uploadNotice, setUploadNotice] = React.useState<string | null>(null);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [pendingKey, setPendingKey] = React.useState<string | null>(null);
  const [qualityFilter, setQualityFilter] = React.useState<"all" | "usable" | "unusable">("all");
  const busy = React.useRef(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const totalDurationSec = React.useMemo(
    () => assets.reduce((sum, a) => sum + (a.probe.durationSec ?? 0), 0),
    [assets]
  );
  const usableCount = React.useMemo(
    () => assets.filter((a) => a.analysis?.quality !== "unusable").length,
    [assets]
  );
  const unusableCount = assets.length - usableCount;

  const filteredAssets = React.useMemo(() => {
    if (qualityFilter === "usable") {
      return assets.filter((a) => a.analysis?.quality !== "unusable");
    }
    if (qualityFilter === "unusable") {
      return assets.filter((a) => a.analysis?.quality === "unusable");
    }
    return assets;
  }, [assets, qualityFilter]);

  const registerUpload = async (objectKey: string) => {
    try {
      const asset = await api.completeAssetUpload(businessId, objectKey);
      onAssetUploaded(asset);
      setPendingKey(null);
      setUploadNotice(`«${asset.fileName}» se añadió al inventario.`);
    } catch (err) {
      if (err instanceof ApiClientError && [410, 415, 422].includes(err.status)) {
        setPendingKey(null);
        throw new Error(
          `${err.message} Selecciona un archivo para volver a intentar la subida.`
        );
      }
      throw err;
    }
  };

  const runUpload = async (task: () => Promise<void>, fallback: string) => {
    if (busy.current) return;
    busy.current = true;
    setUploading(true);
    setUploadNotice(null);
    setUploadError(null);
    try {
      await task();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : fallback);
    } finally {
      busy.current = false;
      setUploading(false);
    }
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file || api.isMock || pendingKey || busy.current) return;

    void runUpload(async () => {
      if (!file.size || file.size > MAX_UPLOAD_BYTES) {
        throw new Error(
          "Selecciona un archivo de entre 1 byte y 50 MB. El material más pesado se incorpora desde el equipo local."
        );
      }
      const mime = file.type || "application/octet-stream";
      const ticket = await api.requestUpload(businessId, {
        fileName: file.name,
        sizeBytes: file.size,
        mime,
      });
      if (isExpired(ticket.expiresAt)) {
        throw new Error(
          "El permiso de subida ha caducado. Vuelve a seleccionar el archivo."
        );
      }
      const putRes = await fetch(ticket.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": mime },
        body: file,
        referrerPolicy: "no-referrer",
        redirect: "error",
      }).catch(() => {
        throw new Error(
          "No se pudo conectar con el almacenamiento. Vuelve a seleccionar el archivo."
        );
      });
      if (!putRes.ok) {
        throw new Error(
          `El almacenamiento rechazó la subida (${putRes.status}). Vuelve a seleccionar el archivo.`
        );
      }
      setPendingKey(ticket.objectKey);
      await registerUpload(ticket.objectKey);
    }, "No se pudo subir el archivo.");
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <SectionHeading title="Inventario de material" count={assets.length} />
          <p className="text-xs text-ink-muted leading-relaxed">
            Los originales nunca se modifican.{" "}
            {totalDurationSec > 0 ? (
              <span className="font-mono text-ink">
                {formatDurationPrecise(totalDurationSec)} ({Math.round(totalDurationSec)} s)
              </span>
            ) : null}
            {assets.length > 0 && unusableCount > 0 ? (
              <span>
                {" "}
                · {usableCount} usables · {unusableCount} descarte
                {unusableCount === 1 ? "" : "s"}
              </span>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={uploading}>
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar inventario
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            aria-label="Archivo de inventario"
            disabled={uploading || api.isMock || Boolean(pendingKey)}
            accept="video/*,image/*,audio/*"
            onChange={handleFilePicked}
            className="sr-only"
          />
          <Button
            variant="outline"
            size="sm"
            disabled={uploading || api.isMock || Boolean(pendingKey)}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? "Procesando subida…" : "Subir archivo"}
          </Button>
        </div>
      </div>

      {assets.length > 0 && unusableCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/60 p-1">
            {(
              [
                { id: "all", label: "Todas", count: assets.length },
                { id: "usable", label: "Usables", count: usableCount },
                { id: "unusable", label: "Descartes", count: unusableCount },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setQualityFilter(opt.id)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer",
                  qualityFilter === opt.id
                    ? "bg-panel text-ink border border-border shadow-2xs"
                    : "text-ink-muted hover:text-ink"
                )}
              >
                <span>{opt.label}</span>
                <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                  {opt.count}
                </span>
              </button>
            ))}
          </div>

          {api.isMock ? (
            <p className="text-xs text-ink-subtle">
              La subida de archivos está disponible con la API real.
            </p>
          ) : null}
        </div>
      ) : api.isMock ? (
        <p className="text-xs text-ink-subtle">
          La subida de archivos está disponible con la API real.
        </p>
      ) : null}

      {uploadError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#ecc0c0] bg-error-soft p-3.5 text-xs text-error"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{uploadError}</span>
        </div>
      ) : null}

      {pendingKey ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-canvas p-3 text-xs text-ink-muted">
          <span>El archivo está en almacenamiento. Falta registrarlo en el inventario.</span>
          <Button
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={() =>
              void runUpload(() => registerUpload(pendingKey), "No se pudo registrar el archivo.")
            }
          >
            Reintentar registro
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={uploading}
            onClick={() => {
              setPendingKey(null);
              setUploadError(null);
            }}
          >
            Seleccionar otro archivo
          </Button>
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

      {assets.length === 0 && listReady ? (
        <EmptyStateCard
          icon={Film}
          title="Todavía no hay material indexado"
          description="Vincula tu repositorio local en Configuración o sube clips desde arriba para empezar a planificar campañas."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredAssets.map((asset) => {
            const isUnusable = asset.analysis?.quality === "unusable";
            return (
              <Card
                key={asset.id}
                className={cn(
                  "overflow-hidden flex flex-col",
                  isUnusable && "opacity-80"
                )}
              >
                <div className="relative aspect-[4/3] bg-muted border-b border-border overflow-hidden">
                  <AssetPoster asset={asset} />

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
                    {isUnusable ? (
                      <Badge variant="warn" className="bg-warn-soft/95">
                        Descarte
                      </Badge>
                    ) : null}
                  </div>

                  {asset.probe.durationSec !== undefined ? (
                    <span className="absolute bottom-2.5 right-2.5 rounded-md bg-ink/85 px-2 py-0.5 font-mono text-[11px] text-white tabular-nums">
                      {formatDuration(asset.probe.durationSec)}
                    </span>
                  ) : null}
                </div>

                <CardContent className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className="font-mono text-xs font-medium text-ink truncate"
                        title={asset.fileName}
                      >
                        {asset.fileName}
                      </p>
                      <span className="font-mono text-[11px] text-ink-subtle shrink-0 tabular-nums">
                        {formatBytes(asset.sizeBytes)}
                      </span>
                    </div>

                    {asset.analysis?.category ? (
                      <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-ink-subtle">
                        {asset.analysis.category}
                      </p>
                    ) : null}

                    {asset.analysis?.description ? (
                      <p className="text-xs text-ink-muted leading-relaxed line-clamp-2">
                        {asset.analysis.description}
                      </p>
                    ) : (
                      <p className="text-xs text-ink-subtle">Sin análisis semántico aún.</p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {asset.analysis?.tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md border border-border/70 bg-canvas px-2 py-0.5 text-[11px] text-ink-muted"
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

function AssetPoster({ asset }: { asset: MediaAsset }) {
  const localDemo = api.isMock ? studioDemoImagePath(asset.derived.posterPath) : undefined;
  const hasPoster = Boolean(asset.derived.posterPath);
  const load = React.useCallback(
    () => api.assetPosterUrl(asset.id),
    [asset.id, asset.derived.posterPath]
  );
  const { state, retry, reportMediaError } = useSignedMedia(
    hasPoster && !localDemo ? load : null
  );
  const src =
    localDemo ??
    (state.status === "ready" && state.media.location === "remote"
      ? state.media.url
      : undefined);

  if (src) {
    return (
      <img
        src={src}
        alt={asset.analysis?.description ?? asset.fileName}
        onError={reportMediaError}
        referrerPolicy="no-referrer"
        className="h-full w-full object-cover"
      />
    );
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-ink-subtle">
      {asset.kind === "photo" ? (
        <ImageIcon className="h-6 w-6" />
      ) : (
        <Film className="h-6 w-6" />
      )}
      {hasPoster && state.status === "error" ? (
        <Button type="button" size="sm" variant="outline" onClick={retry}>
          Reintentar póster
        </Button>
      ) : (
        <span className="text-xs">
          {hasPoster && state.status === "loading"
            ? "Cargando póster…"
            : asset.location === "local"
              ? "Vista previa solo en equipo local"
              : "Sin póster sincronizado"}
        </span>
      )}
    </div>
  );
}
