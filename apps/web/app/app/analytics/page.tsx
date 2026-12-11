"use client";

import { Suspense } from "react";
import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";
import { useWorkspace } from "@/components/providers/workspace-provider";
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
    <div className="flex flex-col gap-6 max-w-5xl">
      <PageHeader
        title="Analíticas e informes"
        description="Seguimiento de redes sociales, tráfico web con Umami y producción editorial de tu negocio."
      />
      {isMock ? (
        <InfoBanner
          tone="warning"
          title="Modo demostración · datos etiquetados como Ejemplo"
          description="Las métricas precargadas son ilustrativas. Puedes editar los enlaces del negocio, probar la conexión pública de YouTube, importar un CSV real o activar Umami en Website Studio."
          action={
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/website">Abrir Website Studio</Link>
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
    </div>
  );
}
