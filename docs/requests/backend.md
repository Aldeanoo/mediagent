# Solicitudes de integración del backend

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

## Prueba remota de Fuoco Lento

`scripts/e2e-remote.ts` usa el proyecto real de Supabase y crea o reutiliza el usuario de prueba `demo+mos@example.com` por la API de administración. La contraseña temporal se genera en memoria. Usa un archivo `.env` con `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` y el bucket configurado en `SUPABASE_STORAGE_BUCKET` (por defecto, `marketing-os`). Requiere que el puerto 8787 esté libre, que FFmpeg y ffprobe estén disponibles y que el espacio local de Fuoco Lento ya tenga importados y transcritos `IMG_1810.MOV` e `IMG_1811.MOV`.

```powershell
pnpm install --frozen-lockfile
$env:MOS_E2E_ENV_FILE = 'C:/Users/Aldea/Desktop/Deskathon/.env'
node --import tsx scripts/e2e-remote.ts
```

El script busca `workspaces/fuoco-lento` junto al archivo de entorno. Usa `MOS_DEMO_WORKSPACE` para indicar otra ubicación y `MOS_E2E_PORT` para indicar otro puerto si 8787 está ocupado. Cada ejecución enlaza un dispositivo, sincroniza una muestra del espacio en `.tmp/`, encola un preview y ejecuta el worker. Comprueba los bytes y el SHA-256 del MP4 descargado mediante URL firmada, descarga el póster y verifica que exista la notificación de revisión. También sincroniza una carpeta vacía y verifica que el nuevo espacio reciba el entregable remoto y que las rutas originales sigan en el equipo de origen. Al salir revoca el dispositivo y borra sus credenciales locales. El usuario y los resultados de la demostración quedan en Supabase.
