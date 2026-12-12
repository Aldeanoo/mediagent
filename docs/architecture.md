# Arquitectura

El [esquema general](../README.md#arquitectura) muestra las dos colas. MCP opera sobre `Workspace` y ejecuta la cola local con `@mos/core`. La Web App usa la API y escucha cambios en Supabase Realtime. La CLI enlazada reclama trabajos de esa API y ejecuta `@mos/worker-local`. El panel habla con el agente mediante Panel Actions y reproduce medios de su propio paquete.

## Del inventario al máster

1. Autoriza una carpeta local y registra los originales por ruta y SHA-256. FFprobe obtiene los datos técnicos. Los proxies, hojas de contacto y transcripciones permiten seleccionar tomas sin editar los archivos de origen. El agente aporta análisis semántico y decide el montaje.
2. Crea una campaña y una pieza. Propón un `EditPlan` con cortes, audio, subtítulos, cierre y referencias a las reglas activas. La versión local fija los insumos de render, incluidas las versiones pertinentes de transcripción y los archivos auxiliares.
3. Renderiza la vista previa y presenta el MP4, el storyboard y la QA. En el recorrido vertical de la demo son 720 × 1280. El informe está vinculado al hash de la salida.
4. Si el usuario pide cambios, guarda la corrección en la versión actual y, cuando se solicite, una `StyleRule` en preferencias con el origen de la corrección. Guardar una corrección no cambia el estado de la pieza. Si ya había una corrección distinta, pasa a `previousFeedback`. Presenta un plan que aplique esa regla. Por defecto crea otra versión (`mode: "new"`). Con `mode: "replace"` rehace la versión actual, que conserva su plan y su vista previa hasta que el render nuevo termina bien. Una versión en uso o pendiente de uso no se rehace (error `version_in_use`): crea otra. La Web App usa `reviseContent` con el mismo `mode` tras guardar el feedback.
5. Cuando la persona elige una versión («Usar esta versión»), `use_revision` la pone en uso. Sirve cualquier versión cuya vista previa superó la QA, no solo la actual. Si la versión ya tiene su archivo en alta calidad verificado, pasa a `inUseRevisionId` en el acto. Si no, queda en `pendingUseRevisionId` («Preparando alta calidad») y se encola un trabajo `render_final` que la renderiza desde los originales con sus insumos fijados. La versión en uso no cambia hasta que ese render supera la QA. Si falla, la versión sigue pendiente y volver a elegirla reintenta el render («Reintentar alta calidad»).
6. Un vídeo ya editado también puede ser la versión siguiente («Subir vídeo»). Las reglas viven en [`version-upload.ts`](../packages/schemas/src/version-upload.ts) y las comparten el núcleo local, la API, la Web App y el panel. El archivo se comprueba antes de crear nada: se rechaza si no es vertical 9:16, no tiene pista de vídeo, está dañado, mide menos de 720 × 1280 o supera 500 MiB. Después, un trabajo `import_version` lo decodifica entero, crea la vista previa de 720p y, solo si no es H.264 SDR en un contenedor MP4 o MOV (HEVC, HDR u otro códec o contenedor), lo convierte una vez a H.264 SDR BT.709 con su resolución nativa y un tope de bitrate que lo deja por debajo de 500 MiB y dentro del nivel H.264 de su imagen (si ni así cabe, se rechaza con `too_large_converted`). Un H.264 SDR en QuickTime (MOV), con audio que no es AAC o con pistas extra se reempaqueta en MP4 sin recodificar la imagen (el audio pasa a AAC solo si no lo era); si el resultado supera 500 MiB, también se rechaza con `too_large_converted`. Si no, publica el archivo tal cual. La pieza está en `rendering` mientras dura el trabajo. Si termina bien, aparece la versión n+1 con `origin: "upload"`, su archivo final, su vista previa y sus avisos (sin audio, duración fuera de 3–90 s, cadencia poco habitual, tamaño mayor de 1080 × 1920 sin ser 4K, audio convertido a AAC y el aviso de conversión o de reempaquetado). Si falla, no queda versión. El original no se toca. Por MCP, el vídeo debe estar en una carpeta autorizada y se copia a la carpeta de la versión dentro de `workspaces/<slug>/`. Desde la Web App, la API rechaza los vídeos por encima de `MOS_STORAGE_MAX_OBJECT_MB` (50 MB por defecto) antes de firmar la subida. El límite también se aplica al archivo procesado. Si cabe, se sube al bucket privado y lo procesa el worker de un equipo enlazado: la API no transcodifica. La API borra el objeto subido cuando se rechaza al confirmarlo, cuando su trabajo falla para siempre y cuando la versión publica una copia convertida o reempaquetada; si el borrado falla, lo registra y sigue.

Una versión subida no tiene plan. No pasa a estar en uso sola, pero «Usar esta versión» la pone en uso al momento porque su archivo final ya existe. No se rehace (`uploaded_version`). «Crear otra versión» parte del plan de la última versión generada (`planBase`). Si la pieza solo tiene vídeos subidos, se rechaza con `no_generated_version` y solo cabe subir otro vídeo.

Cada versión nueva obtiene otro `rev_…` y el número siguiente dentro de la pieza. Los planes, los insumos y los archivos revisados de las demás versiones se conservan. Una pieza tiene como mucho una versión en uso. Ninguna versión se marca como aprobada, final o con cambios pedidos.

El estado de la pieza (`ContentStatus`) describe solo su versión actual: `draft` («Borrador», sin vista previa verificada), `rendering` («Generando», su vista previa está en cola o en curso) y `ready` («Lista», su vista previa superó la QA). El render en alta calidad no cambia el estado. La versión en uso es un dato aparte: la web, el calendario, las analíticas y las entregas del panel leen `inUseRevisionId`, nunca la versión actual ni el estado. Una entrada `confirmed` del calendario exige que la pieza tenga una versión en uso.

Los registros guardados antes de este modelo se normalizan al leerlos en [`legacy.ts`](../packages/schemas/src/legacy.ts): `approvedRevisionId` pasa a `inUseRevisionId` y los estados antiguos de la pieza pasan a `draft` o `ready`. Una versión antigua sin insumos fijados ni archivo en alta calidad no se puede usar. En ese caso, crea otra versión.

## Trabajos

El estado del trabajo y el de la pieza se guardan por separado. Estas son las transiciones de [`JOB_TRANSITIONS`](../packages/schemas/src/jobs.ts).

| Estado | Siguientes estados permitidos |
| --- | --- |
| `queued` | `analyzing`, `processing`, `failed`, `cancelled` |
| `analyzing` | `processing`, `completed`, `failed`, `cancelled` |
| `processing` | `completed`, `failed`, `cancelled`, `queued` |
| `completed` | Terminal |
| `failed` | `queued` |
| `cancelled` | Terminal |

Un trabajo de vista previa correcto termina en `completed` y deja la pieza en `ready`. Si falla o se cancela, la pieza sale de `rendering` según la vista previa que conserve su versión actual, también al recuperar la cola tras un reinicio. Los estados antiguos `review` y `approved` se leen como `completed`. Sigue el `jobId` en MCP o HTTP. En la cola de la API, el dispositivo reclama una concesión temporal y envía heartbeats. La API valida el número de intento antes de aceptar progreso o resultados. Si se agotan los intentos de un render en alta calidad y se vuelve a elegir la versión, puede generarse un nuevo `jobId`. El historial conserva el fallo.

## Local-first y conflictos

- Los ID de `newId` identifican la misma entidad en JSON, API y panel. Las escrituras sensibles a concurrencia usan la versión leída. Un conflicto HTTP individual devuelve 409 y el registro actual cuando está disponible.
- El adaptador de la CLI guarda la base remota por entidad. Descarga primero los cambios con cursor y compara la base con las ediciones pendientes. El push envía `expectedVersion` por registro y devuelve `applied` y `conflicts`.
- Las dos copias se conservan si hay conflicto. `sync` sale con código 2. El operador selecciona `local` o `remote` con la versión remota que revisó. Otra edición posterior puede causar un conflicto nuevo.
- Los originales autorizados, las rutas de fuentes y las transcripciones locales se conservan en su equipo. Los metadatos sincronizados pueden referenciar objetos privados. Un entregable que solo existe en el equipo se muestra como «Solo local».

## Capacidades integradas en v5

- **Ingesta de contenido sin doble subida**: el flujo «Subir contenido» permite subir desde navegador (PUT firmado o TUS), previsualizar e indexar una carpeta directamente en un equipo vinculado (`import_path`) o crear una pieza nueva.
- **Capacidades de hardware del equipo**: la CLI y el trabajador local reutilizan `detectHardware` de `@mos/media-engine` para reportar GPU/NVENC, versión de FFmpeg y disponibilidad de Whisper en `linkComplete` y en las consultas `workerClaim`. La API las almacena en `devices.capabilities` y la web las muestra en **Configuración → Dispositivos**.
- **Analíticas sin OAuth de plataformas**: importación CSV/XLSX con vista previa, extensión MV3 (`@mos/browser-extension`) emparejada contra `/v1/extension/{pair,config}` e ingesta `/v1/businesses/:id/analytics/ingest`, respaldo público opcional (`analytics_public_sync`) y tráfico web con Umami.
- **Asistente lateral (`Ctrl+J`)**: drawer integrado en `/app` con streaming AI SDK sobre `POST /v1/chat`, clave MiniMax exclusivamente en servidor, propuestas firmadas y cuotas por IP/usuario.

[Modelo de datos](data-model.md) · [API, archivos y sincronización](../apps/api/README.md#sincronización-y-archivos).
