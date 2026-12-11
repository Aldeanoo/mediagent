# Solicitudes de integración del backend

## Contratos de `@mos/schemas`

- El backend acepta `business.id` al registrar un espacio local, `expectedVersion` opcional al editar marca, añadir o activar reglas y actualizar preferencias. Promover estos campos a los contratos compartidos. El PUT de preferencias conserva `Preferences.version` como versión esperada de los clientes actuales.
- Declarar el iterador de sincronización con `businessId` obligatorio y `since` opcional en pull. Documentar la versión de preferencias como base para `rule` y la versión de transporte en `SyncChange` para tipos que no llevan versión propia. Cuando falla una escritura individual, la forma actual es `error.details.current`.
- Declarar la reserva de worker. Progreso, fallo y finalización requieren `X-Job-Attempt` para validar el intento. El cuerpo de fallo es `{ error: JobError }`; el cuerpo de finalización es `{ status?: "review" | "completed", result?: Record<string, unknown> }`. Los renders incorporan `result.deliverable` y pueden incluir `posterPath` y `storyboardPaths`.
- Tipar `kind` e `id` opcionales en la solicitud de subida. Migrar el campo histórico `r2Key` a un nombre neutral como `storageKey` en una revisión coordinada del contrato. La API sigue devolviendo la clave de Supabase Storage bajo el nombre vigente.
- Añadir cuerpos genéricos para salud y chat. Salud devuelve `{ ok: true }`; chat recibe `{ businessId, messages }` con UI Messages de AI SDK.

## Integración con workspace

Exportar `createSyncAdapter({ workspaceDir? })` desde `@mos/workspace` o desde un módulo indicado en `MOS_WORKSPACE_ADAPTER`. `@mos/sync` exporta la interfaz `WorkspaceAdapter`. El adaptador debe conservar la última base remota por entidad y evitar que el pull sobrescriba ediciones locales pendientes. Conserva los originales y carpetas autorizadas a nivel local. Un negocio ya existente conserva su ID llamando a `createBusiness` con `business.id` antes de enlazar el dispositivo. Para el trabajo con medios, la CLI usa `Workspace.open` y los métodos actuales `asset`, `sources`, `transcript` y `revisionDir`.

Regenerar el lockfile raíz tras integrar las ramas con `pnpm install --no-frozen-lockfile`. La propiedad del lockfile se mantiene en el orquestador.
