# Auditoría de datos (Bloque C)

## Medición sintética de `latestWebsiteBuild`

Medición reproducible con `pnpm bench:data`. Solo datos sintéticos en PGlite; 3 negocios, 2.000 jobs por negocio, 200 builds de website por negocio, 30 iteraciones alternando el negocio consultado. El script toma de forma atómica `C:/Users/Aldea/AppData/Local/Temp/mos-bench.lock` y lo elimina al terminar.

Hardware informado para esta auditoría: RTX 5060 8 GB, 15,8 GB RAM, Windows 11. PostgreSQL embebido: PGlite 0.6.3. No se conectó al proyecto Supabase real; región no verificada.

| Ruta | p50 | p95 | Filas leídas/transferidas | Bytes por consulta |
| --- | ---: | ---: | ---: | ---: |
| Antes: cargar jobs del negocio y filtrar/ordenar en JS | 11,59 ms | 13,13 ms | 2.000 | 313.601 |
| Después: filtro SQL + índice parcial + `LIMIT 1` | 0,85 ms | 1,25 ms | 1 | 165 |

El plan `EXPLAIN (ANALYZE, BUFFERS)` usó `Index Scan` en `jobs_website_build_latest`, con una fila y 3 bloques compartidos en caché. Los bytes son `JSON.stringify(rows)` en el harness y no incluyen el protocolo de red. Es un volumen sintético de jobs; no mide assets, endpoints HTTP en Supabase ni latencia de red.

## Supabase real, solo lectura (medición antes de 012)

`node tools/bench/supabase-read.mjs` consulta un negocio visible, sin imprimir sus IDs ni contenidos. Diez peticiones por forma de consulta, tabla pequeña: consulta completa de jobs (el patrón anterior) y filtro/orden/`LIMIT 1` (patrón nuevo, todavía sin el índice 012). Región desconocida.

| Consulta | p50 | p95 | Filas | Bytes |
| --- | ---: | ---: | ---: | ---: |
| Tabla de jobs del negocio | 116,11 ms | 175,50 ms | 7 | 24.239 |
| Solo última build de website, índice aún no aplicado | 121,76 ms | 141,83 ms | 1 | 1.213 |

Con solo 7 filas el ahorro de transferencia es visible, pero el p50 de red no mejora. Esta captura es una referencia del patrón de consulta y no una medición del endpoint HTTP ni del beneficio del índice; se necesita repetir después de aplicar 012 para concluir sobre Supabase real.

## Supabase real, solo lectura (después de aplicar 012)

La migración 012 ya estaba aplicada en producción y se confirmó que existen los índices `jobs_website_build_latest`, `assets_business_updated_id` y `jobs_business_updated_id`. Se ejecutaron siete pares de consultas `GET` con el mismo negocio visible y las mismas formas de consulta. La región sigue sin verificarse; no se imprimieron IDs ni contenido.

| Consulta | p50 antes → después | p95 antes → después | Filas antes → después | Bytes antes → después |
| --- | ---: | ---: | ---: | ---: |
| Tabla de jobs del negocio | 116,11 → 109,62 ms | 175,50 → 280,33 ms | 7 → 7 | 24.239 → 24.239 |
| Última build de website | 121,76 → 132,06 ms | 141,83 → 191,54 ms | 1 → 1 | 1.213 → 1.213 |

La consulta nueva conserva su ahorro de transferencia frente a cargar la tabla completa, pero estas muestras no muestran una mejora de latencia: la red domina una tabla pequeña. El índice ya aplicado no cambia la forma ni el tamaño de la respuesta REST. Siete pares son una muestra corta y no permiten atribuir variaciones de latencia al índice; el harness mide PostgREST, no el endpoint HTTP de la aplicación.

## Cambios mantenidos

- `latestWebsiteBuild`: Postgres y Supabase filtran por `business_id` y tipo y leen una única fila ordenada por `createdAt`/`id`. El repositorio en memoria conserva el mismo comportamiento. `requireScope` se ejecuta antes de consultar.
- Índice parcial `jobs_website_build_latest`, idempotente y limitado a builds de website. El índice preexistente `jobs(business_id, updated_at)` sigue cubriendo lecturas por actualización/cola. Las tablas de entidades ya tienen índices por negocio y `updated_at`; `assets` y `jobs` tienen clave única compuesta `(business_id,id)`.
- `SyncClient.push()` con cola y lote vacíos: el conteo instrumentado en prueba pasa de 1 escritura local + 1 petición HTTP a 0 escrituras + 0 peticiones. Los reintentos con registros pendientes siguen enviando el lote persistido.

## Limitaciones

No se midió el costo de almacenamiento/escritura del índice. La tabla sintética no ejecuta las políticas RLS; la prueba Postgres existente aplica las migraciones, prueba aislamiento por usuario y ejercita la ruta autenticada. No se midieron aún paginación de `listAssets`/`listJobs` ni búsqueda SQL; no se incluyen como optimizaciones aprobadas.

## Auditoría sintética de listas y búsqueda (Bloque D)

Fixture sintético en PGlite: 3 negocios, 5.000 assets y 2.000 jobs por negocio. Assets incluyen análisis, tags, ocho momentos, derivados y rutas; jobs incluyen input y resultado con texto. Cinco iteraciones por caso. Filas/bytes son filas y JSON serializado devuelto por la consulta, sin protocolo de red.

| Ruta | p50 | p95 | Filas | Bytes | Plan |
| --- | ---: | ---: | ---: | ---: | --- |
| Antes: lista completa de assets | 124,74 ms | 130,33 ms | 5.000 | 9.891.683 | Bitmap Heap Scan + Sort |
| Después: primera página de assets (100) | 5,70 ms | 14,02 ms | 100 | 197.901 | Limit + Sort + Bitmap Heap Scan usando índice compuesto |
| Antes: lista completa de jobs | 27,77 ms | 32,78 ms | 2.000 | 3.625.601 | Bitmap Heap Scan + Sort |
| Después: primera página de jobs (100) | 4,23 ms | 5,16 ms | 100 | 181.281 | Limit + Sort + Bitmap Heap Scan usando índice compuesto |
| Búsqueda JS antes (diagnóstico) | 94,38 ms | 115,39 ms | 5.000 cargadas / 1 coincidente | 9.581.683 | Bitmap Heap Scan por `business_id` |
| Búsqueda SQL probada y descartada | 358,44 ms | 437,93 ms | 1 devuelta | 1.986 | Bitmap Heap Scan, filtro `ILIKE`/regex, 4.999 filas descartadas |

La primera ejecución, que medía 5.000 jobs por negocio, se descartó por incumplir la cardinalidad pedida. La ejecución válida usó 2.000 jobs por negocio.

La variante SQL de búsqueda se descartó: devolvió menos bytes, pero fue 3,8× más lenta en p50 porque escaneó y evaluó las expresiones sobre todos los assets del negocio, y necesitó una pasada de conteo y otra para cargar candidatos. Se conserva la búsqueda existente para mantener también su semántica difusa sin degradar la latencia.

### Diagnóstico de proyección

`listAssets` devuelve `MediaAsset` completo salvo `originalPath` y `listJobs` devuelve `Job` completo; sus consumidores usan esos campos. El repositorio ya aplica `business_id` y orden SQL en Postgres. No se mantuvo otra proyección de lista, ya que el contrato exige cargar los campos completos. La paginación limita filas/bytes por petición cuando se solicita `limit`; la llamada sin `limit` conserva todas las filas por compatibilidad.
