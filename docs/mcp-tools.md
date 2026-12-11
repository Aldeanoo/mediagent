# Herramientas MCP

Registra [`.mcp.json`](../.mcp.json) en tu cliente stdio desde la raíz. El comando de esa configuración es `pnpm --silent --filter @mos/mcp start`. El proceso mantiene stdout para MCP. Si tu cliente de Windows no puede iniciar `pnpm` directamente, usa `cmd.exe` como comando y `["/d", "/c", "pnpm --silent --filter @mos/mcp start"]` como argumentos. Prueba `list_businesses` y luego `get_business` con `{"business":"fuoco-lento"}`.

La notación `?` indica un campo opcional. Salvo `list_businesses`, `create_business` y `check_hardware`, todas las herramientas aceptan `business?`, un slug o ID. Si se omite, se usa `MOS_DEFAULT_BUSINESS` o el único negocio local. Las respuestas JSON tienen `structuredContent`. Los fallos devuelven `isError` y un mensaje con `error.code` y `error.message`. [Registro y esquemas de entrada](../packages/mcp/src/server.ts).

## Negocio e inventario

| Herramienta | Entrada | Salida |
| --- | --- | --- |
| `list_businesses` | Vacía | `businesses` con ID, slug, nombre e indicador de ejemplo. |
| `get_business` | Selector de negocio | Negocio, marca, preferencias, reglas activas (con `attachments[]`, `localPath` y `absolutePath` para inspección visual), estrategia, resumen de inventario y contexto Markdown. |
| `create_business` | `business`, `brand?`, `preferences?`, `rules?`, `strategy?` | Negocio, marca y preferencias iniciales. |
| `update_business` | `business_patch?`, `brand_patch?`, `editing_patch?`, `strategy?` | Negocio, marca y preferencias actualizados. |
| `add_rule` | `text`, `scope?`, `source?` (`manual` u `onboarding`), `attachments?` (`[{ sourcePath, kind?, caption? }]`) | Regla persistida con copias locales en `rules/attachments/` cuando se incluyen imágenes. |
| `set_rule_active` | `ruleId`, `active` | Regla actualizada. |
| `add_source_folder` | `path`, `label?` | Fuente autorizada, total de archivos y muestra de nombres. |
| `import_media` | `folder`, `files?`, `recursive?` | Trabajo de importación y cantidad encontrada. |
| `list_media` | `kind?`, `analyzed?`, `minDurationSec?`, `limit?` | `count`, `assets` y `summary`. |
| `prepare_media` | `assetIds`, `steps?` (`proxy`, `contact_sheet`, `transcribe`, `photo_enhance`), `language?`, `model?` | `queued` y `jobs`. |
| `get_contact_sheet` | `assetId` | Bloques MCP de texto y JPEG con fotogramas. |
| `record_media_analysis` | `assetId`, `analysis` sin `at` ni `by` | Recurso con análisis persistido. |
| `get_transcript` | `assetId`, `words?`, `language?`, `model?` | Transcripción y segmentos. Por defecto incluye `wordCount` en lugar de la lista de palabras. |

## Producción, revisión y trabajos

| Herramienta | Entrada | Salida |
| --- | --- | --- |
| `create_campaign` | `title`, `objective`, `sourceAssetIds?` | Campaña. |
| `create_content` | `campaignId`, `kind`, `title`, `concept?`, `platforms?`, `caption?`, `hashtags?` | Pieza. |
| `render_preview` | `contentId`, `plan`, `transcriptModel?` | Trabajo y `revision: { id, number }`. |
| `get_content` | `contentId` | Pieza y revisiones con entregas, QA y feedback. |
| `list_contents` | `campaignId?` | Campañas y resumen de piezas con su estado y revisiones. |
| `request_changes` | `contentId`, `revisionId`, `feedback`, `learnRule?`, `ruleText?`, `ruleScope?` | Pieza con el estado actualizado y regla cuando procede. `learnRule` vale `true` por defecto. |
| `approve_revision` | `contentId`, `revisionId` | Pieza aprobada. |
| `render_final` | `contentId` | Trabajo de máster de la revisión aprobada. |
| `reopen_legacy_revision` | `contentId`, `revisionId` | Pieza devuelta a borrador para proponer otra vista previa. |
| `get_job_status` | `jobIds?` | `jobs` con estado, progreso, resultado y error cuando corresponda. |
| `wait_for_jobs` | `jobIds`, `seconds?` (1–50, por defecto 40) | `done` y `jobs`. |
| `retry_job` | `jobId` | Estado del trabajo reencolado, si admite reintento. |
| `check_hardware` | Vacía | Información de FFmpeg, encoders probados y disponibilidad de CUDA. |

## Calendario, informes, sitio web y panel

| Herramienta | Entrada | Salida |
| --- | --- | --- |
| `get_calendar` | Selector de negocio | Calendario local con versión. |
| `set_calendar` | `entries`, `expectedVersion` | Calendario guardado. |
| `write_report` | `name`, `markdown`, `kind?`, `periodStart?`, `periodEnd?`, `metrics?`, `recommendations?` | Informe con ID y ruta. |
| `list_reports` | Selector de negocio | `reports` con el historial. |
| `generate_website` | `outDir?`, `siteUrl?`, `themeVariant?`, `locale?`, `waitSeconds?` (0–50, por defecto 0) | Trabajo y, si el build termina dentro de la espera, detalles de salida. |
| `preview_website` | `port?` | `url`, `port`, `distDir` de la vista local. |
| `get_panel_snapshot` | `focusContentId?` | `setSnapshot`, `upsertContents`, `setRules` (cuando hay miniaturas de reglas) y `setWebsite` cuando procede. También prepara medios para empaquetar localmente. |

Las acciones `get_pending_decisions`, `ack_decisions` y `get_website_request` pertenecen al panel. El agente llama a las herramientas MCP adecuadas y comunica el resultado al panel. [Acciones y protocolo](../apps/deska-panel/README.md#acciones).
