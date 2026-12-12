# Herramientas MCP

Registra [`.mcp.json`](../.mcp.json) en tu cliente stdio desde la raíz. El comando de esa configuración es `pnpm --silent --filter @mos/mcp start`. El proceso mantiene stdout para MCP. Si tu cliente de Windows no puede iniciar `pnpm` directamente, usa `cmd.exe` como comando y `["/d", "/c", "pnpm --silent --filter @mos/mcp start"]` como argumentos. Prueba `list_businesses` y luego `get_business` con `{"business":"fuoco-lento"}`.

La notación `?` indica un campo opcional. Salvo `list_businesses`, `create_business` y `check_hardware`, todas las herramientas aceptan `business?`, un slug o ID. Si se omite, se usa `MOS_DEFAULT_BUSINESS` o el único negocio local. Las respuestas JSON tienen `structuredContent`. Los fallos devuelven `isError` y un mensaje con `error.code` y `error.message`. [Registro y esquemas de entrada](../packages/mcp/src/server.ts).

## Negocio e inventario

| Herramienta | Entrada | Salida |
| --- | --- | --- |
| `list_businesses` | Vacía | `businesses` con ID, slug, nombre e indicador de ejemplo. |
| `get_business` | Selector de negocio | Negocio, marca, preferencias, reglas activas (con `attachments[]`, `localPath` y `absolutePath` para inspección visual), estrategia, resumen de inventario y contexto Markdown. |
| `create_business` | `business`, `brand?`, `preferences?`, `rules?`, `strategy?` | Negocio, marca y preferencias iniciales. |
| `update_business` | `business_patch?`, `brand_patch?`, `editing_patch?`, `social_links?`, `strategy?` | Negocio, marca y preferencias actualizados. |
| `add_rule` | `text`, `scope?`, `source?` (`manual` u `onboarding`), `attachments?` (`[{ sourcePath, kind?, caption? }]`) | Regla persistida con copias locales en `rules/attachments/` cuando se incluyen imágenes. |
| `set_rule_active` | `ruleId`, `active` | Regla actualizada. |
| `preview_source_folder` | `path`, `recursive?`, `limit?` | Nombres, tamaños, duraciones, total y huella de la selección. No registra la carpeta. |
| `add_source_folder` | `path`, `label?` | Fuente autorizada, total de archivos y muestra de nombres. |
| `import_media` | `path` o `folder`, `files?`, `recursive?`, `manifest?` | Trabajo de importación y cantidad encontrada. Al terminar devuelve los IDs del inventario. |
| `list_media` | `kind?`, `analyzed?`, `minDurationSec?`, `limit?` | `count`, `assets` y `summary`. |
| `prepare_media` | `assetIds`, `steps?` (`proxy`, `contact_sheet`, `transcribe`, `photo_enhance`), `language?`, `model?` | `queued` y `jobs`. |
| `get_contact_sheet` | `assetId` | Bloques MCP de texto y JPEG con fotogramas. |
| `record_media_analysis` | `assetId`, `analysis` sin `at` ni `by` | Recurso con análisis persistido. |
| `get_transcript` | `assetId`, `words?`, `language?`, `model?` | Transcripción y segmentos. Por defecto incluye `wordCount` en lugar de la lista de palabras. |

En Deska prioriza una ruta local del equipo que tiene los originales. Conserva la ruta y la opción de subcarpetas que indicó el usuario. Cuando el panel solicite una vista previa, llama a `preview_source_folder` y entrega el resultado sin registrar la fuente. Después de la confirmación, llama a `add_source_folder` y a `import_media` con la misma ruta, la opción de subcarpetas y la huella de la vista previa en `manifest`. Una huella distinta requiere otra vista previa.

El MCP y el worker usan la misma comprobación local. Aceptan rutas absolutas existentes a carpetas autorizadas y descartan enlaces, rutas del sistema y rutas de dispositivo o de red en Windows. Configura `MOS_IMPORT_ROOTS` en el equipo que lee los archivos para sustituir las raíces permitidas por defecto. Separa las rutas con `;` en Windows y `:` en macOS o Linux. Las raíces protegidas siempre quedan excluidas. La vista previa admite hasta 500 medios.

## Referencias de estilo

| Herramienta | Entrada | Salida |
| --- | --- | --- |
| `add_style_reference` | `filePath?`, `url?`, `userBrief`, `transcriptModel?`. Elige una fuente. | `referenceId` y `jobId` con estado. |
| `get_style_reference` | `referenceId` | Estado, brief, métricas resumidas, tabla de planos, beats, JPG y hoja de contacto con rutas absolutas locales si están disponibles, análisis visual y perfil. |
| `record_style_analysis` | `referenceId`, `visual`, `name?`, `expectedVersion?` | ID, estado, versión, análisis visual y perfil resultante. |
| `update_style_profile` | `styleReferenceId` o `styleId`, `profile`, `expectedVersion` | Registro actualizado. |
| `save_business_style` | `name`, `referenceId?`, `profile?`. Requiere referencia lista o perfil. | `BusinessStyle`. |
| `list_styles` | Selector de negocio | `{styles,references}` con perfiles y resumen de referencias. |
| `apply_style_to_content` | `contentId`, `styleId?`, `styleReferenceId?`. Sin IDs de estilo retira la asociación. | `ContentItem`. |
| `delete_style_reference` | `referenceId` | `{deleted:true,job?}`. |

`create_content` también acepta ambos selectores opcionales (uno por pieza). `get_content.style` ofrece el perfil de la pieza. Para una referencia directa incluye el brief, la duración y los segundos de pulso cuando están disponibles. La alineación se decide con los tiempos de la pista elegida para la pieza. En `get_business`, consulta `preferences.styles` y `styleReferences`. `get_panel_snapshot.styleSummary` contiene `stylesCount` y `contents[]` con `{contentId,styleName}`. El protocolo actual de acciones del panel conserva su contrato mientras se integra la interfaz.

Las referencias del equipo viven en su espacio local. Para abrir las creadas vía API, activa `MOS_STYLE_USE_LINKED_DEVICE=1` en el MCP del equipo que las analizó. La herramienta usa la configuración de su CLI ya vinculada al mismo negocio. Ese equipo debe inspeccionar **todos** los fotogramas antes de registrar el análisis visual. [Skill](../skills/style-reference/SKILL.md) · [API](api.md#referencias-de-estilo)

## Producción, versiones y trabajos

| Herramienta | Entrada | Salida |
| --- | --- | --- |
| `create_campaign` | `title`, `objective`, `sourceAssetIds?` | Campaña. |
| `create_content` | `campaignId`, `kind`, `title`, `concept?`, `platforms?`, `caption?`, `hashtags?` | Pieza. |
| `render_preview` | `contentId`, `plan`, `mode?` (`new` por defecto o `replace`), `transcriptModel?` | Trabajo y `revision: { id, number }`. `new` crea otra versión. `replace` rehace la actual, que conserva su plan y su vista previa hasta que el render termina bien. Una versión en uso o pendiente de uso no se rehace (`version_in_use`). Una versión subida tampoco (`uploaded_version`). Si la versión actual es un vídeo subido, el plan parte de `planBaseRevisionId`. Si no hay ninguna versión generada, devuelve `no_generated_version`. |
| `upload_version` | `contentId`, `path` (ruta absoluta del MP4 o MOV en este equipo) | Trabajo `import_version` y `warnings`. Sube un vídeo terminado como la versión siguiente. La carpeta del vídeo debe estar autorizada con `add_source_folder`. El original se copia al espacio de trabajo y no se toca. Un vídeo que no se puede usar se rechaza al momento con `upload_rejected` y sin crear nada. La versión aparece con `origin: "upload"` cuando el trabajo termina. No pasa a estar en uso sola. [Reglas de la subida](architecture.md#del-inventario-al-máster). |
| `get_content` | `contentId` | Pieza y versiones con entregas, QA y feedback. `origin: "upload"` marca un vídeo subido, sin plan, con `upload` (archivo, conversión y avisos). `inUseRevisionId` es la versión en uso y `pendingUseRevisionId` la elegida que espera su alta calidad. `planBaseRevisionId` es la versión de cuyo plan parte otra versión, y `planBaseBlocker` explica por qué no hay ninguna. |
| `list_contents` | `campaignId?` | Campañas y resumen de piezas con su estado, versión actual, versión en uso y versión pendiente de uso. |
| `request_changes` | `contentId`, `revisionId`, `feedback`, `learnRule?`, `ruleText?`, `ruleScope?` | Pieza y regla cuando procede. Guarda la corrección en la versión actual, también si está en uso, sin cambiar el estado de la pieza. `learnRule` vale `true` por defecto. |
| `use_revision` | `contentId`, `revisionId` | `content` y, si falta el archivo en alta calidad, `job` con su render desde los originales. Sirve cualquier versión con vista previa verificada. Con la alta calidad lista queda en uso al momento, como una versión subida. Sin ella espera en `pendingUseRevisionId` y sustituye a la versión en uso cuando el trabajo termina bien. Si el trabajo falla, vuelve a llamar a la herramienta. |
| `get_job_status` | `jobIds?` | `jobs` con estado, progreso, resultado y error cuando corresponda. |
| `wait_for_jobs` | `jobIds`, `seconds?` (1–50, por defecto 40) | `done` y `jobs`. |
| `retry_job` | `jobId` | Estado del trabajo reencolado, si admite reintento. |
| `check_hardware` | Vacía | Información de FFmpeg, encoders probados y disponibilidad de CUDA. |

## Calendario, informes, sitio web y panel

| Herramienta | Entrada | Salida |
| --- | --- | --- |
| `get_calendar` | Selector de negocio | Calendario local con versión. |
| `set_calendar` | `entries`, `expectedVersion` | Calendario guardado. Una entrada `confirmed` exige que la pieza tenga una versión en uso. |
| `write_report` | `name`, `markdown`, `kind?`, `periodStart?`, `periodEnd?`, `metrics?`, `recommendations?` | Informe con ID y ruta. |
| `list_reports` | Selector de negocio | `reports` con el historial. |
| `generate_website` | `outDir?`, `siteUrl?`, `themeVariant?`, `locale?`, `umami?`, `waitSeconds?` (0–50, por defecto 0) | Trabajo y, si el build termina dentro de la espera, detalles de salida. |
| `preview_website` | `port?` | `url`, `port`, `distDir` de la vista local. |
| `get_panel_snapshot` | `focusContentId?` | `setSnapshot`, `upsertContents`, `setIntakeCatalog`, `setRules` y `setWebsite` cuando proceda. Cada ficha con versión pendiente lleva `highQuality`: `preparing` mientras su alta calidad puede terminar y `failed` cuando solo la persona puede reintentarla. También prepara medios para empaquetar localmente. |

Las acciones `get_pending_decisions`, `ack_decisions` y `get_website_request` pertenecen al panel. El agente llama a las herramientas MCP adecuadas y comunica el resultado al panel. [Acciones y protocolo](../apps/deska-panel/README.md#acciones).
