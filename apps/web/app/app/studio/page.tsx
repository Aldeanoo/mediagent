"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, Clapperboard, FolderOpen } from "lucide-react";
import type { BusinessBundle, Campaign, ContentItem, MediaAsset } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { ContentDetail } from "@/components/studio/content-detail";
import { InventoryGrid } from "@/components/studio/inventory-grid";
import {
  ContentKindBadge,
  EmptyStateCard,
  EntityStatusBadge,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
} from "@/components/studio/ui-primitives";
import { SegmentedTabs } from "@/components/ui/controls";
import { api } from "@/lib/api";
import { cn, PLATFORM_LABELS } from "@/lib/utils";

function StudioInner() {
  const params = useSearchParams();
  const { activeBusinessId, activeBundle, loading } = useWorkspace();
  if (!activeBundle || activeBusinessId !== activeBundle.business.id) {
    return loading ? (
      <LoadingSkeleton rows={3} />
    ) : (
      <EmptyStateCard
        icon={Clapperboard}
        title="Ningún negocio seleccionado"
        description="Selecciona o crea un negocio para abrir Content Studio."
      />
    );
  }

  return (
    <BusinessStudio
      key={activeBusinessId}
      bundle={activeBundle}
      initialCampaign={params.get("campaign")}
      initialTab={params.get("tab") === "inventory" ? "inventory" : "campaigns"}
    />
  );
}

function BusinessStudio({
  bundle,
  initialCampaign,
  initialTab,
}: {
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
        setAssetError(
          err instanceof Error ? err.message : "No se pudo cargar el inventario."
        );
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
      const items = (await api.listCampaigns(businessId)).filter(
        (campaign) => campaign.businessId === businessId
      );
      if (request !== campaignsRequest.current) return;
      setCampaigns(items);
      setSelectedCampaignId(
        (current) =>
          items.find((campaign) => campaign.id === current)?.id ??
          items.find((campaign) => campaign.id === initialCampaign)?.id ??
          items[0]?.id ??
          null
      );
    } catch (err) {
      if (request === campaignsRequest.current) {
        setCampaignError(
          err instanceof Error ? err.message : "No se pudieron cargar las campañas."
        );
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
    void api
      .getCampaign(selectedCampaignId)
      .then((detail) => {
        if (!active) return;
        if (
          detail.campaign.businessId !== businessId ||
          detail.campaign.id !== selectedCampaignId
        ) {
          throw new Error("La API devolvió datos de otra campaña.");
        }
        const items = detail.contents.filter(
          (item) => item.businessId === businessId && item.campaignId === selectedCampaignId
        );
        setContents(items);
        setSelectedContentId(
          (current) => items.find((item) => item.id === current)?.id ?? items[0]?.id ?? null
        );
      })
      .catch((err) => {
        if (active) {
          setContentError(
            err instanceof Error
              ? err.message
              : "No se pudo cargar la campaña seleccionada."
          );
        }
      })
      .finally(() => {
        if (active) setContentsLoading(false);
      });
    return () => {
      active = false;
    };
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
      <PageHeader
        title="Content Studio"
        description="Revisa tus piezas, compara revisiones de vídeo y aprueba el render final."
        actions={
          <SegmentedTabs
            value={tab}
            onValueChange={(next) => {
              setTab(next);
              if (next === "inventory") setInventoryOpened(true);
            }}
            items={[
              { value: "campaigns", label: "Campañas y piezas", count: contents.length },
              { value: "inventory", label: "Inventario", count: assets.length },
            ]}
          />
        }
      />

      {inventoryOpened ? (
        <div hidden={tab !== "inventory"} className="space-y-4">
          {assetError ? (
            <ErrorBanner message={assetError} onRetry={() => void loadAssets()} />
          ) : null}
          {assetsLoading ? (
            <p role="status" className="text-xs text-ink-muted">
              Actualizando inventario…
            </p>
          ) : null}
          <InventoryGrid
            businessId={businessId}
            assets={assets}
            onAssetUploaded={handleAssetUploaded}
            onRefresh={() => void loadAssets()}
            listReady={!assetError && !assetsLoading}
          />
        </div>
      ) : null}

      {tab === "campaigns" ? (
        <div className="space-y-5">
          {campaignError ? (
            <ErrorBanner message={campaignError} onRetry={() => void loadCampaigns()} />
          ) : null}

          {campaignsLoading && campaigns.length === 0 ? (
            <LoadingSkeleton rows={2} />
          ) : !campaignsLoading && !campaignError && campaigns.length === 0 ? (
            <EmptyStateCard
              icon={FolderOpen}
              title="Sin campañas todavía"
              description="Este negocio aún no tiene campañas creadas. Pide al agente en el Chat que proponga el primer lote a partir de tu inventario."
            />
          ) : campaigns.length > 0 ? (
            <>
              {/* Compact campaign strip */}
              <div className="flex flex-wrap items-center gap-2">
                {campaigns.map((camp) => {
                  const active = camp.id === selectedCampaignId;
                  return (
                    <button
                      key={camp.id}
                      type="button"
                      onClick={() => handleSelectCampaign(camp.id)}
                      aria-pressed={active}
                      className={cn(
                        "inline-flex flex-wrap items-center gap-2.5 rounded-xl border px-3.5 py-2 text-left transition-colors cursor-pointer",
                        active
                          ? "border-accent bg-panel text-ink shadow-2xs"
                          : "border-border bg-muted/45 text-ink-muted hover:bg-panel hover:text-ink"
                      )}
                    >
                      <span className="text-sm font-medium text-ink">{camp.title}</span>
                      <EntityStatusBadge domain="campaign" status={camp.status} />
                      <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                        {camp.contentIds.length} pieza
                        {camp.contentIds.length === 1 ? "" : "s"} ·{" "}
                        {camp.sourceAssetIds.length} tomas
                      </span>
                    </button>
                  );
                })}
              </div>

              {contentError ? (
                <ErrorBanner message={contentError} onRetry={refreshCampaignContents} />
              ) : null}

              {contentsLoading && contents.length === 0 ? (
                <LoadingSkeleton rows={2} />
              ) : contents.length === 0 && !contentsLoading && !contentError ? (
                <EmptyStateCard
                  icon={Clapperboard}
                  title="Sin piezas en esta campaña"
                  description="Esta campaña aún está en planificación y no tiene piezas generadas."
                />
              ) : contents.length > 0 ? (
                <div className="space-y-5">
                  {/* Compact piece selector bar */}
                  <div
                    className={cn(
                      "grid gap-2.5",
                      contents.length === 1
                        ? "grid-cols-1"
                        : contents.length === 2
                          ? "sm:grid-cols-2"
                          : "sm:grid-cols-2 lg:grid-cols-3"
                    )}
                  >
                    {contents.map((item) => {
                      const selected = item.id === selectedContentId;
                      return (
                        <div
                          key={item.id}
                          className={cn(
                            "rounded-xl border px-4 py-3 transition-colors flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3",
                            selected
                              ? "border-accent/70 bg-panel"
                              : "border-border bg-canvas/70 hover:bg-panel"
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedContentId(item.id)}
                            className="text-left min-w-0 flex-1 space-y-1 cursor-pointer"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <EntityStatusBadge domain="content" status={item.status} />
                              <ContentKindBadge kind={item.kind} />
                              <span className="text-xs text-ink-subtle truncate">
                                {item.platforms
                                  .map((p) => PLATFORM_LABELS[p] ?? p)
                                  .join(" · ")}
                              </span>
                            </div>
                            <p className="font-sans text-sm font-semibold text-ink truncate">
                              {item.title}
                            </p>
                          </button>

                          <Link
                            href={`/app/studio/${item.id}`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 text-xs font-medium text-ink hover:border-accent hover:text-accent transition-colors shrink-0 self-start sm:self-center"
                          >
                            Ficha completa
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      );
                    })}
                  </div>

                  {/* Active piece stage */}
                  {selectedContentId ? (
                    <div className="pt-2">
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

export default function StudioPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={3} />}>
      <StudioInner />
    </React.Suspense>
  );
}
