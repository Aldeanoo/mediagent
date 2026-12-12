# Contrato de integración

Los [contratos Zod](../packages/schemas/README.md) son la referencia normativa de tipos y estados. Las [guías](README.md) describen la revisión actual del repositorio.

## 1. Propiedad de carpetas

| Área | Carpetas | Responsable |
| --- | --- | --- |
| Contratos, núcleo, espacios, MCP, skills, plantillas y documentación | `packages/schemas`, `packages/core`, `packages/workspace`, `packages/mcp`, `skills/`, `templates/`, `docs/` y archivos raíz | Orquestador (Claude) |
| Motor multimedia y trabajador local con Python | `packages/media-engine`, `workers/local` | Agente de medios |
| Supabase, API, sincronización, almacenamiento y CLI | `supabase/`, `apps/api`, `apps/cli`, `packages/sync`, `packages/storage` | Agente de datos |
| Web App | `apps/web` | Agente web |
| Community Panel de Deska | `apps/deska-panel`, `tools/deska-panel-dev` | Agente del panel |

Registra solicitudes para otra área en `docs/requests/<tu-area>.md`.

## 2. Identidad, persistencia y trabajos

Los identificadores compartidos usan `newId(kind)` y un prefijo de dominio. El catálogo incluye `biz_`, `ast_`, `cmp_`, `cnt_`, `rev_`, `job_`, `dlv_`, `rul_`, `pub_`, `rpt_`, `ntf_`, `dev_`, `org_` y `web_`. Los updates con versión comparan `expectedVersion` antes de escribir. `Workspace` ofrece accesos validados, escrituras atómicas y bloqueo. La CLI materializa los cambios de sync con su adaptador local.

Las operaciones de render encolan trabajos y devuelven un ID. MCP usa consultas y espera acotada. La API ofrece consulta y Realtime, y la cola con dispositivos usa concesión temporal y heartbeats. La clave de idempotencia depende de la operación. [Flujos y revisiones](architecture.md) · [Modelo local y remoto](data-model.md).

## 3. Motor multimedia

El [contrato `MediaEngine`](../packages/schemas/src/engine.ts) recibe rutas absolutas y devuelve archivos y resultados estructurados. La biblioteca ejecuta argumentos controlados de FFmpeg. El plan editorial lo crea el agente o el flujo de revisión de la API. El motor trabaja en el equipo, con originales en solo lectura y sin acceso directo a Storage.

La pizzería usa vídeo iPhone HEVC 4K HDR HLG, incluidos clips a 60 fps, y fotos HEIC. El vídeo derivado pasa a SDR BT.709. El motor comprueba encoders NVENC, QSV y AMF y dispone de libx264 para CPU. [Motor y requisitos](../packages/media-engine/README.md).

## 4. Panel

El panel usa el permiso `agent`, funciona sin acceso directo a la red y recibe su estado mediante Panel Actions. Los medios se copian al paquete local en `media/`. `get_panel_snapshot` separa la carga inicial de los upserts de storyboard. Las decisiones se guardan en `deska.storage`, se consultan por negocio y se confirman por decisión y revisión después de tramitar su resultado. [Protocolo de Deska](../apps/deska-panel/README.md#acciones).

## 5. API y almacenamiento

Hono implementa [`API_ROUTES`](api.md) en el puerto 8787 por defecto. La Web App usa un JWT de Supabase y la CLI usa un token revocable de dispositivo. El bucket privado `marketing-os` usa URLs firmadas y un límite configurable con `MOS_STORAGE_MAX_OBJECT_MB` para los vídeos subidos como versión desde la Web App, de 50 MB por defecto. El tamaño total disponible depende de la cuota del proyecto. Los archivos que solo existen en el equipo se marcan como «Solo local». [Configuración de API](../apps/api/README.md).

## 6. Negocio de demostración

El negocio ficticio está en [`workspaces/fuoco-lento`](../workspaces/fuoco-lento/). La interfaz está en español y las tomas autorizadas y subtítulos están en italiano. [Guion y requisitos del lote](demo-runbook.md).
