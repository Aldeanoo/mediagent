"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Palette } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { ReferenceDetailView } from "@/components/studio/reference-detail";
import { EmptyStateCard, LoadingSkeleton } from "@/components/studio/ui-primitives";
import { Button } from "@/components/ui/button";

function StyleReferenceDetailPageInner() {
  const params = useParams<{ referenceId: string }>();
  const { activeBusinessId, activeBundle, jobs, loading, refreshAll } = useWorkspace();
  const referenceId = params.referenceId;

  if (!activeBundle || activeBundle.business.id !== activeBusinessId) {
    return (
      <div className="flex flex-col gap-4">
        <div>
          <Button variant="ghost" size="sm" asChild className="-ml-2">
            <Link href="/app/studio?tab=styles">
              <ArrowLeft aria-hidden="true" data-icon="inline-start" />
              Volver a Estilos
            </Link>
          </Button>
        </div>
        {loading ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <EmptyStateCard
            icon={Palette}
            title="Selecciona un negocio"
            description="Elige un negocio en la barra lateral para consultar esta referencia de estilo."
          />
        )}
      </div>
    );
  }

  return (
    <ReferenceDetailView
      key={`${activeBundle.business.id}:${referenceId}`}
      businessId={activeBundle.business.id}
      referenceId={referenceId}
      jobs={jobs}
      onDataChanged={() => {
        void refreshAll();
      }}
    />
  );
}

export default function StyleReferenceDetailPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={3} />}>
      <StyleReferenceDetailPageInner />
    </React.Suspense>
  );
}
