"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowLeft, Clapperboard } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { ContentDetail } from "@/components/studio/content-detail";
import { EmptyStateCard, LoadingSkeleton } from "@/components/studio/ui-primitives";

function ContentDetailPageInner() {
  const params = useParams<{ contentId: string }>();
  const searchParams = useSearchParams();
  const initialRev = searchParams.get("rev") ?? undefined;
  const { activeBusinessId, activeBundle, jobs, loading, refreshAll } = useWorkspace();

  const contentId = params.contentId;

  return (
    <div className="space-y-5">
      <div>
        <Link
          href="/app/studio"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver a Content Studio
        </Link>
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
