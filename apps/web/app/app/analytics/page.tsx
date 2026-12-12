"use client";

import { Suspense } from "react";
import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { ANALYTICS_TABS, AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { PageBody } from "@/components/workspace/page-layout";
import { PageSubnav, usePageTabs } from "@/components/workspace/page-subnav";
import {
  EmptyStateCard,
  InfoBanner,
  LoadingSkeleton,
  PageHeader,
} from "@/components/studio/ui-primitives";
import { Button } from "@/components/ui/button";

export default function AnalyticsPage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={3} />}>
      <Analytics />
    </Suspense>
  );
}

function Analytics() {
  const { activeBusinessId, activeBundle, isMock, loading, refreshAll } = useWorkspace();
  const nav = usePageTabs(ANALYTICS_TABS);

  return (
    <PageBody className="workspace-view-enter">
      {activeBusinessId ? <PageSubnav nav={nav} label="Secciones de analíticas" /> : null}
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
        <AnalyticsDashboard
          key={activeBusinessId}
          nav={nav}
          businessId={activeBusinessId}
          business={activeBundle?.business}
          isMock={isMock}
          onBusinessUpdated={() => {
            void refreshAll();
          }}
        />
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
