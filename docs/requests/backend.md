# Solicitudes de integración del backend

## Auditoría AUD-01

- AUD-02, inventario. Después del PUT correcto, llama a `API_ROUTES.completeAssetUpload` con `{ objectKey }`. Indica éxito al recibir el `MediaAsset` y actualiza el inventario con ese registro o vuelve a consultar `listAssets`. Si falla la confirmación, conserva el `objectKey` para reintentar sin repetir el PUT. Consulta formatos y errores en `apps/api/README.md`.
- AUD-02, revisión. Muestra los errores HTTP 409 `preview_required`, `qa_failed` y `stale_revision` al aprobar. Cuando el usuario reintente un render final terminal, vuelve a llamar a `renderFinal` y sigue el `jobId` devuelto.
- Website Studio y `scripts/e2e-remote.ts`: el estado de compilación ya no firma descargas. Usa `API_ROUTES.websiteZipUrl` con el negocio y el ID del trabajo completado al pulsar «Descargar ZIP». Conserva la distinción entre ZIP remoto y «solo local» mediante `result.zipLocation`.
- El despliegue de la API requiere la migración `004_audit_backend.sql` y `ffprobe` para registrar subidas. Verifica los formatos de foto HEIC/HEIF con el binario que utilice el despliegue.
- La creación de una revisión nueva desde feedback y los ejecutores de Modal y analítica quedan en sus tickets de integración.

## Contratos de `@mos/schemas`

- El backend acepta `business.id` al registrar un espacio local, `expectedVersion` opcional al editar marca, añadir o activar reglas y actualizar preferencias. Promover estos campos a los contratos compartidos. El PUT de preferencias conserva `Preferences.version` como versión esperada de los clientes actuales.
- Declarar el iterador de sincronización con `businessId` obligatorio y `since` opcional en pull. Documentar la versión de preferencias como base para `rule` y la versión de transporte en `SyncChange` para tipos que no llevan versión propia. Cuando falla una escritura individual, la forma actual es `error.details.current`.
- Declarar la reserva de worker. Progreso, fallo y finalización requieren `X-Job-Attempt` para validar el intento. El cuerpo de fallo es `{ error: JobError }`; el cuerpo de finalización es `{ status?: "review" | "completed", result?: Record<string, unknown> }`. Los renders incorporan `result.deliverable` y pueden incluir `posterPath` y `storyboardPaths`.
- Tipar los parámetros de consulta `kind`, `id` y `jobId` en la solicitud de subida. El worker usa `kind=deliverable` con el ID del entregable y el ID del trabajo. Envía `X-Job-Attempt` para validar la reserva antes de firmar la subida. La clave remota se llama `objectKey`. La recuperación de una subida interrumpida consulta `deliverableUrl?staged=video|poster` con el token del dispositivo.
- Añadir cuerpos genéricos para salud y chat. Salud devuelve `{ ok: true }`; chat recibe `{ businessId, messages }` con UI Messages de AI SDK.

## Integración con workspace

La CLI incluye el adaptador predeterminado en `apps/cli/src/workspace-adapter.ts`. Su exportación `createSyncAdapter({ workspaceDir? })` implementa `WorkspaceAdapter`. Conserva la última base remota por entidad y muestra los conflictos cuando el pull encuentra ediciones locales pendientes. Los originales, las carpetas autorizadas y las transcripciones se conservan en el equipo. Las revisiones sincronizadas incluyen los metadatos de sus entregables. Los equipos sin el archivo pueden solicitar su URL firmada. `MOS_WORKSPACE_ADAPTER` sigue admitiendo un adaptador externo.

Al registrar un espacio local, envía `business.id` en `createBusiness` antes de enlazar el dispositivo. Incluye la marca y las preferencias del espacio al registrar el negocio. La sincronización vincula esos registros con sus versiones remotas cuando los datos coinciden.

Regenerar el lockfile raíz tras integrar las ramas con `pnpm install --no-frozen-lockfile`. La propiedad del lockfile se mantiene en el orquestador.

## Prueba remota de Fuoco Lento (histórico)

El procedimiento actual está en [Website Studio](../website-studio.md#prueba-remota). La preparación y la limpieza descritas abajo corresponden a una versión anterior.

`scripts/e2e-remote.ts` usa el proyecto real de Supabase y crea o reutiliza el usuario de prueba `demo+mos@example.com` por la API de administración. La contraseña temporal se genera en memoria. Usa un archivo `.env` con `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` y el bucket configurado en `SUPABASE_STORAGE_BUCKET` (por defecto, `marketing-os`). Requiere que el puerto 8787 esté libre, que FFmpeg y ffprobe estén disponibles y que el espacio local de Fuoco Lento ya tenga importados y transcritos `IMG_1810.MOV` e `IMG_1811.MOV`.

```powershell
pnpm install --frozen-lockfile
$env:MOS_E2E_ENV_FILE = '<ruta-al-archivo-de-entorno-de-prueba>'
node --import tsx scripts/e2e-remote.ts
```

El script busca `workspaces/fuoco-lento` junto al archivo de entorno. Usa `MOS_DEMO_WORKSPACE` para indicar otra ubicación y `MOS_E2E_PORT` para indicar otro puerto si 8787 está ocupado. Cada ejecución enlaza un dispositivo, sincroniza una muestra del espacio en `.tmp/`, encola un preview y ejecuta el worker. Comprueba los bytes y el SHA-256 del MP4 descargado mediante URL firmada, descarga el póster y verifica que exista la notificación de revisión. También sincroniza una carpeta vacía y verifica que el nuevo espacio reciba el entregable remoto y que las rutas originales sigan en el equipo de origen. Al salir revoca el dispositivo y borra sus credenciales locales. El usuario y los resultados de la demostración quedan en Supabase.

## Onboarding de nueve preguntas (web)

- `POST /v1/onboarding/research`, fase B: añade al resultado un bloque opcional `suggestions: { sectors: string[], audiences: string[], goals: string[], tones: string[] }`, de hasta seis elementos cada uno y de hasta 80 caracteres por elemento. Deben salir de las mismas evidencias y con las mismas reglas anti-invento que el resto del perfil. Hoy `OnboardingResearchResult` solo trae un sector, un público, un tono y los objetivos sugeridos, así que las fichas de la web son pobres. Amplía `synthesisSystem` en `apps/api/src/onboarding-research.ts` y sube `maxTokens` si hace falta. Sin cambio de ruta, de eventos SSE ni de `OnboardingResearchBody`. La web ya lee `suggestions?` como opcional (`research-types.ts`): si no llega, usa el perfil actual y sus listas base.
- Subida de logotipo y de tarjeta de cierre. No existe endpoint: `brand.logoPath` y `preferences.editing.closingCard.assetPath` son rutas dentro de `workspaces/<slug>/`, y Configuración → Completa tu perfil solo puede pedir la ruta de un archivo que el dueño ya copió a esa carpeta (se marca «Solo local»). Propuesta: un endpoint de subida que reciba la imagen (png, jpg, webp o svg, con límite de tamaño) y devuelva la ruta relativa para guardarla en `logoPath` o en `assetPath`. Con él la web sustituye el campo de texto por un selector de archivo.
- `PUT /v1/businesses/:businessId/preferences`: la web ahora envía `expectedVersion` en el cuerpo (ya lo admite `apps/api/src/app.ts`) y siempre manda el objeto completo, combinado con las preferencias leídas, para no pisar `rules`. Falta promover `expectedVersion` al contrato (ver «Contratos de `@mos/schemas`»).
- `PATCH /v1/businesses/:businessId` y `PATCH /v1/businesses/:businessId/brand`: `UpdateBusinessBody` y `UpdateBrandBody` se construyen con `.partial()`, pero en Zod 4 los campos con `.default()` se rellenan aunque no se envíen. Un parche con solo `pending` llega al servidor como `{ isExample: false, location: {}, languages: {…}, goals: [], channels: [], contact: { social: {} }, pending }` y `patchBusiness` lo mezcla con `{ ...row.data, ...patch }`: borra objetivos, canales, contacto y ubicación. Lo mismo pasa con `colors`, `fonts` y `protagonists` en `patchBrand`. La web arma todos sus parches con un único helper (`apps/web/lib/business-patch.ts`: `businessPatch` y `brandPatch`) que añade el valor actual de esos campos; lo usan Configuración (Negocio y Marca), Completa tu perfil, el diálogo de redes y la tarjeta de competencia, y un test falla si aparece otra llamada a `updateBusiness`/`updateBrand` sin él. Aun así, cualquier otro cliente, como la CLI o el MCP con `update_business`, sufre la pérdida. Propuesta: construir los parches sin defaults (por ejemplo con `.partial()` sobre una versión del esquema sin `.default()`) o quitar del parche lo que no se envió antes de mezclar.
