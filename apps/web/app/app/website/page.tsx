import Link from "next/link";
import { Globe } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function WebsiteStudioPage() {
  return (
    <div className="max-w-2xl space-y-6">
      <div className="space-y-2">
        <Badge variant="neutral">Fase 2 · Próximamente</Badge>
        <h1 className="font-display text-3xl font-semibold text-ink">
          Website Studio
        </h1>
        <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
          Próximamente podrás generar, previsualizar y actualizar un sitio web estático en Astro
          directamente a partir del perfil de tu negocio, tus horarios y las fotos aprobadas en
          Content Studio.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Globe className="h-5 w-5 text-accent" />
            Qué llegará en Fase 2
          </CardTitle>
          <CardDescription>
            Esta vista es un espacio reservado honesto mientras cerramos el núcleo de vídeo,
            revisiones y reglas.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-ink-muted">
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Generación de páginas Astro desde tu perfil verificado sin copiar datos a mano.</li>
            <li>Selección de fotografías aprobadas del inventario con peso optimizado.</li>
            <li>Publicación con vista previa antes de pasar a producción.</li>
          </ul>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button variant="primary" size="sm" asChild>
              <Link href="/app/studio">Ir a Content Studio</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/settings">Completar perfil del negocio</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
