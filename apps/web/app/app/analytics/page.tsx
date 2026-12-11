"use client";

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
  const { activeBusinessId, isMock, loading } = useWorkspace();

  return (
    <div className="flex flex-col gap-6 max-w-5xl">
      <PageHeader
        title="Analíticas e informes"
        description="Consulta el tráfico web y revisa la producción editorial de tu negocio."
      />
      {isMock ? (
        <InfoBanner
          title="Datos en vivo no disponibles en demostración"
          description="Modo demostración. Conecta la API para consultar datos verificados."
          action={
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/studio">Ir a Content Studio</Link>
            </Button>
          }
        />
      ) : activeBusinessId ? (
        <AnalyticsDashboard key={activeBusinessId} businessId={activeBusinessId} />
      ) : loading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <EmptyStateCard
          icon={BarChart3}
          title="Selecciona un negocio"
          description="Selecciona un negocio para consultar su informe."
        />
      )}
    </div>
  );
}
