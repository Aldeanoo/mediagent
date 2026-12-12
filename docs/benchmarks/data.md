# Auditoría de datos (Bloque C)

## Medición sintética de `latestWebsiteBuild`

Medición reproducible con `pnpm bench:data`. Solo datos sintéticos en PGlite; 3 negocios, 2.000 jobs por negocio, 200 builds de website por negocio, 30 iteraciones alternando el negocio consultado. El script toma de forma atómica `C:/Users/Aldea/AppData/Local/Temp/mos-bench.lock` y lo elimina al terminar.

Hardware informado para esta auditoría: RTX 5060 8 GB, 15,8 GB RAM, Windows 11. PostgreSQL embebido: PGlite 0.6.3. No se conectó al proyecto Supabase real; región no verificada.

| Ruta | p50 | p95 | Filas leídas/transferidas | Bytes por consulta |
| --- | ---: | ---: | ---: | ---: |
| Antes: cargar jobs del negocio y filtrar/ordenar en JS | 11,59 ms | 13,13 ms | 2.000 | 313.601 |
| Después: filtro SQL + índice parcial + `LIMIT 1` | 0,85 ms | 1,25 ms | 1 | 165 |

El plan `EXPLAIN (ANALYZE, BUFFERS)` usó `Index Scan` en `jobs_website_build_latest`, con una fila y 3 bloques compartidos en caché. Los bytes son `JSON.stringify(rows)` en el harness y no incluyen el protocolo de red. Es un volumen sintético de jobs; no mide assets, endpoints HTTP en Supabase ni latencia de red.

## Supabase real, solo lectura (antes de aplicar 012)

`node tools/bench/supabase-read.mjs` consulta un negocio visible, sin imprimir sus IDs ni contenidos. Diez peticiones por forma de consulta, tabla pequeña: consulta completa de jobs (el patrón anterior) y filtro/orden/`LIMIT 1` (patrón nuevo, todavía sin el índice 012). Región desconocida.

| Consulta | p50 | p95 | Filas | Bytes |
| --- | ---: | ---: | ---: | ---: |
| Tabla de jobs del negocio | 116,11 ms | 175,50 ms | 7 | 24.239 |
| Solo última build de website, índice aún no aplicado | 121,76 ms | 141,83 ms | 1 | 1.213 |

Con solo 7 filas el ahorro de transferencia es visible, pero el p50 de red no mejora. Esta captura es una referencia del patrón de consulta y no una medición del endpoint HTTP ni del beneficio del índice; se necesita repetir después de aplicar 012 para concluir sobre Supabase real.

## Cambios mantenidos

- `latestWebsiteBuild`: Postgres y Supabase filtran por `business_id` y tipo y leen una única fila ordenada por `createdAt`/`id`. El repositorio en memoria conserva el mismo comportamiento. `requireScope` se ejecuta antes de consultar.
- Índice parcial `jobs_website_build_latest`, idempotente y limitado a builds de website. El índice preexistente `jobs(business_id, updated_at)` sigue cubriendo lecturas por actualización/cola. Las tablas de entidades ya tienen índices por negocio y `updated_at`; `assets` y `jobs` tienen clave única compuesta `(business_id,id)`.
- `SyncClient.push()` con cola y lote vacíos: el conteo instrumentado en prueba pasa de 1 escritura local + 1 petición HTTP a 0 escrituras + 0 peticiones. Los reintentos con registros pendientes siguen enviando el lote persistido.

## Limitaciones

No se midió el costo de almacenamiento/escritura del índice. La tabla sintética no ejecuta las políticas RLS; la prueba Postgres existente aplica las migraciones, prueba aislamiento por usuario y ejercita la ruta autenticada. No se midieron aún paginación de `listAssets`/`listJobs` ni búsqueda SQL; no se incluyen como optimizaciones aprobadas.
