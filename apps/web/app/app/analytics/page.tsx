"use client";

import { Suspense } from "react";
import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { PageBody } from "@/components/workspace/page-layout";
import {
  EmptyStateCard,
  InfoBanner,
  LoadingSkeleton,
  PageHeader,
} from "@/components/studio/ui-primitives";
import { Button } from "@/components/ui/button";

export default function AnalyticsPage() {
  const { activeBusinessId, activeBundle, isMock, loading, refreshAll } = useWorkspace();

  return (
    <PageBody className="workspace-view-enter">
      <PageHeader
        icon={BarChart3}
        title="Analíticas e informes"
        description="Seguimiento de redes sociales, tráfico web con Umami y producción editorial de tu negocio."
      />
      {isMock ? (
        <InfoBanner
          tone="warning"
          title="Modo demostración · datos etiquetados como Ejemplo"
          description="Las métricas precargadas son de ejemplo. Puedes importar un archivo real, practicar el emparejamiento o probar Umami en el estudio web."
          action={
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/website">Abrir Estudio web</Link>
            </Button>
          }
        />
      ) : null}
      {activeBusinessId ? (
        <Suspense fallback={<LoadingSkeleton rows={3} />}>
          <AnalyticsDashboard
            key={activeBusinessId}
            businessId={activeBusinessId}
            business={activeBundle?.business}
            isMock={isMock}
            onBusinessUpdated={() => {
              void refreshAll();
            }}
          />
        </Suspense>
      ) : loading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <EmptyStateCard
          icon={BarChart3}
          title="Selecciona un negocio"
          description="Selecciona un negocio para consultar sus analíticas e informes."
        />
      )}
    </PageBody>
  );
}
