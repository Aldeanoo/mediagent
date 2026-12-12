"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, Clapperboard, FolderOpen } from "lucide-react";
import type { BusinessBundle, Campaign, ContentItem, MediaAsset } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { ContentDetail } from "@/components/studio/content-detail";
import { InventoryGrid } from "@/components/studio/inventory-grid";
import { IntakeActions, readIntakeBatch } from "@/components/studio/intake-actions";
import {
  ContentKindBadge,
  EmptyStateCard,
  EntityStatusBadge,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
} from "@/components/studio/ui-primitives";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
        description="Selecciona o crea un negocio para abrir Estudio de contenido."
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
  const intakeVersion = jobs.filter((job) => job.businessId === businessId && readIntakeBatch(job))
    .map(({ id }) => id).sort().join(",");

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
      // Request counters (not DOM refs): bumping them invalidates in-flight loads.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      assetsRequest.current++;
      // eslint-disable-next-line react-hooks/exhaustive-deps
      campaignsRequest.current++;
    };
  }, [loadAssets, loadCampaigns]);

  React.useEffect(() => {
    if (intakeVersion) void loadAssets();
  }, [intakeVersion, loadAssets]);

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

  return (
    <Tabs
      value={tab}
      onValueChange={(next) => {
        setTab(next);
        if (next === "inventory") setInventoryOpened(true);
      }}
      className="flex flex-col gap-6"
    >
      <PageHeader
        icon={Clapperboard}
        title="Estudio de contenido"
        description="Revisa tus piezas, compara revisiones de vídeo y aprueba el video final."
        actions={
          <div className="flex flex-wrap items-center gap-2">
          <TabsList>
            <TabsTrigger value="campaigns" className="gap-1.5">
              <span>Campañas y piezas</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {contents.length}
              </span>
            </TabsTrigger>
            <TabsTrigger value="inventory" className="gap-1.5">
              <span>Inventario</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {assets.length}
              </span>
            </TabsTrigger>
          </TabsList>
          <IntakeActions businessId={businessId} jobs={jobs}
            onChange={() => { void loadAssets(); void refreshAll(); }}
            onCreated={(item) => {
              setTab("campaigns");
              setSelectedCampaignId(item.campaignId);
              setSelectedContentId(item.id);
              refreshCampaignContents();
              void loadCampaigns();
            }} />
          </div>
        }
      />

      {inventoryOpened ? (
        <TabsContent
          value="inventory"
          forceMount
          hidden={tab !== "inventory"}
          className="workspace-view-enter mt-0 flex flex-col gap-4 data-[state=inactive]:hidden"
        >
          {assetError ? (
            <ErrorBanner message={assetError} onRetry={() => void loadAssets()} />
          ) : null}
          {assetsLoading ? (
            <p role="status" className="text-xs text-muted-foreground">
              Actualizando inventario…
            </p>
          ) : null}
          <InventoryGrid
            assets={assets}
            onRefresh={() => void loadAssets()}
            listReady={!assetError && !assetsLoading}
          />
        </TabsContent>
      ) : null}

      <TabsContent value="campaigns" className="workspace-view-enter mt-0 flex flex-col gap-5">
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
            {/* Campaign selector strip */}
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
                      "inline-flex flex-wrap items-center gap-2.5 rounded-lg border px-3.5 py-2 text-left transition-[border-color,background-color,transform] duration-150 ease-out active:scale-[0.98] motion-reduce:transition-none cursor-pointer",
                      active
                        ? "border-primary bg-card text-foreground shadow-2xs"
                        : "border-border bg-secondary/45 text-muted-foreground hover:bg-card hover:text-foreground"
                    )}
                  >
                    <span className="text-sm font-medium text-foreground">{camp.title}</span>
                    <EntityStatusBadge domain="campaign" status={camp.status} />
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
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
              <div className="flex flex-col gap-6">
                {/* Pieces table */}
                <Card className="overflow-hidden py-0 gap-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-4">Pieza</TableHead>
                        <TableHead>Estado</TableHead>
                        <TableHead className="hidden lg:table-cell">Formato</TableHead>
                        <TableHead className="hidden xl:table-cell">Canales</TableHead>
                        <TableHead className="pr-4 text-right">Ficha</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {contents.map((item) => {
                        const selected = item.id === selectedContentId;
                        return (
                          <TableRow
                            key={item.id}
                            data-state={selected ? "selected" : undefined}
                            className={cn(selected && "bg-primary/6 hover:bg-primary/8")}
                          >
                            <TableCell className="pl-4 whitespace-normal">
                              <button
                                type="button"
                                onClick={() => setSelectedContentId(item.id)}
                                className="text-left font-medium text-foreground hover:text-primary transition-colors cursor-pointer"
                              >
                                {item.title}
                              </button>
                            </TableCell>
                            <TableCell>
                              <EntityStatusBadge domain="content" status={item.status} />
                            </TableCell>
                            <TableCell className="hidden lg:table-cell">
                              <ContentKindBadge kind={item.kind} />
                            </TableCell>
                            <TableCell className="hidden xl:table-cell text-xs text-muted-foreground">
                              {item.platforms
                                .map((p) => PLATFORM_LABELS[p] ?? p)
                                .join(" · ")}
                            </TableCell>
                            <TableCell className="pr-4 text-right">
                              <Button variant="outline" size="sm" asChild>
                                <Link href={`/app/studio/${item.id}`}>
                                  Ver ficha
                                  <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
                                </Link>
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </Card>

                {/* Active piece stage */}
                {selectedContentId ? (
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
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}
      </TabsContent>
    </Tabs>
  );
}

export default function StudioPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={3} />}>
      <StudioInner />
    </React.Suspense>
  );
}
