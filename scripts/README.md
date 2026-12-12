# Scripts de demostración y comprobación

Ejecuta estos puntos de entrada desde la raíz. [Preparación de la demo](../docs/demo-runbook.md).

| Comando | Uso |
| --- | --- |
| `pnpm exec tsx scripts/seed-demo.ts "<carpeta-autorizada>"` | Prepara el negocio ficticio. `--use-preview` encadena el recorrido editorial hasta elegir la versión corregida. |
| `pnpm exec tsx scripts/e2e-demo.ts final` | Recorre inventario, versiones, aprendizaje, versión en uso y su alta calidad con el lote 0112. |
| `pnpm exec tsx scripts/e2e-website.ts fuoco-lento` | Comprueba un sitio con el vídeo y la galería de las versiones en uso, y usa Chromium para validar capturas y proyección al panel. |
| `pnpm exec tsx scripts/e2e-remote.ts` | Prueba API, worker y archivos firmados con Supabase y originales autorizados. [Requisitos](../docs/website-studio.md#prueba-remota). |
| `pnpm skills` | Copia el catálogo canónico de skills a las rutas de descubrimiento de los agentes. |

`pnpm --filter @mos/scripts typecheck` comprueba todos los scripts. `pnpm --filter @mos/scripts test` cubre el procedimiento de subida para la prueba remota.

El archivo `e2e-local.ts` es histórico. Tiene una ruta fija al lote original. Para la demo local vigente usa `e2e-demo.ts`.
