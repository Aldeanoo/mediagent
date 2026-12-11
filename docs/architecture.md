# Arquitectura

El [esquema general](../README.md#arquitectura) muestra las dos colas. MCP opera sobre `Workspace` y ejecuta la cola local con `@mos/core`. La Web App usa la API y escucha cambios en Supabase Realtime. La CLI enlazada reclama trabajos de esa API y ejecuta `@mos/worker-local`. El panel habla con el agente mediante Panel Actions y reproduce medios de su propio paquete.

## Del inventario al máster

1. Autoriza una carpeta local y registra los originales por ruta y SHA-256. FFprobe obtiene los datos técnicos. Los proxies, hojas de contacto y transcripciones permiten seleccionar tomas sin editar los archivos de origen. El agente aporta análisis semántico y decide el montaje.
2. Crea una campaña y una pieza. Propón un `EditPlan` con cortes, audio, subtítulos, cierre y referencias a las reglas activas. La revisión local fija los insumos de render, incluidas las versiones pertinentes de transcripción y los archivos auxiliares.
3. Renderiza la vista previa y presenta el MP4, el storyboard y la QA. En el recorrido vertical de la demo son 720 × 1280. El informe está vinculado al hash de la salida.
4. Si el usuario pide cambios, guarda el feedback en la revisión revisada y, cuando se solicite, una `StyleRule` en preferencias con el origen de la corrección. Presenta un plan nuevo que aplique esa regla. La Web App puede preparar esa revisión mediante `reviseContent` tras guardar el feedback.
5. Aprueba explícitamente la revisión actual con QA válida. Queda referenciada por `approvedRevisionId`. Renderiza el máster desde los originales con los insumos de esa revisión y verifica el archivo final. La pieza llega a `final_ready` cuando se completa el trabajo con QA válida.

Cada plan nuevo obtiene otro `rev_…` y un número de revisión dentro de la pieza. Los planes e insumos históricos y los archivos ya revisados se conservan. Se añaden el feedback, la aprobación y los metadatos de entrega al registro correspondiente. En revisiones locales antiguas sin insumos fijados, `reopen_legacy_revision` devuelve la pieza a borrador. Después `render_preview` crea la revisión nueva para revisar y aprobar.

## Trabajos

El estado del trabajo y el de la pieza se guardan por separado. Estas son las transiciones de [`JOB_TRANSITIONS`](../packages/schemas/src/jobs.ts).

| Estado | Siguientes estados permitidos |
| --- | --- |
| `queued` | `analyzing`, `processing`, `failed`, `cancelled` |
| `analyzing` | `processing`, `review`, `completed`, `failed`, `cancelled` |
| `processing` | `review`, `completed`, `failed`, `cancelled`, `queued` |
| `review` | `approved`, `processing`, `cancelled` |
| `approved` | `processing`, `completed` |
| `completed` | Terminal |
| `failed` | `queued` |
| `cancelled` | Terminal |

Un trabajo de vista previa correcto puede terminar en `completed` y dejar la **pieza** a la espera de revisión. Sigue el `jobId` en MCP o HTTP. En la cola de la API, el dispositivo reclama una concesión temporal y envía heartbeats. La API valida el número de intento antes de aceptar progreso o resultados. Si se agotan los intentos de un máster y se vuelve a solicitar, puede generarse un nuevo `jobId`. El historial conserva el fallo.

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
