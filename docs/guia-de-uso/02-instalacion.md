# 02. Instalación y puesta en marcha

Esta guía cubre todos los requisitos para ejecutar Marketing OS en local, el significado de cada variable de `.env`, la puesta a punto de Supabase y la diferencia entre el **modo demo** y el **modo real**.

## Requisitos previos

| Componente | Requisito | Para qué hace falta |
| --- | --- | --- |
| **Node.js** | **Node 24** recomendado (`>=22` en `package.json`; `marketing-os doctor` comprueba `>=24`). | API, Web App, CLI, MCP y generador Astro. |
| **pnpm** | **12.8.1** (fijado en `packageManager`). | Gestión del monorepo y scripts del workspace. |
| **FFmpeg y FFprobe** | FFmpeg 9 (o compilación reciente con filtros **`zscale`** y **`libass`**) en `PATH`. | Proxies, conversión HDR HLG/PQ a SDR BT.709, subtítulos ASS y render de reels. |
| **GPU (opcional)** | NVIDIA (NVENC + CUDA), Intel (QSV) o AMD (AMF). | Acelera la codificación H.264 y la transcripción con Whisper. Si no hay GPU compatible, el motor cambia automáticamente a CPU (`libx264` e `int8`). |
| **Python 3** | Intérprete compatible con `faster-whisper` (3.10–3.12 recomendado) + espacio en disco para el modelo `large-v3`. | Transcripción de audio, controles QA de voz (`mos_worker guard`) y respaldo público de analíticas (`yt-dlp` e `instaloader`). |

### Paso 1. Verificar herramientas e instalar dependencias

Ejecuta estos comandos desde la raíz del repositorio:

**PowerShell (Windows):**

```powershell
node --version
pnpm --version
ffmpeg -version
ffprobe -version
pnpm install --frozen-lockfile
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

**Bash (macOS / Linux):**

```bash
node --version
pnpm --version
ffmpeg -version
ffprobe -version
pnpm install --frozen-lockfile
[ -f .env ] || cp .env.example .env
```

**Qué deberías ver:** `pnpm install` finaliza sin errores y crea el archivo `.env` en la raíz a partir de [`.env.example`](../../.env.example).

### Paso 2. Instalar dependencias Python (transcripción, QA de voz y respaldo de analíticas)

Usa el mismo intérprete de Python que configurarás en `MOS_PYTHON` (o un entorno virtual dedicado):

**PowerShell (Windows):**

```powershell
python -m pip install -r workers/local/python/requirements.txt
```

**Bash (macOS / Linux):**

```bash
python3 -m pip install -r workers/local/python/requirements.txt
```

Esto instala las versiones fijadas en [`workers/local/python/requirements.txt`](../../workers/local/python/requirements.txt): `faster-whisper==1.2.1`, `ctranslate2==4.8.1`, `numpy>=2.0,<3`, `yt-dlp==2026.12.6` e `instaloader==4.16.1`.

Comprueba que el equipo cumple todos los requisitos con el diagnóstico integrado de la CLI:

```bash
pnpm --filter @mos/cli start doctor
```

**Qué deberías ver:** un resumen en verde para Node (`>=24`), `ffmpeg`, `ffprobe`, Python + `faster_whisper` y permisos de escritura. Si falta algún componente, el comando sale con código `1` indicando cuál revisar.

## Referencia completa de `.env`

La Web App (`apps/web/next.config.ts`) lee automáticamente el `.env` de la raíz y reenvía al navegador **únicamente** las variables `NEXT_PUBLIC_*` (además de usar `SUPABASE_URL` y `SUPABASE_ANON_KEY` como respaldo para sus equivalentes públicos). Ninguna clave privada llega al navegador.

### 1. API, Supabase y almacenamiento

| Variable | Predeterminado | Ámbito | Para qué sirve |
| --- | --- | --- | --- |
| `SUPABASE_URL` | Vacío | Servidor (y respaldo público) | URL del proyecto Supabase (`https://<id>.supabase.co`). |
| `SUPABASE_ANON_KEY` | Vacío | Servidor (y respaldo público) | Clave pública `anon` de Supabase Auth. |
| `SUPABASE_SERVICE_ROLE_KEY` | Vacío | **Solo servidor** | Clave `service_role` para PostgREST, RPCs y Storage privado. Nunca la compartas ni uses `NEXT_PUBLIC_`. |
| `SUPABASE_DB_URL` | Vacío | **Solo servidor** | URI de Postgres (conexión directa o pooler en modo sesión). Solo necesaria si ejecutas `pnpm --filter @mos/api db:migrate`. |
| `STORAGE_PROVIDER` | `supabase` | Servidor | Proveedor de objetos privados (actualmente solo se acepta `supabase`). |
| `SUPABASE_STORAGE_BUCKET` | `marketing-os` | Servidor | Nombre del bucket privado en Supabase Storage (límite de 500 MiB por archivo, el máximo de un vídeo subido como versión). |
| `PORT` | `8787` | Servidor | Puerto HTTP de la API Hono. |
| `MOS_API_HOST` | `127.0.0.1` | Servidor | Interfaz de red donde escucha la API. |
| `MOS_WEB_ORIGIN` | `http://localhost:3000` | Servidor | Origen adicional permitido por CORS para la Web App. |
| `MOS_LINK_VERIFY_URL` | `<MOS_WEB_ORIGIN>/app/settings` | Servidor | URL que se muestra junto al código de enlace de dispositivos. |
| `MOS_DEV_TOKEN` | Vacío | **Solo servidor (loopback)** | Token local (mínimo 32 caracteres) para pruebas en memoria **sin** Supabase. Solo funciona en `127.0.0.1` / `::1` y sin `SUPABASE_*`. |

### 2. Web App (visibles en el navegador)

| Variable | Predeterminado | Para qué sirve |
| --- | --- | --- |
| `NEXT_PUBLIC_API_MOCK` | `0` | `1` activa el **modo demostración** con fixtures locales de Pizzeria Fuoco Lento; `0` conecta contra la API real. |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8787` | URL base de la API Hono desde el navegador. |
| `NEXT_PUBLIC_SUPABASE_URL` | Hereda `SUPABASE_URL` | URL de Supabase para el cliente de Auth en la Web App. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Hereda `SUPABASE_ANON_KEY` | Clave pública `anon` de Supabase para el navegador. |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | Origen canónico de la Web App (OAuth, sitemap y metadatos Open Graph). |
| `NEXT_PUBLIC_AUTH_PROVIDERS` | Vacío | Lista separada por comas de proveedores OAuth activos en Supabase (por ejemplo `google,discord`). Si queda vacía, solo se muestran correo/contraseña y enlace mágico. Se lee en compilación. |
| `NEXT_PUBLIC_AUTH_WORKOS_CONNECTION` | Vacío | Identificador de conexión pública si activas `workos` en `NEXT_PUBLIC_AUTH_PROVIDERS`. |
| `NEXT_PUBLIC_EXTENSION_ID` | `boaceooedcmicgcmfklgcomgafdhddbc` | Sobrescribe el ID fijo de la extensión Chrome/Edge solo si compilas una variante propia. |

### 3. Asistente MiniMax, cuotas y catálogo musical

| Variable | Predeterminado | Para qué sirve |
| --- | --- | --- |
| `MINIMAX_API_KEY` | Vacío | Clave privada de MiniMax en servidor. Sin ella, `/v1/chat` devuelve `503`. |
| `MINIMAX_BASE_URL` | `https://api.minimax.io/v1` | Endpoint compatible con Chat Completions. |
| `MINIMAX_MODEL` | `MiniMax-M4` (chat) / `MiniMax-M3.1-Flash` (planificador `/revise`) | Modelo enviado a MiniMax. Si se define, ambos flujos usan este valor. |
| `MINIMAX_MODEL_LABEL` | `MiniMax M4` | Nombre visible del modelo en la cabecera del asistente. |
| `MINIMAX_FUNCTION_TOOLS` | `1` | Con `0`, desactiva las herramientas de función y responde con contexto recuperado en servidor. |
| `MOS_CHAT_ANON_PER_HOUR` | `20` | Límite de mensajes por hora para la demo sin cuenta (por IP). |
| `MOS_CHAT_USER_PER_DAY` | `100` | Límite diario por usuario o dispositivo autenticado. |
| `MOS_CHAT_AUTH_IP_PER_DAY` | `200` | Límite diario de mensajes autenticados por dirección IP. |
| `MOS_CHAT_GLOBAL_PER_HOUR` | `300` | Tope global de mensajes por hora en esta instancia de la API. |
| `MOS_CHAT_MAX_INPUT_CHARS` | `4000` | Longitud máxima del último mensaje (historial total hasta `6×` este valor; cuerpo HTTP máx. 192 KiB). |
| `MOS_CHAT_MAX_OUTPUT_TOKENS` | `3072` | Presupuesto máximo de tokens de salida por respuesta. |
| `MOS_CHAT_TRUSTED_IP_HEADER` | Vacío | Nombre de cabecera HTTP escrita por tu proxy inverso para identificar la IP real. |
| `MOS_CHAT_SIGNING_SECRET` | Aleatorio en cada arranque | Secreto HMAC-SHA256 para firmar propuestas del chat (15 min de validez). Fíjalo si despliegas varias réplicas o quieres que sobrevivan a reinicios. |
| `EPIDEMIC_SOUND_API_KEY` | Vacío | Clave opcional del catálogo Epidemic Sound (si devuelve `401`, trabaja con música local o sin música). |

### 4. Herramientas locales, Website Studio, Umami y cómputo remoto

| Variable | Predeterminado | Para qué sirve |
| --- | --- | --- |
| `MOS_WORKSPACES_DIR` | `<repo>/workspaces` | Ruta absoluta alternativa para guardar espacios locales (útil en Windows para evitar rutas largas). |
| `MOS_PYTHON` | `python` | Ejecutable de Python usado por el trabajador para Whisper, QA de voz y respaldo de analíticas. |
| `MOS_FFMPEG` / `MOS_FFPROBE` | `ffmpeg` / `ffprobe` | Rutas absolutas opcionales a los binarios de FFmpeg y FFprobe. |
| `MOS_WHISPER_DEVICE` | Auto (`cuda` → `cpu`) | Escribe `cpu` para forzar transcripción en CPU (`int8`) si CUDA da problemas. |
| `MOS_IMPORT_ROOTS` | Perfil de usuario + volúmenes de datos | Lista de raíces permitidas para importar carpetas locales (`;` en Windows, `:` en macOS/Linux). Sustituye los valores predeterminados. |
| `MOS_DEMO_FOOTAGE` | Vacío | Ruta absoluta al lote autorizado `0112` para ejecutar la demo real (`scripts/e2e-demo.ts`). |
| `MOS_DEMO_NO_MUSIC` | Vacío (`1` en `.env.example`) | Con `1`, omite la búsqueda en Epidemic Sound durante la demo. |
| `MOS_UMAMI_WEBSITE_ID` | Vacío | ID de respaldo de Umami si el negocio no tiene `website.umami` configurado explícitamente. |
| `MOS_UMAMI_SCRIPT_URL` | `https://cloud.umami.is/script.js` | URL del script de rastreo de Umami. |
| `MOS_ANALYTICS_UMAMI_SITES` | Vacío | Mapa JSON opcional de sitios Umami configurados en servidor. |
| `MOS_UMAMI_READ_TOKEN_*` | Vacío | Variables de token de lectura de Umami referenciadas desde `MOS_ANALYTICS_UMAMI_SITES` (por ejemplo `MOS_UMAMI_READ_TOKEN_FIRST`). |
| `MOS_ANALYTICS_MANUAL_PREPARATION` | `1` | Habilita el registro manual de comprobantes de publicación preparada en Analíticas. |
| `MOS_MODAL_URL`, `MOS_MODAL_PROXY_KEY`, `MOS_MODAL_PROXY_SECRET`, `MOS_MODAL_WORKER_SECRET`, `MOS_MODAL_BUSINESS_IDS` | Vacíos | Cómputo remoto opcional en Modal. Requiere desplegar un ejecutor compatible. |

## Configurar Supabase (modo real)

### Paso 1. Aplicar las 13 migraciones (`001` → `013`)

El directorio [`supabase/migrations/`](../../supabase/migrations/) contiene **13 archivos SQL** que deben aplicarse en orden lexicográfico exacto:

1. `001_schema.sql` — tablas base, RLS y publicaciones Realtime (`jobs`, `contents`, `revisions`, `notifications`).
2. `002_queue.sql` — cola de trabajos, índices de reclamación y `claim_job`.
3. `003_supabase_rpc.sql` — funciones RPC del servidor (`mos_clock`, `mos_redeem_link`, `mos_claim_device`, `mos_revoke_device`, `mos_commit_ops`).
4. `004_audit_backend.sql` — tabla `asset_uploads` y endurecimiento de reservas y revocación.
5. `005_audit_hardening.sql` — esquema `mos_internal`, políticas RLS optimizadas e índices de claves foráneas.
6. `006_analytics.sql` — tablas de integraciones e instantáneas de analíticas (`secrets` excluido del rol web).
7. `007_rule_attachments.sql` — tabla `rule_attachments` para imágenes en reglas.
8. `008_analytics_ingest.sql` — columnas de ingesta para extensión, `yt-dlp` e Instaloader.
9. `009_content_intake.sql` — afinidad de dispositivo en `claim_job` para `import_path`.
10. `010_device_capabilities.sql` — columna `devices.capabilities` y permiso de lectura para `authenticated`.
11. `011_device_extension_metadata.sql` — metadatos de cliente y extensión para el estado de dispositivos.
12. `012_data_read_indexes.sql` — índices de lectura para el último build de la web y las páginas de `assets` y `jobs`.
13. `013_version_uploads.sql` — tabla `version_uploads` con la reserva de cada vídeo subido como versión.

`apply-settings.sql` es una copia agrupada de la migración `011` para bases que ya tienen aplicadas `001`–`010`. No ejecutes ambos archivos para el mismo proyecto. `apply-perf.sql` es, del mismo modo, una copia de la migración `012`.

Tienes dos opciones para aplicarlas:

- **Opción A — Automática por CLI (recomendada):** configura `SUPABASE_DB_URL` en `.env` (URI directo o pooler en modo sesión) y ejecuta:

  ```bash
  pnpm --filter @mos/api db:migrate
  ```

- **Opción B — Manual desde el SQL Editor de Supabase:** abre **SQL Editor** en tu proyecto y ejecuta cada archivo del `001_schema.sql` al `013_version_uploads.sql` en ese mismo orden.

### Paso 2. Crear el bucket privado de Storage

1. En el panel de Supabase, abre **Storage → New bucket**.
2. Nombre exacto: **`marketing-os`** (o el valor que hayas puesto en `SUPABASE_STORAGE_BUCKET`).
3. Deja **Public bucket** **desactivado** (debe ser privado).
4. Fija el límite de tamaño de archivo en **500 MiB** (`524288000` bytes), el máximo de un vídeo subido como versión. La API mantiene en 50 MiB el resto de subidas. El límite global de subida del proyecto también debe admitir 500 MiB; en el plan gratuito es de 50 MB.

### Paso 3. (Opcional) Cargar datos de ejemplo con `seed.sql`

Si quieres probar el modo real con el negocio ficticio Pizzeria Fuoco Lento:

1. Crea una cuenta de usuario en Supabase Auth (o regístrate desde `/auth/register`) y copia su UUID.
2. En el **SQL Editor**, ejecuta en la misma sesión `SET mos.seed_user_id = 'TU-UUID-DE-USUARIO';` seguido del contenido de [`supabase/seed.sql`](../../supabase/seed.sql).

## Arrancar API, Web App y Worker

### Modo demo vs. modo real

| Aspecto | Modo demo (`NEXT_PUBLIC_API_MOCK=1`) | Modo real (`NEXT_PUBLIC_API_MOCK=0`) |
| --- | --- | --- |
| **Servicios necesarios** | Solo `@mos/web` (puerto `3000`). Opcionalmente `@mos/api` si quieres probar el asistente MiniMax. | `@mos/api` (`8787`) + `@mos/web` (`3000`) + Supabase + `@mos/cli worker` para renders y carpetas locales. |
| **Autenticación** | Sin cuenta. Los formularios de `/auth/*` muestran botones directos al estudio demo. | Cuenta real en Supabase Auth (correo/contraseña, enlace mágico u OAuth configurado). |
| **Persistencia** | Fixtures de Fuoco Lento guardados en `localStorage` del navegador (botón **Restaurar demo**). | Postgres y Storage privado en Supabase + sincronización con tu workspace local. |
| **Identificador en pantalla** | Barra superior **«Modo demostración · Datos locales de Fuoco Lento guardados en este navegador.»** | Sin barra de demo; datos reales del negocio activo. |
| **Render final y enlace de equipo** | Desactivados en modo mock. | Completamente funcionales mediante el trabajador local. |

> Si cambias `NEXT_PUBLIC_API_MOCK` en `.env`, **reinicia siempre** el proceso de Next.js (`@mos/web`).

### Arrancar en modo demo (60 segundos)

**PowerShell (Windows):**

```powershell
$env:NEXT_PUBLIC_API_MOCK = '1'
pnpm --filter @mos/web dev
```

**Bash (macOS / Linux):**

```bash
NEXT_PUBLIC_API_MOCK=1 pnpm --filter @mos/web dev
```

**Qué deberías ver:** Next.js arranca en `http://localhost:3000`. Al abrir `/app` verás la barra de modo demostración y el espacio completo de **Pizzeria Fuoco Lento**.

### Arrancar en modo real (3 terminales)

Asegúrate de que `NEXT_PUBLIC_API_MOCK=0` en `.env` y de haber rellenado `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY`.

**Terminal 1 — API Hono (`http://127.0.0.1:8787`):**

```bash
pnpm --filter @mos/api start
```

Comprueba que responde:

**PowerShell:**

```powershell
Invoke-RestMethod http://127.0.0.1:8787/v1/health
```

**Bash:**

```bash
curl http://127.0.0.1:8787/v1/health
```

**Qué deberías ver:** `{"ok":true}` (en PowerShell, `ok : True`).

**Terminal 2 — Web App (`http://localhost:3000`):**

```bash
pnpm --filter @mos/web dev
```

*(En Windows, si Turbopack se queda esperando cambios de archivos en un worktree, usa `pnpm --filter @mos/web dev --webpack`.)*

**Terminal 3 — Trabajador local (tras crear tu negocio y generar un código en Configuración):**

```bash
pnpm --filter @mos/cli start link --code TU_CODIGO
pnpm --filter @mos/cli start init
pnpm --filter @mos/cli start sync
pnpm --filter @mos/cli start worker
```

Mantén esta terminal abierta mientras se indexen carpetas locales, se rendericen reels o se compile tu sitio Astro.

---

[← 01. Qué es Marketing OS](01-que-es.md) · [Índice](00-indice.md) · Siguiente: [03. Tu primer negocio →](03-primer-negocio.md)
