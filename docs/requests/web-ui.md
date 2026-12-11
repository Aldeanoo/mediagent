# Solicitudes para `components/ui/**` y `app/globals.css` (desde pulido `/app/**`)

Estas necesidades se resolvieron con componentes locales en `apps/web/components/studio/ui-primitives.tsx` para respetar la propiedad paralela de `globals.css` y `components/ui/**`. Si en una fase posterior se consolidan en `components/ui/**`, conviene moverlas allí:

1. **Tipografía de encabezados internos (`globals.css` / `components/ui/card.tsx`)**:
   - `globals.css` aplica `font-family: var(--font-display)` a todos los `h1, h2, h3`, y `CardTitle` aplica `font-display`.
   - En las vistas internas (`/app/**`), la serif (`Fraunces`) debe reservarse solo para títulos de página (`h1`), usando `font-sans` para títulos de sección (`h2`) y títulos de tarjeta (`h3`/`CardTitle`). Se añadió `SectionHeading` y `font-sans` en los títulos internos.
2. **Primitiva de estado unificada (`EntityStatusBadge`) y formato (`ContentKindBadge`)**:
   - `components/ui/status-badge.tsx` tiene badges separados sin indicador de punto ni soporte para calendario o formato de pieza (`Reel`, `Foto`, `Carrusel`, `Historia`, `Publicación`). Se consolidó localmente en `EntityStatusBadge` y `ContentKindBadge`.
3. **Primitivas de estructura y detalle técnico (`PageHeader`, `TechnicalDetailDisclosure`, `CopyableId`, `EmptyStateCard`, `ErrorBanner`, `LoadingSkeleton`)**:
   - Reutilizadas en todas las pantallas internas para garantizar coherencia de retícula 4/8 px, hairlines 1 px, y ocultar identificadores largos (`cnt_…`, `biz_…`, `job_…`, `rev_…`) bajo un detalle técnico desplegable con botón de copia.
4. **Soporte de WebP en `demoImagePath` (`lib/signed-media.ts`)**:
   - `demoImagePath` solo acepta `/demo/*.jpg`. Se creó `studioDemoImagePath` en `components/studio/ui-primitives.tsx` para aceptar `/demo/studio/*.webp` en modo demostración sin tocar `lib/signed-media.ts`.
