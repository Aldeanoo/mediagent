# Notas de coordinación para `components/ui/**` y `app/globals.css` (desde `/app/**`)

Tras integrar la rama del tema (`84e3ea1`), todas las vistas internas (`/app/**`) y el `AppShell` consumen los tokens semánticos de shadcn/ui definidos en `app/globals.css` y los componentes de `components/ui/**`.

Solicitudes menores opcionales para el dueño del sistema visual:

1. **Soporte de WebP en `demoImagePath` (`apps/web/lib/signed-media.ts`)**:
   - `demoImagePath` sigue aceptando únicamente `/demo/*.jpg`. En `apps/web/components/studio/ui-primitives.tsx` mantenemos el adaptador local `studioDemoImagePath` para resolver `/demo/studio/*.webp` en modo demostración sin modificar `lib/signed-media.ts`.
2. **Altura adaptable en `TabsList` cuando envuelve filas (`apps/web/components/ui/tabs.tsx`)**:
   - `tabsListVariants` fija `group-data-[orientation=horizontal]/tabs:h-9`. En listas de pestañas que envuelven en pantallas de 390–768 px (Reglas, Configuración, Inspector de Content Studio) aplicamos `group-data-[orientation=horizontal]/tabs:h-auto` + `flex-none h-8` en cada `TabsTrigger`. Si se desea soportar wrapping por defecto, conviene sustituir `h-9` por `min-h-9`.
