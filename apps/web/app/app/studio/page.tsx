"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowRight, Clapperboard, FolderOpen, RefreshCw } from "lucide-react";
import type { BusinessBundle, Campaign, ContentItem, MediaAsset } from "@mos/schemas";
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
  const params = useSearchParams();
  const { activeBusinessId, activeBundle, loading } = useWorkspace();
  if (!activeBundle || activeBusinessId !== activeBundle.business.id) {
    return <Card><CardContent className="py-10 text-center text-sm text-ink-muted">
      {loading ? "Cargando el negocio…" : "Selecciona o crea un negocio para abrir Content Studio."}
    </CardContent></Card>;
  }

  return <BusinessStudio key={activeBusinessId} bundle={activeBundle}
    initialCampaign={params.get("campaign")} initialTab={params.get("tab") === "inventory" ? "inventory" : "campaigns"} />;
}

function BusinessStudio({ bundle, initialCampaign, initialTab }: {
  bundle: BusinessBundle;
  initialCampaign: string | null;
  initialTab: string;
}) {
  const businessId = bundle.business.id;
  const { jobs, refreshAll } = useWorkspace();
  const [tab, setTab] = React.useState(initialTab);
  const [inventoryOpened, setInventoryOpened] = React.useState(initialTab === "inventory");
  const [assets, setAssets] = React.useState<MediaAsset[]>([]);
  const [campaigns, setCampaigns] = React.useState<Campaign[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = React.useState<string | null>(null);
  const [contents, setContents] = React.useState<ContentItem[]>([]);
  const [selectedContentId, setSelectedContentId] = React.useState<string | null>(null);
  const [assetsLoading, setAssetsLoading] = React.useState(true);
  const [campaignsLoading, setCampaignsLoading] = React.useState(true);
  const [contentsLoading, setContentsLoading] = React.useState(false);
  const [assetError, setAssetError] = React.useState<string | null>(null);
  const [campaignError, setCampaignError] = React.useState<string | null>(null);
  const [contentError, setContentError] = React.useState<string | null>(null);
  const [revision, refreshCampaignContents] = React.useReducer((count: number) => count + 1, 0);
  const assetsRequest = React.useRef(0);
  const campaignsRequest = React.useRef(0);

  const loadAssets = React.useCallback(async () => {
    const request = ++assetsRequest.current;
    setAssetsLoading(true);
    setAssetError(null);
    try {
      const items = await api.listAssets(businessId);
      if (request === assetsRequest.current) {
        setAssets(items.filter((asset) => asset.businessId === businessId));
      }
    } catch (err) {
      if (request === assetsRequest.current) {
        setAssetError(err instanceof Error ? err.message : "No se pudo cargar el inventario.");
      }
    } finally {
      if (request === assetsRequest.current) setAssetsLoading(false);
    }
  }, [businessId]);

  const loadCampaigns = React.useCallback(async () => {
    const request = ++campaignsRequest.current;
    setCampaignsLoading(true);
    setCampaignError(null);
    try {
      const items = (await api.listCampaigns(businessId)).filter((campaign) => campaign.businessId === businessId);
      if (request !== campaignsRequest.current) return;
      setCampaigns(items);
      setSelectedCampaignId((current) =>
        items.find((campaign) => campaign.id === current)?.id ??
        items.find((campaign) => campaign.id === initialCampaign)?.id ??
        items[0]?.id ?? null
      );
    } catch (err) {
      if (request === campaignsRequest.current) {
        setCampaignError(err instanceof Error ? err.message : "No se pudieron cargar las campañas.");
      }
    } finally {
      if (request === campaignsRequest.current) setCampaignsLoading(false);
    }
  }, [businessId, initialCampaign]);

  React.useEffect(() => {
    void loadAssets();
    void loadCampaigns();
    return () => {
      assetsRequest.current++;
      campaignsRequest.current++;
    };
  }, [loadAssets, loadCampaigns]);

  React.useEffect(() => {
    if (!selectedCampaignId) return;
    let active = true;
    setContentsLoading(true);
    setContentError(null);
    void api.getCampaign(selectedCampaignId).then((detail) => {
      if (!active) return;
      if (detail.campaign.businessId !== businessId || detail.campaign.id !== selectedCampaignId) {
        throw new Error("La API devolvió datos de otra campaña.");
      }
      const items = detail.contents.filter((item) => item.businessId === businessId && item.campaignId === selectedCampaignId);
      setContents(items);
      setSelectedContentId((current) => items.find((item) => item.id === current)?.id ?? items[0]?.id ?? null);
    }).catch((err) => {
      if (active) setContentError(err instanceof Error ? err.message : "No se pudo cargar la campaña seleccionada.");
    }).finally(() => {
      if (active) setContentsLoading(false);
    });
    return () => { active = false; };
  }, [businessId, revision, selectedCampaignId]);

  const handleSelectCampaign = (campaignId: string) => {
    if (selectedCampaignId === campaignId) return;
    setContents([]);
    setSelectedContentId(null);
    setContentError(null);
    setContentsLoading(true);
    setSelectedCampaignId(campaignId);
  };

  const handleAssetUploaded = (asset: MediaAsset) => {
    if (asset.businessId !== businessId) return;
    assetsRequest.current++;
    setAssetsLoading(false);
    setAssets((current) => [asset, ...current.filter((item) => item.id !== asset.id)]);
  };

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
          onValueChange={(next) => {
            setTab(next);
            if (next === "inventory") setInventoryOpened(true);
          }}
          className="shrink-0"
          items={[
            { value: "campaigns", label: "Campañas y revisiones", count: contents.length },
            { value: "inventory", label: "Inventario", count: assets.length },
          ]}
        />
      </div>

      {inventoryOpened ? (
        <div hidden={tab !== "inventory"} className="space-y-4">
          {assetError ? <StudioError message={assetError} retry={() => void loadAssets()} /> : null}
          {assetsLoading ? <p role="status" className="text-sm text-ink-muted">Actualizando inventario…</p> : null}
          <InventoryGrid businessId={businessId} assets={assets} onAssetUploaded={handleAssetUploaded}
            onRefresh={() => void loadAssets()} listReady={!assetError && !assetsLoading} />
        </div>
      ) : null}
      {tab === "campaigns" ? (
        <div className="space-y-6">
          {/* Campaign strip */}
          {campaignError ? <StudioError message={campaignError} retry={() => void loadCampaigns()} /> : null}
          {campaignsLoading ? <p role="status" className="text-sm text-ink-muted">Cargando campañas…</p> : null}
          {!campaignsLoading && !campaignError && campaigns.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center space-y-2">
                <FolderOpen className="h-8 w-8 mx-auto text-ink-subtle" />
                <p className="text-sm text-ink-muted">
                  Este negocio todavía no tiene campañas creadas.
                </p>
              </CardContent>
            </Card>
          ) : campaigns.length > 0 ? (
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
              {contentError ? <StudioError message={contentError} retry={refreshCampaignContents} /> : null}
              {contentsLoading && contents.length === 0 ? (
                <p role="status" className="text-sm text-ink-muted">Cargando piezas…</p>
              ) : null}
              {contents.length === 0 && !contentsLoading && !contentError ? (
                <Card>
                  <CardContent className="py-10 text-center space-y-2">
                    <Clapperboard className="h-8 w-8 mx-auto text-ink-subtle" />
                    <p className="text-sm text-ink-muted">
                      Esta campaña aún está en planificación y no tiene piezas generadas.
                    </p>
                  </CardContent>
                </Card>
              ) : contents.length > 0 ? (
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
                        businessId={businessId}
                        rules={bundle.preferences.rules}
                        jobs={jobs}
                        onDataChanged={() => {
                          refreshCampaignContents();
                          void refreshAll();
                        }}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function StudioError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ecc0c0] bg-error-soft p-4 text-sm text-error">
      <span className="flex items-start gap-2"><AlertCircle className="h-4 w-4 shrink-0" />{message}</span>
      <Button variant="outline" size="sm" onClick={retry}><RefreshCw className="h-3.5 w-3.5" />Reintentar</Button>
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
