"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowLeft, Clapperboard } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { ContentDetail } from "@/components/studio/content-detail";
import { EmptyStateCard, LoadingSkeleton } from "@/components/studio/ui-primitives";
import { Button } from "@/components/ui/button";

function ContentDetailPageInner() {
  const params = useParams<{ contentId: string }>();
  const searchParams = useSearchParams();
  const initialRev = searchParams.get("rev") ?? undefined;
  const { activeBusinessId, activeBundle, jobs, loading, refreshAll } = useWorkspace();

  const contentId = params.contentId;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Button variant="ghost" size="sm" asChild className="-ml-2 text-muted-foreground hover:text-foreground">
          <Link href="/app/studio">
            <ArrowLeft aria-hidden="true" data-icon="inline-start" />
            Volver al estudio de contenido
          </Link>
        </Button>
      </div>

      {activeBundle && activeBundle.business.id === activeBusinessId ? (
        <ContentDetail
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
      ) : loading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <EmptyStateCard
          icon={Clapperboard}
          title="Selecciona un negocio"
          description="Elige un negocio en la barra lateral para revisar esta pieza."
        />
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
