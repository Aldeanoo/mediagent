"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, Clapperboard, Film, FolderOpen, Megaphone, Palette, Plus } from "lucide-react";
import type { BusinessBundle, Campaign, ContentItem, MediaAsset } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { CreateCampaignDialog } from "@/components/studio/create-campaign";
import { ContentDetail } from "@/components/studio/content-detail";
import { InventoryGrid } from "@/components/studio/inventory-grid";
import { IntakeActions, readIntakeBatch } from "@/components/studio/intake-actions";
import { StylesTab } from "@/components/studio/styles-tab";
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
import {
  PageSubnav,
  PageSubview,
  usePageTabs,
  type PageTabList,
} from "@/components/workspace/page-subnav";
import { api } from "@/lib/api";
import { cn, PLATFORM_LABELS } from "@/lib/utils";

const STUDIO_TABS = [
  { id: "campaigns", label: "Campañas", icon: Megaphone },
  { id: "inventory", label: "Inventario", icon: Film },
  { id: "styles", label: "Estilos", icon: Palette },
] as const satisfies PageTabList<string>;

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
      linkedAssetId={params.get("asset")}
      openNewStyle={params.get("new") === "1"}
    />
  );
}

function BusinessStudio({
  bundle,
  initialCampaign,
  linkedAssetId,
  openNewStyle = false,
}: {
  bundle: BusinessBundle;
  initialCampaign: string | null;
  linkedAssetId: string | null;
  openNewStyle?: boolean;
}) {
  const businessId = bundle.business.id;
  const { jobs, refreshAll } = useWorkspace();
  const nav = usePageTabs(STUDIO_TABS);
  // The inventory stays mounted once opened so its filters survive tab switches.
  const [inventoryOpened, setInventoryOpened] = React.useState(nav.active === "inventory");
  if (nav.active === "inventory" && !inventoryOpened) setInventoryOpened(true);
  const [stylesCount, setStylesCount] = React.useState<number | undefined>(
    bundle.preferences.styles?.length
  );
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
    let active = true;
    const loadStyleCounts = async () => {
      try {
        const [refs, styles] = await Promise.all([
          api.listStyleReferences?.(businessId) ?? Promise.resolve([]),
          api.listBusinessStyles?.(businessId) ?? Promise.resolve(bundle.preferences.styles ?? []),
        ]);
        if (active) setStylesCount(refs.length + styles.length);
      } catch {
        // Keep preferences count fallback.
      }
    };
    void loadStyleCounts();
    return () => {
      active = false;
      // Request counters (not DOM refs): bumping them invalidates in-flight loads.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      assetsRequest.current++;
      // eslint-disable-next-line react-hooks/exhaustive-deps
      campaignsRequest.current++;
    };
  }, [businessId, bundle.preferences.styles, loadAssets, loadCampaigns]);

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

  const [creatingCampaign, setCreatingCampaign] = React.useState(false);
  const handleCampaignCreated = (campaign: Campaign) => {
    nav.select("campaigns");
    setCampaigns((current) => current.some(({ id }) => id === campaign.id) ? current : [...current, campaign]);
    setContents([]);
    setSelectedContentId(null);
    setContentError(null);
    setContentsLoading(true);
    setSelectedCampaignId(campaign.id);
    void loadCampaigns();
  };

  const handleSelectCampaign = (campaignId: string) => {
    if (selectedCampaignId === campaignId) return;
    setContents([]);
    setSelectedContentId(null);
    setContentError(null);
    setContentsLoading(true);
    setSelectedCampaignId(campaignId);
  };

  return (
    <div className="flex flex-col gap-6">
      <PageSubnav
        nav={nav}
        label="Secciones del estudio"
        counts={{
          campaigns: contents.length,
          inventory: assets.length,
          ...(stylesCount !== undefined ? { styles: stylesCount } : {}),
        }}
      />
      <PageHeader
        icon={Clapperboard}
        title="Estudio de contenido"
        description="Revisa tus piezas, compara versiones de vídeo y elige la versión en uso."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={() => setCreatingCampaign(true)}>
              <Plus aria-hidden="true" data-icon="inline-start" /> Crear campaña
            </Button>
            <IntakeActions businessId={businessId} jobs={jobs}
              onChange={() => { void loadAssets(); void refreshAll(); }}
              onCampaignCreated={handleCampaignCreated}
              onCreated={(item) => {
                nav.select("campaigns");
                setSelectedCampaignId(item.campaignId);
                setSelectedContentId(item.id);
                refreshCampaignContents();
                void loadCampaigns();
              }} />
          </div>
        }
      />

      {inventoryOpened ? (
        <PageSubview
          nav={nav}
          id="inventory"
          forceMount
          className="workspace-view-enter flex flex-col gap-4"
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
            key={linkedAssetId}
            assets={assets}
            linkedAssetId={nav.active === "inventory" ? linkedAssetId : null}
            onRefresh={() => void loadAssets()}
            listReady={!assetError && !assetsLoading}
          />
        </PageSubview>
      ) : null}

      <PageSubview nav={nav} id="campaigns" className="workspace-view-enter flex flex-col gap-5">
        {campaignError ? (
          <ErrorBanner message={campaignError} onRetry={() => void loadCampaigns()} />
        ) : null}

        {campaignsLoading && campaigns.length === 0 ? (
          <LoadingSkeleton rows={2} />
        ) : !campaignsLoading && !campaignError && campaigns.length === 0 ? (
          <EmptyStateCard
            icon={FolderOpen}
            title="Sin campañas todavía"
            description="Una campaña agrupa las piezas que persiguen un mismo objetivo. Crea la primera para empezar a preparar piezas."
            action={
              <Button type="button" onClick={() => setCreatingCampaign(true)}>
                <Plus aria-hidden="true" data-icon="inline-start" /> Crear campaña
              </Button>
            }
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
      </PageSubview>
      <PageSubview nav={nav} id="styles" className="workspace-view-enter flex flex-col gap-5">
        <StylesTab
          businessId={businessId}
          jobs={jobs}
          openNewOnMount={openNewStyle}
          onConsumeOpenNew={() => {
            if (typeof window === "undefined") return;
            const url = new URL(window.location.href);
            if (!url.searchParams.has("new")) return;
            url.searchParams.delete("new");
            window.history.replaceState(null, "", url);
          }}
          onCountsChange={({ styles, references }) => setStylesCount(styles + references)}
          onDataChanged={() => {
            refreshCampaignContents();
            void refreshAll();
          }}
        />
      </PageSubview>
      <CreateCampaignDialog
        businessId={businessId}
        open={creatingCampaign}
        onOpenChange={setCreatingCampaign}
        onCreated={handleCampaignCreated}
      />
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
