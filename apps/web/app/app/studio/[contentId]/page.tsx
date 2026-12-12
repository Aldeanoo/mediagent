"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowLeft, Clapperboard } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { ContentDetail, PIECE_TABS } from "@/components/studio/content-detail";
import { EmptyStateCard, LoadingSkeleton } from "@/components/studio/ui-primitives";
import { Button } from "@/components/ui/button";
import { usePageTabs } from "@/components/workspace/page-subnav";

const BACK_LABEL = "Volver al estudio de contenido";

function ContentDetailPageInner() {
  const params = useParams<{ contentId: string }>();
  const searchParams = useSearchParams();
  const initialRev = searchParams.get("rev") ?? undefined;
  const { activeBusinessId, activeBundle, jobs, loading, refreshAll } = useWorkspace();
  const nav = usePageTabs(PIECE_TABS);

  const contentId = params.contentId;
  // In the sub-view bar keep the label short so all 6 piece tabs fit at 1440px; the link keeps the full accessible name.
  const backToStudio = (compact: boolean) => (
    <Button variant="ghost" size="sm" asChild className="-ml-2 text-muted-foreground hover:text-foreground">
      <Link href="/app/studio" aria-label={compact ? BACK_LABEL : undefined}>
        <ArrowLeft aria-hidden="true" data-icon="inline-start" />
        <span className={compact ? "max-lg:hidden" : undefined}>
          {compact ? "Estudio" : BACK_LABEL}
        </span>
      </Link>
    </Button>
  );

  return (
    <div className="flex flex-col gap-5">
      {activeBundle && activeBundle.business.id === activeBusinessId ? (
        <ContentDetail
          nav={nav}
          navLeading={backToStudio(true)}
          key={activeBundle.business.id + ":" + contentId}
          businessId={activeBundle.business.id}
          contentId={contentId}
          rules={activeBundle.preferences.rules}
          jobs={jobs}
          initialRevisionId={initialRev}
          standalone
          onDataChanged={() => {
            void refreshAll();
          }}
        />
      ) : (
        <>
          <div>{backToStudio(false)}</div>
          {loading ? (
            <LoadingSkeleton rows={3} />
          ) : (
            <EmptyStateCard
              icon={Clapperboard}
              title="Selecciona un negocio"
              description="Elige un negocio en la barra lateral para revisar esta pieza."
            />
          )}
        </>
      )}
    </div>
  );
}

export default function ContentDetailPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={3} />}>
      <ContentDetailPageInner />
    </React.Suspense>
  );
}
