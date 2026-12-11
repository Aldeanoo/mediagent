"use client";

import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";
import { useWorkspace } from "@/components/providers/workspace-provider";

export default function AnalyticsPage() {
  const { activeBusinessId, isMock, loading } = useWorkspace();

  return (
    <div className="max-w-5xl space-y-6">
      <header className="space-y-2">
        <h1 className="font-display text-3xl font-semibold text-ink">Analíticas e informes</h1>
        <p className="text-sm text-ink-muted">Consulta el tráfico web y revisa la producción editorial de tu negocio.</p>
      </header>
      {isMock ? (
        <p role="status" className="rounded-xl border border-border bg-panel p-5 text-sm text-ink-muted">
          Modo demostración. Conecta la API para consultar datos verificados.
        </p>
      ) : activeBusinessId ? (
        <AnalyticsDashboard key={activeBusinessId} businessId={activeBusinessId} />
      ) : (
        <p role="status" className="text-sm text-ink-muted">
          {loading ? "Cargando negocios…" : "Selecciona un negocio para consultar su informe."}
        </p>
      )}
    </div>
  );
}
