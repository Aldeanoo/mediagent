import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function AnalyticsPage() {
  return (
    <div className="max-w-2xl space-y-6">
      <div className="space-y-2">
        <Badge variant="neutral">Fase 2 · Próximamente</Badge>
        <h1 className="font-display text-3xl font-semibold text-ink">
          Analíticas e informes
        </h1>
        <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
          Próximamente verás aquí las métricas reales de tus publicaciones junto con su fuente y
          fecha exacta, sin cifras inventadas ni estimaciones opacas.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <BarChart3 className="h-5 w-5 text-accent" />
            Qué llegará en Fase 2
          </CardTitle>
          <CardDescription>
            Esta sección permanece sin gráficos falsos hasta conectar fuentes verificadas de
            publicación y analítica.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-ink-muted">
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Informes semanales y de campaña trazables por plataforma, fecha y pieza.</li>
            <li>Comparativa de rendimiento entre formatos, ganchos y horarios de publicación.</li>
            <li>Recomendaciones accionables conectadas al calendario y a las reglas del negocio.</li>
          </ul>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button variant="primary" size="sm" asChild>
              <Link href="/app/calendar">Ver calendario editorial</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/app">Volver al panel</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
