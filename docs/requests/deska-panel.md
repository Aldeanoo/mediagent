# Proyección de reglas y miniaturas de inventario en Deska

El manifiesto del panel admite dos campos opcionales compatibles con el snapshot existente. El núcleo sigue publicando todas sus proyecciones actuales.

- Añadir `rules[].active` como booleano opcional al contrato compartido y proyectar también las reglas desactivadas dentro del límite de 50. Las entradas antiguas se entienden como activas.
- Añadir `inventory.thumbnailFiles` como lista opcional de hasta seis rutas locales `media/`. Publicar copias de miniaturas ya generadas en el workspace, dentro del presupuesto de medios y del paquete. Sin estos archivos el panel muestra los totales y el mensaje de miniaturas ausentes.

El panel ya valida y renderiza los dos campos cuando el agente los incluye. La extensión no cambia los IDs, la cola de revisión ni la forma de los snapshots antiguos.

## Porcentaje analizado del inventario

La cifra «Analizado» de Inicio divide `inventory.analyzed` entre `inventory.videos + inventory.photos`, pero los dos lados cuentan activos distintos. `inventorySummary` (`packages/core/src/ops.ts`) cuenta en `analyzed` cualquier activo con `analysis`, también los de tipo `live-photo-motion` y `audio`, y `buildPanelSnapshot` (`packages/core/src/panel.ts`) lo envía sin filtrar. `recordAnalysis` admite análisis de cualquier tipo de activo.

Escenario: un lote de iPhone con 4 vídeos, 6 Live Photos y una nota de voz se importa como 4 `video`, 6 `photo`, 6 `live-photo-motion` y 1 `audio`. El agente analiza los 4 vídeos, los 6 clips de movimiento y el audio, y ninguna foto. El snapshot llega con `videos: 4`, `photos: 6` y `analyzed: 11`. Inicio muestra «10 de 10» y «100 %», aunque ninguna de las 6 fotos está analizada.

- Proyectar en `inventory.analyzed` del snapshot del panel solo los activos `video` y `photo` con `analysis`, el mismo conjunto que cuentan `videos` y `photos`. Otra opción compatible es añadir `analyzedVideos` y `analyzedPhotos` al contrato `PanelSnapshot` de `@mos/schemas`.
- Si el análisis del clip `live-photo-motion` debe contar como análisis de su foto, decidirlo en el núcleo y reflejarlo en el contrato, no en el panel.

Mientras tanto, el panel limita la cifra con `Math.min(analyzed, videos + photos)` para que no pase del 100 %. Es una limitación conocida: la prueba «known limitation» de `apps/deska-panel/dev/state.test.mjs` recoge este escenario. Cuando el núcleo envíe el mismo conjunto, el panel puede retirar el límite.
