# API HTTP

Hono escucha en `http://127.0.0.1:8787` por defecto. Los contratos de solicitud y respuesta están en [`API_ROUTES`](../packages/schemas/src/api.ts). El enrutado, las validaciones adicionales y los códigos HTTP están en [`app.ts`](../apps/api/src/app.ts).

| Autenticación | Requisito |
| --- | --- |
| Pública | Sin Bearer. |
| Código de enlace | Sin Bearer. El cuerpo lleva el código vigente de un solo uso. |
| Usuario | `Authorization: Bearer <JWT de Supabase>`. El acceso al negocio requiere membresía donde corresponda. |
| Dispositivo | `Authorization: Bearer <token del dispositivo>` vigente y limitado a su negocio. |
| Ámbito | Usuario o dispositivo con acceso al negocio del recurso. |
| Intento | Dispositivo que reclamó el trabajo y encabezado `X-Job-Attempt` con el número del intento vigente. |
| Ámbito / intento | La subida de un ZIP de Website Studio o un entregable asociado a un intento requiere concesión activa. Las demás subidas usan el alcance del negocio. |
| Ámbito / usuario | Los trabajos locales usan el alcance del negocio. El cómputo remoto implementado requiere cuenta de usuario. |

## Referencias de estilo

Prefijo común `/v1/businesses/:businessId`. Las rutas de esta tabla requieren ámbito de negocio. Los identificadores son `ref_…` y `sty_…`. El contenido admite uno de los dos campos de estilo por pieza. Las respuestas de trabajos devuelven `{jobId,status}`.

| Método y sufijo | Cuerpo | Respuesta |
| --- | --- | --- |
| `POST /style-references` | `{url,userBrief}` | 202, `{reference,job}` |
| `POST /style-references/upload` | `{fileName,mime,sizeBytes,userBrief}` | 201, `{uploadId,objectKey,uploadUrl,expiresAt}` |
| `POST /style-references/complete` | `{uploadId,sha256}` | 202, `{reference,job}` |
| `GET /style-references` | — | `StyleReference[]` |
| `GET /style-references/:referenceId` | — | `StyleReference` |
| `PATCH /style-references/:referenceId` | `{profile,expectedVersion}` | `StyleReference` |
| `POST /style-references/:referenceId/visual` | `{visual,name?,expectedVersion}` | `StyleReference` en estado `ready` |
| `DELETE /style-references/:referenceId` | — | `{deleted:true,job?}` |
| `GET /styles` | — | `BusinessStyle[]` |
| `POST /styles` | `{name,profile?,referenceId?}` | 201, `BusinessStyle`. Requiere perfil o referencia lista. |
| `GET /styles/:styleId` | — | `BusinessStyle` |
| `PATCH /styles/:styleId` | `{name?,profile?,expectedVersion}` | `BusinessStyle` |
| `DELETE /styles/:styleId` | — | `{deleted:true}` |
| `POST /contents/:contentId/style` | `{styleId?}` o `{styleReferenceId?}`. `{}` retira el estilo. | `ContentItem` |

Para la subida, haz PUT con el MIME indicado a `uploadUrl` y después confirma con el SHA-256 hexadecimal del archivo. Valida 50 MiB antes del PUT. La reserva responde 413 con `reference_local_only` cuando debe usarse la vía MCP. La confirmación es idempotente para los mismos bytes. Los cambios con una versión anterior responden 409. Un ID ajeno responde 404. La referencia web usa un objeto privado separado del inventario.

Consulta el trabajo con `GET /v1/jobs/:jobId`. Los estados de referencia son `pending`, `downloading`, `analysing`, `awaiting_visual`, `ready` y `failed`. Al completar el análisis determinista, presenta el estado `awaiting_visual` hasta que el agente inspeccione las imágenes. Los campos `keyframes[].path` y `contactSheetPath` son rutas locales relativas. El navegador no solicita esas rutas como URLs. El endpoint de origen `GET /v1/jobs/:jobId/reference/source` exige dispositivo e intento vigentes y se usa solo para la tarea asignada.

`createPiece` acepta `styleId?` o `styleReferenceId?`. `getContent` incluye el objeto `style?` con el perfil aplicable y `getBusiness.preferences.styles?` incluye los estilos guardados. Las versiones ya generadas conservan el perfil de su plan. Una referencia directa proporciona `style.userBrief`, `referenceDurationSec` y `referenceBeatTimesSec` cuando están disponibles. El perfil reutilizable conserva su rango de BPM y su preferencia `cutOnBeat`. [Esquemas de estilos](../packages/schemas/src/style-reference.ts) · [Herramientas MCP](mcp-tools.md#referencias-de-estilo)

## Rutas del contrato

| Operación | Método | Ruta | Auth | Propósito |
| --- | --- | --- | --- | --- |
| `health` | `GET` | `/v1/health` | Pública | Comprueba que el servidor responde. |
| `listBusinesses` | `GET` | `/v1/businesses` | Ámbito | Lista negocios accesibles. |
| `createBusiness` | `POST` | `/v1/businesses` | Usuario | Crea un negocio, marca y preferencias. Acepta el ID del espacio local. |
| `getBusiness` | `GET` | `/v1/businesses/:businessId` | Ámbito | Lee perfil, marca y preferencias. |
| `searchBusiness` | `GET` | `/v1/businesses/:businessId/search` | Ámbito | Búsqueda difusa tolerante a acentos sobre contenido, revisiones, reglas, inventario, campañas, calendario, redes sociales y enlaces a analíticas y a la configuración de Umami (`?q=&limit=`). |
| `updateBusiness` | `PATCH` | `/v1/businesses/:businessId` | Ámbito | Edita el perfil con versión esperada. |
| `updateBrand` | `PATCH` | `/v1/businesses/:businessId/brand` | Ámbito | Edita la marca. |
| `updatePreferences` | `PUT` | `/v1/businesses/:businessId/preferences` | Ámbito | Sustituye preferencias con control de versión. |
| `buildWebsite` | `POST` | `/v1/businesses/:businessId/website/build` | Ámbito | Encola el sitio Astro. Admite `Idempotency-Key`. |
| `latestWebsiteBuild` | `GET` | `/v1/businesses/:businessId/website/build` | Ámbito | Lee estado y resultado del último build. |
| `analyticsReport` | `GET` | `/v1/businesses/:businessId/analytics` | Ámbito | Agrega métricas, fuentes y el estado de Umami. |
| `socialAnalytics` | `GET` | `/v1/businesses/:businessId/analytics/social` | Ámbito | Instantáneas diarias, comparativa por periodo, integraciones y top publicaciones enlazadas a Content Studio. |
| `webAnalytics` | `GET` | `/v1/businesses/:businessId/analytics/web` | Ámbito | Estadísticas detalladas de Umami (visitantes, visitas, páginas vistas, rebote, duración, páginas top, referentes, países y dispositivos). |
| `importAnalyticsCsv` | `POST` | `/v1/businesses/:businessId/analytics/import-csv` | Ámbito | Importa y normaliza exportaciones CSV nativas de Meta Business Suite, TikTok Studio y YouTube Studio. |
| `importAnalyticsFiles` | `POST` | `/v1/businesses/:businessId/analytics/import` | Ámbito | Revisa CSV/XLSX y devuelve filas, publicaciones, periodo y avisos. Reenvía los archivos con `confirm: true` para guardar. |
| `ingestAnalytics` | `POST` | `/v1/businesses/:businessId/analytics/ingest` | Extensión | Recibe `AnalyticsIngestBatch` y responde con `accepted`, `snapshotIds` y `warnings`. |
| `refreshPublicAnalytics` | `POST` | `/v1/businesses/:businessId/analytics/public-sync` | Ámbito | Encola el respaldo en el trabajador local si procede. |
| `extensionLinkStart` | `POST` | `/v1/businesses/:businessId/extension/link` | Usuario | Genera un código de un uso válido durante 10 minutos. |
| `extensionPair` | `POST` | `/v1/extension/pair` | Código | Canjea `{ code }` por `{ token, apiBaseUrl }`. |
| `extensionConfig` | `GET` | `/v1/extension/config` | Extensión | Devuelve `{ businesses, schedule: { dailyAtLocal }, apiVersion: 1 }`. |
| `listIntegrations` | `GET` | `/v1/businesses/:businessId/integrations` | Ámbito | Lista el estado de conexión de redes y Umami (sin exponer secretos). |
| `disconnectIntegration` | `DELETE` | `/v1/businesses/:businessId/integrations/:provider` | Ámbito | Desconecta una integración y elimina sus tokens de servidor. |
| `saveUmamiConfig` | `PUT` | `/v1/businesses/:businessId/website/umami` | Ámbito | Configura Umami Cloud o autoalojado, crea el sitio si se pide, guarda credenciales en servidor y encola recompilación Astro. |
| `confirmManualPreparation` | `POST` | `/v1/businesses/:businessId/analytics/manual-preparation` | Usuario | Registra un comprobante de publicación preparada. |
| `websiteZipUrl` | `GET` | `/v1/businesses/:businessId/website/builds/:jobId/zip-url` | Ámbito | Firma el ZIP del build solicitado. |
| `computeCapabilities` | `GET` | `/v1/businesses/:businessId/compute/capabilities` | Ámbito | Consulta disponibilidad y tipos por destino. |
| `addRule` | `POST` | `/v1/businesses/:businessId/rules` | Ámbito | Añade una regla a preferencias (admite `attachments[]` opcional). |
| `setRuleActive` | `PATCH` | `/v1/businesses/:businessId/rules/:ruleId` | Ámbito | Activa o desactiva una regla. |
| `requestRuleAttachmentUpload` | `POST` | `/v1/businesses/:businessId/rules/:ruleId/attachments/upload` | Ámbito | Reserva subida firmada (JPG/PNG/WebP/HEIC, máx. 10 MB) para una imagen adjunta a una regla. |
| `completeRuleAttachmentUpload` | `POST` | `/v1/businesses/:businessId/rules/:ruleId/attachments/complete` | Ámbito | Valida magic bytes, tamaño y dimensiones tras el PUT firmado y confirma el adjunto en la regla. |
| `updateRuleAttachment` | `PATCH` | `/v1/businesses/:businessId/rules/:ruleId/attachments/:attachmentId` | Ámbito | Actualiza clasificación (`do`/`dont`/`reference`) o pie de foto de una imagen adjunta. |
| `deleteRuleAttachment` | `DELETE` | `/v1/businesses/:businessId/rules/:ruleId/attachments/:attachmentId` | Ámbito | Elimina una imagen adjunta de la regla y devuelve la regla actualizada. |
| `ruleAttachmentUrl` | `GET` | `/v1/businesses/:businessId/rules/:ruleId/attachments/:attachmentId/url` | Ámbito | Firma temporalmente la imagen adjunta o devuelve `{ location: "local" }`. |
| `listAssets` | `GET` | `/v1/businesses/:businessId/assets` | Ámbito | Lista el inventario. |
| `requestUpload` | `POST` | `/v1/businesses/:businessId/uploads` | Ámbito / intento | Reserva la subida. Admite `kind` e `id` según el recurso. |
| `completeAssetUpload` | `POST` | `/v1/businesses/:businessId/uploads/complete` | Ámbito | Verifica la subida y registra un recurso remoto. |
| `listCampaigns` | `GET` | `/v1/businesses/:businessId/campaigns` | Ámbito | Lista campañas. |
| `createCampaign` | `POST` | `/v1/businesses/:businessId/campaigns` | Ámbito | Crea una campaña (`title`, `objective`) en estado `planning`; devuelve la campaña (201). |
| `getCampaign` | `GET` | `/v1/campaigns/:campaignId` | Ámbito | Devuelve campaña y piezas. |
| `getContent` | `GET` | `/v1/contents/:contentId` | Ámbito | Devuelve la pieza y todas sus versiones. |
| `reviseContent` | `POST` | `/v1/contents/:contentId/revise` | Usuario | Valida o prepara el plan siguiente y encola su vista previa. `mode: "new"` (por defecto) crea otra versión. `mode: "replace"` rehace la actual y devuelve `409 version_in_use` si está en uso o pendiente de uso. |
| `sendFeedback` | `POST` | `/v1/contents/:contentId/feedback` | Ámbito | Guarda la corrección en la versión actual y, si se solicita, una regla. No cambia el estado de la pieza. |
| `useRevision` | `POST` | `/v1/contents/:contentId/use` | Ámbito | Recibe `{ revisionId }` de una versión con vista previa y QA válidas y devuelve `{ content, job? }`. Con el archivo en alta calidad verificado, la versión queda en uso. Sin él, queda en `pendingUseRevisionId` y `job` sigue su render en alta calidad. |
| `requestVersionUpload` | `POST` | `/v1/contents/:contentId/version-upload` | Usuario | Reserva el PUT de un vídeo MP4 o MOV que será la siguiente versión. Devuelve `422 upload_rejected` si supera el límite de almacenamiento (50 MB por defecto), `415 unsupported_media` si no es un vídeo y `409 content_rendering` mientras la pieza se procesa. |
| `completeVersionUpload` | `POST` | `/v1/contents/:contentId/version-upload/complete` | Usuario | Recibe `{ objectKey }`, comprueba tamaño, SHA-256 y ffprobe, y devuelve `202 { job, warnings }`. Rechaza con `422 upload_rejected` (`details.blockers`) un vídeo horizontal, sin pista de vídeo, dañado o menor de 720×1280, sin crear versión ni trabajo. Solo acepta la clave que `requestVersionUpload` reservó para esa pieza (si no, `404`). La caducidad de la reserva limita el PUT: después solo confirma un objeto completo (del tamaño reservado); si no lo está, responde `410 upload_expired` y borra lo subido. Si ffprobe no termina a tiempo (`MOS_PROBE_TIMEOUT_MS`, 60 s por defecto) responde `503 probe_timeout` y conserva el objeto para reintentar. Repetirla devuelve el mismo trabajo. |
| `deliverableUrl` | `GET` | `/v1/deliverables/:deliverableId/url` | Ámbito | Firma un entregable o informa que está en local. |
| `assetPosterUrl` | `GET` | `/v1/assets/:assetId/poster-url` | Ámbito | Firma el póster de inventario. |
| `revisionImageUrl` | `GET` | `/v1/revisions/:revisionId/image-url` | Ámbito | Firma el póster o un fotograma del storyboard. |
| `getCalendar` | `GET` | `/v1/businesses/:businessId/calendar` | Ámbito | Lee el calendario. |
| `listJobs` | `GET` | `/v1/jobs` | Ámbito | Lista trabajos. Admite `businessId`. |
| `getJob` | `GET` | `/v1/jobs/:jobId` | Ámbito | Consulta estado, progreso y resultado. |
| `createJob` | `POST` | `/v1/jobs` | Ámbito / usuario | Encola un trabajo del tipo y destino admitidos. |
| `previewPath` | `POST` | `/v1/businesses/:businessId/intake/preview` | Ámbito | Encola la inspección de una ruta en el dispositivo seleccionado. |
| `importPath` | `POST` | `/v1/businesses/:businessId/intake/import` | Ámbito | Confirma una vista previa y encola la indexación en el mismo dispositivo. |
| `saveBrowserBatch` | `POST` | `/v1/businesses/:businessId/intake/browser` | Ámbito | Registra un lote de originales ya verificados en Storage. |
| `createPiece` | `POST` | `/v1/businesses/:businessId/intake/pieces` | Ámbito | Crea una pieza en su campaña y devuelve el trabajo de previsualización. |
| `workerClaim` | `POST` | `/v1/worker/claim` | Dispositivo | Reclama un trabajo, actualiza `lastSeenAt` y persiste `capabilities` opcionales del equipo; devuelve concesión o `job: null`. |
| `workerAssetSource` | `GET` | `/v1/jobs/:jobId/assets/:assetId/source` | Intento | Obtiene metadatos y URL del original remoto requerido. |
| `workerVersionSource` | `GET` | `/v1/jobs/:jobId/version-source` | Intento | Firma la descarga del vídeo subido que procesa un trabajo `import_version`. |
| `jobProgress` | `POST` | `/v1/jobs/:jobId/progress` | Intento | Actualiza progreso y renueva la concesión. |
| `jobComplete` | `POST` | `/v1/jobs/:jobId/complete` | Intento | Confirma el resultado del intento. |
| `jobFail` | `POST` | `/v1/jobs/:jobId/fail` | Intento | Registra el fallo y decide si vuelve a la cola. |
| `listNotifications` | `GET` | `/v1/notifications` | Ámbito | Lista notificaciones. Admite `businessId`. |
| `markNotificationRead` | `PATCH` | `/v1/notifications/:notificationId/read` | Ámbito | Marca una notificación como leída. |
| `listDevices` | `GET` | `/v1/businesses/:businessId/devices` | Usuario | Lista dispositivos enlazados con su estado y `capabilities` reportadas (GPU/NVENC, FFmpeg, Whisper). |
| `revokeDevice` | `POST` | `/v1/devices/:deviceId/revoke` | Usuario | Revoca un dispositivo y vence su concesión. |
| `linkStart` | `POST` | `/v1/link/start` | Usuario | Emite un código temporal de un solo uso. |
| `linkComplete` | `POST` | `/v1/link/complete` | Código de enlace | Canjea el código por credenciales de dispositivo y guarda `capabilities` opcionales. |
| `syncPull` | `GET` | `/v1/sync/pull` | Ámbito | Descarga cambios paginados. Admite `businessId`, `since`, `limit` y `page`. |
| `syncPush` | `POST` | `/v1/sync/push` | Ámbito | Aplica cambios por versión y devuelve conflictos. Rechaza solo esa pieza si su versión en uso o pendiente no es suya o no tiene un archivo con QA válida (también si esa versión llega en conflicto), y solo el calendario si tiene una fecha `confirmed` de una pieza sin versión en uso. El resto del envío se aplica; el cambio rechazado vuelve en `conflicts` con `reason` (`code`, `message`) y sigue pendiente. |
| `chat` | `POST` | `/v1/chat` | Demo pública o ámbito | Devuelve un stream de AI SDK para Fuoco Lento o el negocio activo. |
| Estado de chat | `GET` | `/v1/chat/status` | Pública | Devuelve `available`, `label` y `maxInputChars`. |
| Confirmación de chat | `POST` | `/v1/chat/confirm` | Demo pública o ámbito | Valida una propuesta firmada y devuelve su estado. |

## Comportamiento de las solicitudes

- `GET /v1/jobs/:jobId/compute/output` también está implementada en Hono. Devuelve una URL firmada del resultado remoto disponible. [Contrato del proveedor](requests/compute.md).
- Las respuestas de error usan `{ error: { code, message, details? } }`. Para `409 version_conflict`, consulta `error.details.current` si la operación lo devuelve.
- Un trabajo encolado devuelve `{ jobId, status }`. Sigue ese ID. Si el render en alta calidad agotó sus intentos, volver a usar la versión puede devolver un ID nuevo. `createJob` no acepta `render_final`: la alta calidad se encola con `useRevision`.
- `requestUpload` devuelve un ticket. Para originales de inventario, completa el PUT firmado y llama después a `completeAssetUpload`. Las lecturas de medios devuelven URL temporal o `{ location: "local" }`.
- Subir un vídeo como versión usa `requestVersionUpload`, el PUT firmado y `completeVersionUpload`. La pieza queda en `rendering` mientras un dispositivo enlazado ejecuta `import_version`: decodifica el vídeo entero, lo convierte a H.264 SDR BT.709 solo si es HEVC, HDR u otro formato y crea la vista previa de 720p. Al terminar bien, la versión n+1 aparece con `origin: "upload"`, su archivo final y su vista previa a la vez. Si falla, la pieza se libera y no queda versión. El servidor no transcodifica. La API comprueba `MOS_STORAGE_MAX_OBJECT_MB` antes de firmar la subida y transmite el límite al worker para preparar el vídeo. `useRevision` pone una versión subida en uso al momento. `reviseContent` con `mode: "replace"` sobre ella devuelve `409 uploaded_version`; con `mode: "new"` parte del plan de la última versión generada o devuelve `409 no_generated_version` si no hay ninguna.
- `chat` recibe hasta 24 turnos `user` / `assistant` con `parts: [{ type: "text", text }]`. El último debe ser del usuario. Con `businessId` y autorización válida se comprueba la pertenencia al negocio. Sin `businessId` se usa el ejemplo público Fuoco Lento. Un identificador privado requiere autorización.
- El asistente entrega texto en streaming y propuestas como partes `data-proposal`. `get_business`, `list_contents`, `get_content`, `list_rules`, `get_calendar`, `list_assets`, `get_job_status` y `search` son herramientas de lectura. La búsqueda comparte implementación con la ruta existente. Si el usuario quiere usar una versión con QA válida, la herramienta `use_revision` emite una parte `data-review` que abre su ficha en Estudio para que decida allí. La herramienta solo consulta. El servidor incorpora el resumen de «Sobre Marketing OS» de la documentación del repo.
- La confirmación recibe `{ token, demo? }`. El token firmado vence en 15 minutos. El servidor valida sesión, negocio, versión y referencias antes de crear la regla, solicitar cambios en la versión o añadir la entrada de calendario. Una propuesta obsoleta devuelve `409`. En el ejemplo público devuelve `demo_confirmed` y la interfaz conserva esa decisión en el historial del navegador.
- Una solicitud aceptada consume cuota aunque se detenga desde el cliente. Al llegar al límite, el servidor devuelve `429` y el número de segundos restantes en `Retry-After`. Sin MiniMax, devuelve `503`. [Configuración del asistente](setup.md#asistente-minimax-y-prueba-abierta).
- Las credenciales de Umami (`apiKey`, `token`, `password`) se guardan exclusivamente en servidor (`analytics_integrations.secrets` o `analytics/integrations.secret.json`) y nunca se devuelven al navegador. Consulta [Proveedores de analíticas y Umami](analytics-providers.md).

[Arranque, enlace y secuencia de subida](../apps/api/README.md) · [Website Studio](website-studio.md).
