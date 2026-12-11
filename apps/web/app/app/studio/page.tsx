"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowRight, Clapperboard, FolderOpen, RefreshCw } from "lucide-react";
import type { Campaign, ContentItem, MediaAsset } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { ContentDetail } from "@/components/studio/content-detail";
import { InventoryGrid } from "@/components/studio/inventory-grid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SegmentedTabs } from "@/components/ui/controls";
import { CampaignStatusBadge, ContentStatusBadge } from "@/components/ui/status-badge";
import { api } from "@/lib/api";
import { cn, PLATFORM_LABELS } from "@/lib/utils";

function StudioInner() {
  const searchParams = useSearchParams();
  const initialCampaign = searchParams.get("campaign");
  const initialTab = searchParams.get("tab") === "inventory" ? "inventory" : "campaigns";

  const { activeBusinessId, activeBundle, jobs, refreshAll, refreshLive } = useWorkspace();

  const [tab, setTab] = React.useState<string>(initialTab);
  const [assets, setAssets] = React.useState<MediaAsset[]>([]);
  const [campaigns, setCampaigns] = React.useState<Campaign[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = React.useState<string | null>(
    initialCampaign
  );
  const [contents, setContents] = React.useState<ContentItem[]>([]);
  const [selectedContentId, setSelectedContentId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [studioError, setStudioError] = React.useState<string | null>(null);

  const loadStudio = React.useCallback(async (silent = false) => {
    if (!activeBusinessId) {
      setAssets([]);
      setCampaigns([]);
      setContents([]);
      setSelectedContentId(null);
      setStudioError(null);
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    setStudioError(null);
    try {
      const [assetList, campList] = await Promise.all([
        api.listAssets(activeBusinessId),
        api.listCampaigns(activeBusinessId),
      ]);
      setAssets(assetList);
      setCampaigns(campList);

      const chosenCamp =
        (selectedCampaignId && campList.some((c) => c.id === selectedCampaignId)
          ? selectedCampaignId
          : null) ??
        (initialCampaign && campList.some((c) => c.id === initialCampaign)
          ? initialCampaign
          : null) ??
        campList[0]?.id ??
        null;

      setSelectedCampaignId(chosenCamp);
      if (chosenCamp) {
        const detail = await api.getCampaign(chosenCamp);
        setContents(detail.contents);
        setSelectedContentId((prev) =>
          prev && detail.contents.some((c) => c.id === prev)
            ? prev
            : detail.contents[0]?.id ?? null
        );
      } else {
        setContents([]);
        setSelectedContentId(null);
      }
    } catch (err) {
      setStudioError(
        err instanceof Error ? err.message : "No se pudieron cargar los datos de Content Studio."
      );
    } finally {
      if (!silent) setLoading(false);
    }
  }, [activeBusinessId, initialCampaign, selectedCampaignId]);

  React.useEffect(() => {
    void loadStudio();
  }, [activeBusinessId]);

  const handleSelectCampaign = async (campaignId: string) => {
    setSelectedCampaignId(campaignId);
    setStudioError(null);
    try {
      const detail = await api.getCampaign(campaignId);
      setContents(detail.contents);
      setSelectedContentId(detail.contents[0]?.id ?? null);
    } catch (err) {
      setContents([]);
      setSelectedContentId(null);
      setStudioError(
        err instanceof Error ? err.message : "No se pudo cargar la campaña seleccionada."
      );
    }
  };

  if (!activeBusinessId || !activeBundle) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-ink-muted">
          Selecciona o crea un negocio para abrir Content Studio.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-semibold text-ink">Content Studio</h1>
          <p className="text-sm text-ink-muted">
            Revisa tu material original, compara revisiones de vídeo y aprueba piezas para render final.
          </p>
        </div>

        <SegmentedTabs
          value={tab}
          onValueChange={setTab}
          className="shrink-0"
          items={[
            { value: "campaigns", label: "Campañas y revisiones", count: contents.length },
            { value: "inventory", label: "Inventario", count: assets.length },
          ]}
        />
      </div>

      {studioError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ecc0c0] bg-error-soft p-4 text-sm text-error"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{studioError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadStudio()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Reintentar
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="h-72 rounded-xl bg-muted" />
      ) : tab === "inventory" ? (
        <InventoryGrid businessId={activeBusinessId} assets={assets} />
      ) : (
        <div className="space-y-6">
          {/* Campaign strip */}
          {campaigns.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center space-y-2">
                <FolderOpen className="h-8 w-8 mx-auto text-ink-subtle" />
                <p className="text-sm text-ink-muted">
                  Este negocio todavía no tiene campañas creadas.
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="flex flex-wrap gap-2.5">
                {campaigns.map((camp) => {
                  const active = camp.id === selectedCampaignId;
                  return (
                    <button
                      key={camp.id}
                      type="button"
                      onClick={() => void handleSelectCampaign(camp.id)}
                      className={cn(
                        "rounded-xl border px-4 py-2.5 text-left transition-colors cursor-pointer",
                        active
                          ? "border-accent bg-panel shadow-xs"
                          : "border-border bg-muted/50 hover:bg-panel"
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-ink">{camp.title}</span>
                        <CampaignStatusBadge status={camp.status} />
                      </div>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {camp.contentIds.length} pieza{camp.contentIds.length === 1 ? "" : "s"}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Content items selector */}
              {contents.length === 0 ? (
                <Card>
                  <CardContent className="py-10 text-center space-y-2">
                    <Clapperboard className="h-8 w-8 mx-auto text-ink-subtle" />
                    <p className="text-sm text-ink-muted">
                      Esta campaña aún está en planificación y no tiene piezas generadas.
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <div className="space-y-6">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {contents.map((item) => {
                      const selected = item.id === selectedContentId;
                      return (
                        <div
                          key={item.id}
                          className={cn(
                            "rounded-xl border p-4 transition-colors flex flex-col justify-between gap-3",
                            selected
                              ? "border-accent bg-panel shadow-xs"
                              : "border-border bg-panel/70 hover:bg-panel"
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedContentId(item.id)}
                            className="text-left space-y-1.5 cursor-pointer"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <ContentStatusBadge status={item.status} />
                              <Badge variant="neutral">{item.kind}</Badge>
                            </div>
                            <p className="font-display text-base font-semibold text-ink leading-snug">
                              {item.title}
                            </p>
                            <p className="text-xs text-ink-muted line-clamp-2">
                              {item.concept ?? item.copy.caption}
                            </p>
                          </button>

                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/70 text-xs">
                            <span className="text-ink-subtle truncate">
                              {item.platforms.map((p) => PLATFORM_LABELS[p] ?? p).join(", ")}
                            </span>
                            <Link
                              href={`/app/studio/${item.id}`}
                              className="inline-flex items-center gap-1 font-medium text-accent hover:text-accent-hover shrink-0"
                            >
                              Abrir ficha
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Selected content detail inline */}
                  {selectedContentId ? (
                    <div className="pt-4 border-t border-border">
                      <ContentDetail
                        key={selectedContentId}
                        contentId={selectedContentId}
                        rules={activeBundle.preferences.rules}
                        jobs={jobs}
                        onDataChanged={() => {
                          void loadStudio(true);
                          void refreshAll();
                          void refreshLive();
                        }}
                      />
                    </div>
                  ) : null}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function StudioPage() {
  return (
    <React.Suspense fallback={<div className="h-72 rounded-xl bg-muted" />}>
      <StudioInner />
    </React.Suspense>
  );
}
