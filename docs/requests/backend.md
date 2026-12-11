# Solicitudes de integración del backend

## Contratos de `@mos/schemas`

- Declarar los cuerpos y parámetros que faltan en `API_ROUTES`. El backend acepta `business.id` opcional al registrar un espacio local, `expectedVersion` en PATCH de negocio y adición de reglas, y `expectedVersion` opcional en PUT de preferencias. Conserva la lectura de `Preferences.version` como versión esperada para los clientes actuales.
- Declarar el iterador de sincronización con `businessId` obligatorio y `since` opcional en pull. Documentar la versión de preferencias como base para `rule` y la versión de transporte en `SyncChange` para tipos que no llevan versión propia. Cuando falla una escritura individual, la forma actual es `error.details.current`.
- Declarar la reserva de worker. Progreso, fallo y finalización requieren `X-Job-Attempt` para validar el intento. El cuerpo de fallo es `{ error: JobError }`; el cuerpo de finalización es `{ status?: "review" | "completed", result?: Record<string, unknown> }`. Los renders incorporan `result.deliverable` y pueden incluir `posterPath` y `storyboardPaths`.
- Tipar `kind` e `id` opcionales en la solicitud de subida y exponer los encabezados firmados junto al ticket cuando se amplíe el contrato. La implementación actual usa tamaño y MIME exactos, y `If-None-Match: *`.
- Añadir cuerpos genéricos para salud y chat. Salud devuelve `{ ok: true }`; chat recibe `{ businessId, messages }` con UI Messages de AI SDK.

## Integración con workspace

Exportar `createSyncAdapter({ workspaceDir? })` desde `@mos/workspace` o desde un módulo indicado en `MOS_WORKSPACE_ADAPTER`. `@mos/sync` exporta la interfaz `WorkspaceAdapter`. El adaptador debe conservar la última base remota por entidad y evitar que el pull sobrescriba ediciones locales pendientes. Conserva los originales y carpetas autorizadas a nivel local. Un negocio ya existente conserva su ID llamando a `createBusiness` con `business.id` antes de enlazar el dispositivo. Para el trabajo con medios, la CLI usa `Workspace.open` y los métodos actuales `asset`, `sources`, `transcript` y `revisionDir`.

Regenerar el lockfile raíz tras integrar las ramas con `pnpm install --no-frozen-lockfile`. La propiedad del lockfile se mantiene en el orquestador.

