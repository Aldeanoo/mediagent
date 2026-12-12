"use client";

import * as React from "react";
import {
  Film,
  HardDrive,
  Image as ImageIcon,
  RefreshCw,
} from "lucide-react";
import { type MediaAsset } from "@mos/schemas";
import { useSignedMedia } from "@/hooks/use-signed-media";
import { api } from "@/lib/api";
import { cn, formatBytes, formatDuration } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { PAGE_SUBNAV_SCROLL_MARGIN } from "@/components/workspace/page-subnav";
import {
  EmptyStateCard,
  formatDurationPrecise,
  SectionHeading,
  studioDemoImagePath,
  ToneBadge,
} from "./ui-primitives.tsx";

export function InventoryGrid({
  assets,
  linkedAssetId,
  onRefresh,
  listReady,
}: {
  assets: MediaAsset[];
  linkedAssetId: string | null;
  onRefresh: () => void;
  listReady: boolean;
}) {
  const [qualityFilter, setQualityFilter] = React.useState<"all" | "usable" | "unusable">("all");
  const linkedCard = React.useRef<HTMLDivElement>(null);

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

  const linkedAssetVisible = filteredAssets.some(({ id }) => id === linkedAssetId);
  React.useEffect(() => {
    if (!linkedAssetVisible) return;
    const frame = requestAnimationFrame(() => linkedCard.current?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [linkedAssetId, linkedAssetVisible]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <SectionHeading title="Inventario de material" count={assets.length} />
          <p className="text-xs text-muted-foreground leading-relaxed">
            Los originales nunca se modifican.{" "}
            {totalDurationSec > 0 ? (
              <span className="font-mono text-foreground tabular-nums">
                {formatDurationPrecise(totalDurationSec)} ({Math.round(totalDurationSec)} s)
              </span>
            ) : null}
            {assets.length > 0 && unusableCount > 0 ? (
              <span className="tabular-nums">
                {" "}
                · {usableCount} usables · {unusableCount} descarte
                {unusableCount === 1 ? "" : "s"}
              </span>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefresh}
          >
            <RefreshCw aria-hidden="true" data-icon="inline-start" />
            Actualizar inventario
          </Button>
        </div>
      </div>

      {assets.length > 0 && unusableCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={qualityFilter}
            onValueChange={(next) => {
              if (next === "all" || next === "usable" || next === "unusable") {
                setQualityFilter(next);
              }
            }}
            aria-label="Filtrar material por calidad"
          >
            <ToggleGroupItem value="all" className="gap-1.5 text-xs">
              <span>Todas</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {assets.length}
              </span>
            </ToggleGroupItem>
            <ToggleGroupItem value="usable" className="gap-1.5 text-xs">
              <span>Usables</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {usableCount}
              </span>
            </ToggleGroupItem>
            <ToggleGroupItem value="unusable" className="gap-1.5 text-xs">
              <span>Descartes</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {unusableCount}
              </span>
            </ToggleGroupItem>
          </ToggleGroup>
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
            const isLinked = asset.id === linkedAssetId;
            return (
              <Card
                key={asset.id}
                ref={isLinked ? linkedCard : undefined}
                data-linked-asset={isLinked ? asset.id : undefined}
                className={cn(
                  "overflow-hidden flex flex-col py-0 gap-0",
                  isUnusable && "border-dashed",
                  isLinked && cn("ring-2 ring-ring", PAGE_SUBNAV_SCROLL_MARGIN),
                )}
              >
                <div className="relative aspect-[4/3] bg-muted border-b border-border overflow-hidden">
                  <AssetPoster asset={asset} />

                  <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
                    {asset.location === "local" ? (
                      <ToneBadge tone="solid">
                        <HardDrive aria-hidden="true" className="size-3" />
                        Solo local
                      </ToneBadge>
                    ) : null}
                    {asset.probe.hdr ? (
                      <ToneBadge tone="neutral" className="bg-card/90 text-foreground">
                        HDR {asset.probe.hdr.toUpperCase()}
                      </ToneBadge>
                    ) : null}
                    {isUnusable ? (
                      <ToneBadge tone="warning" className="bg-card/95">
                        Descarte
                      </ToneBadge>
                    ) : null}
                  </div>

                  {asset.probe.durationSec !== undefined ? (
                    <span className="absolute bottom-2.5 right-2.5 rounded-md bg-foreground/85 px-2 py-0.5 font-mono text-[11px] text-background tabular-nums">
                      {formatDuration(asset.probe.durationSec)}
                    </span>
                  ) : null}
                </div>

                <CardContent className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="flex flex-col gap-1.5 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        translate="no"
                        className="font-mono text-xs font-medium text-foreground truncate"
                        title={asset.fileName}
                      >
                        {asset.fileName}
                      </p>
                      <span className="font-mono text-[11px] text-muted-foreground shrink-0 tabular-nums">
                        {formatBytes(asset.sizeBytes)}
                      </span>
                    </div>

                    {asset.analysis?.category ? (
                      <p className="text-[11px] font-medium text-muted-foreground">
                        {asset.analysis.category}
                      </p>
                    ) : null}

                    {asset.analysis?.description ? (
                      <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2 text-pretty">
                        {asset.analysis.description}
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Sin análisis semántico aún.
                      </p>
                    )}
                  </div>

                  {asset.analysis?.tags.length ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {asset.analysis.tags.slice(0, 3).map((tag) => (
                        <ToneBadge key={tag} tone="neutral" className="text-[11px]">
                          {tag}
                        </ToneBadge>
                      ))}
                    </div>
                  ) : null}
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
  const hasPoster = Boolean(asset.derived.posterPath || asset.remoteDerivatives?.poster);
  const load = React.useCallback(
    () => api.assetPosterUrl(asset.id),
    // Re-sign when the poster is regenerated for the same asset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        width={640}
        height={480}
        loading="lazy"
        onError={reportMediaError}
        referrerPolicy="no-referrer"
        className="size-full object-cover"
      />
    );
  }

  return (
    <div className="flex size-full flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground">
      {asset.kind === "photo" ? (
        <ImageIcon aria-hidden="true" className="size-6" />
      ) : (
        <Film aria-hidden="true" className="size-6" />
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
