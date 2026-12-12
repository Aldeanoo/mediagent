# Modelo de datos

[`@mos/schemas`](../packages/schemas/README.md) define los contratos Zod. `newId(kind)` genera un prefijo de entidad seguido de 26 caracteres Crockford. El ID se conserva al registrar un negocio local en la API. Entidades versionadas usan `version` y una versión esperada al escribir.

## Archivos locales

| Ruta relativa al espacio del negocio | Contenido |
| --- | --- |
| `business.json`, `brand.json`, `preferences.json`, `strategy.md` | Identidad (incluidos `socialLinks` y `competitors[]`), marca, edición (incluida configuración `website.umami`), reglas y estrategia. |
| `brand/`, `music/` | Logotipo, cierre de marca, fuentes y pistas licenciadas del espacio. |
| `rules/attachments/` | Imágenes de referencia adjuntas a reglas (`att_<26>.<ext>`), copiadas sin modificar originales. |
| `sources.json`, `inventory/assets.json` | Carpetas autorizadas y metadatos con hashes y rutas de los medios. |
| `inventory/proxies/`, `inventory/contact-sheets/`, `inventory/transcripts/` | Derivados. Las transcripciones distinguen idioma y modelo. |
| `campaigns/<campaignId>/contents/<contentId>/revisions/<n>/` | `revision.json`, `plan.json`, `preview.mp4`, `poster.jpg`, `storyboard/`, `final.mp4` y metadatos de QA y render. Una versión subida (`origin: "upload"`) no tiene `plan.json`: guarda la copia del vídeo como `final.mp4` (o su conversión a H.264) y `upload.json` con sus avisos y comandos. |
| `jobs/`, `calendar.json`, `reports/`, `website/`, `analytics/` | Cola local, calendario, informes, proyectos Astro generados e instantáneas/integraciones de analíticas (`integrations.json`, `integrations.secret.json`, `snapshots.json`). |

[`Workspace`](../packages/workspace/README.md) valida JSON, delimita rutas y usa escrituras atómicas y bloqueos para operaciones concurrentes.

## Supabase

| Migración | Datos y operaciones |
| --- | --- |
| [001](../supabase/migrations/001_schema.sql) | Organizaciones, miembros, negocios, `assets`, `campaigns`, `contents`, `revisions`, `deliverables`, `jobs`, `notifications`, `publications`, `reports`, `calendar`, `devices` y `link_codes`. Configura RLS y Realtime. El bucket se crea en Storage como parte de la puesta en marcha. |
| [002](../supabase/migrations/002_queue.sql) | Columnas de cola, intentos, concesión, reclamación y notificaciones. |
| [003](../supabase/migrations/003_supabase_rpc.sql) | RPC del servidor para reloj de sync, canje de códigos, reclamación, revocación y operaciones agrupadas. |
| [004](../supabase/migrations/004_audit_backend.sql) | `asset_uploads`, restricciones para render final y cambios a las RPC de cola, revocación y escritura. |
| [005](../supabase/migrations/005_audit_hardening.sql) | Endurecimiento RLS en `mos_internal`, índices de FK y parciales de cola y revocación. |
| [006](../supabase/migrations/006_analytics.sql) | `analytics_integrations` (con `secrets` excluido de permisos de lectura del rol web), `analytics_daily_snapshots` y `analytics_post_snapshots` (enlazada a `contents`), índices en FKs y RLS por miembro de organización. |
| [007](../supabase/migrations/007_rule_attachments.sql) | Tabla `rule_attachments` (adjuntos visuales `do`/`dont`/`reference` en `StyleRule.attachments[]`, prefijo `att_`), RLS por miembro, índices de FK y soporte en `mos_commit_ops`. |
| [008 (analíticas)](../supabase/migrations/008_analytics_ingest.sql) | Amplía las instantáneas de 006 con perfil, origen y fecha de lectura. Retira las credenciales de los conectores antiguos. |
| [009 (ingesta)](../supabase/migrations/009_content_intake.sql) | Añade afinidad de dispositivo (`input.deviceId`) a `public.claim_job` para dirigir `import_path` al equipo seleccionado. |
| [010](../supabase/migrations/010_device_capabilities.sql) | Añade la columna `devices.capabilities` (JSONB) y concede `SELECT (capabilities)` al rol `authenticated` bajo la RLS existente. |
| [011](../supabase/migrations/011_device_extension_metadata.sql) | Añade los metadatos de cliente y extensión usados en el estado de dispositivos. |
| [012](../supabase/migrations/012_data_read_indexes.sql) | Índices para paginar trabajos y encontrar la última build web. |
| [013](../supabase/migrations/013_version_uploads.sql) | Tabla `version_uploads`: la reserva de cada vídeo subido como versión, ligada a la pieza para la que se pidió. Solo la lee el servidor y se escribe con `mos_commit_ops`. |
| [014](../supabase/migrations/014_style_references.sql) | Tabla `style_references` y RPC `mos_commit_style_ops` para cambiar referencias de estilo. El RPC delega el resto de operaciones a `mos_commit_ops`. |

La extensión reutiliza `devices` y `link_codes`. Se guardan los hashes del token y del código, con un espacio de códigos distinto para la extensión. Los competidores viven en el JSONB versionado del negocio. Los informes diarios se identifican por negocio, red, fecha y origen. Las lecturas de un perfil conservan además el instante de captura. Las publicaciones se identifican por negocio, red, ID externo, origen, perfil y día UTC de lectura. Los informes pueden presentar por separado el periodo de métricas y la fecha de captura.

Los registros del dominio conservan el esquema de datos en JSONB con propiedad, versión y marcas de tiempo relacionales. La campaña, pieza, revisión y entrega se enlazan mediante claves que incluyen el negocio. RLS concede lecturas a miembros de la organización. Las escrituras pasan por la API. Realtime publica `jobs`, `contents`, `revisions` y `notifications`.

El bucket `marketing-os` es privado y limita los vídeos subidos como versión desde la Web App según `MOS_STORAGE_MAX_OBJECT_MB` (50 MB por defecto). Las claves siguen `businessId/kind/id/file`. La API comprueba el alcance del solicitante antes de expedir URLs temporales. Puede devolver `{ location: "local" }` si el entregable carece de copia remota. [Seguridad](security.md).
