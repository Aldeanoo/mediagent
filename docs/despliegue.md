# Guía de despliegue gratuito para demo (Vercel + Supabase + Worker local)

Esta guía explica paso a paso cómo desplegar **Marketing OS** de forma gratuita para una demostración en vivo usando **dos proyectos en Vercel Hobby** (Web App y API Hono), **Supabase Free** para base de datos, autenticación y almacenamiento privado, y tu **PC local (por ejemplo con GPU RTX)** como worker de medios conectado por HTTPS. Incluye un **cuaderno de Google Colab** como worker de respaldo opcional y **Cloudflare Tunnel** como plan de contingencia.

> **Importante:** no subas ni compartas claves privadas (`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `MINIMAX_API_KEY`, `MOS_CHAT_SIGNING_SECRET`). En local viven en `.env` (ignorado por Git) y en producción únicamente en las variables de entorno del panel de Vercel.

## Arquitectura de despliegue

```mermaid
flowchart LR
  Browser["Navegador"] -->|"HTTPS"| Web["Vercel Hobby · apps/web (Next.js 16)"]
  Browser -->|"HTTPS + SSE/Stream"| API["Vercel Hobby · apps/api (Hono Node.js)"]
  Web <-->|"Auth / Realtime"| Supabase["Supabase Free · Auth + Postgres + Storage 50 MiB"]
  API -->|"HTTPS PostgREST + Storage"| Supabase
  API -->|"HTTPS"| MiniMax["MiniMax API (Chat + Onboarding IA)"]
  PC["PC local (RTX · FFmpeg + Whisper)"] -->|"HTTPS saliente · Device Token"| API
  PC -->|"PUT/GET firmados"| Supabase
  Colab["Google Colab (respaldo opcional)"] -.->|"HTTPS saliente · Device Token"| API
```

- **Web App (`apps/web`):** despliegue estándar de Next.js 16 en Vercel Hobby.
- **API (`apps/api`):** función serverless Node.js en Vercel (`apps/api/api/index.ts`) que envuelve la misma aplicación Hono que el servidor local (`apps/api/src/runtime.ts`), sin `serve()`, sin bucles en segundo plano y sin escrituras en disco fuera de `/tmp`.
- **Worker de medios (`@mos/cli worker`):** sigue corriendo en tu PC (o en Colab como respaldo) y solo realiza peticiones **salientes HTTPS** a la API desplegada y a Supabase Storage privado.

---

## Requisitos previos en Supabase

Antes de crear los proyectos en Vercel, asegúrate de que tu proyecto de Supabase está al día:

1. **Migraciones aplicadas (`001`–`014`):** el directorio [`supabase/migrations/`](../supabase/migrations/) contiene **14 migraciones numeradas** (`001_schema.sql` a `014_style_references.sql`). Si aún tienes migraciones pendientes (por ejemplo `012`, `013` o `014`), aplícalas antes del despliegue:
   - **Por CLI (desde tu equipo local):** configura `SUPABASE_DB_URL` en tu `.env` local (conexión directa o Session Pooler en puerto `5432`) y ejecuta:

     ```bash
     pnpm --filter @mos/api db:migrate
     ```

   - **Desde el SQL Editor de Supabase:** ejecuta en orden lexicográfico las migraciones que falten. *(No ejecutes `apply-settings.sql` ni `apply-perf.sql` si ya aplicaste `011` y `012`.)*
2. **Bucket privado de Storage:** en **Storage → Buckets**, comprueba que existe el bucket privado **`marketing-os`** (con **Public bucket** desactivado y límite de **50 MiB**).
3. **Acceso de la API a Supabase:** cuando defines `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`, la API usa `SupabaseRepo` y `SupabaseAnalyticsStore` (PostgREST sobre HTTPS, sin conexiones TCP persistentes). Es el modo recomendado para Vercel serverless.
   - Si en algún escenario conectas por `SUPABASE_DB_URL` (respaldo Postgres directo con `pg`), usa siempre la URI del **Transaction Pooler en el puerto `6543`**; en modo serverless la API limita el pool `pg` automáticamente a `max: 1`.

---

## Paso 1. Desplegar la API en Vercel (`apps/api`)

Despliega primero la API para obtener su URL pública (`https://<tu-api>.vercel.app`), que necesitarás al crear el proyecto de la Web App.

1. En [Vercel](https://vercel.com), pulsa **Add New… → Project** e importa el repositorio `Aldeanoo/mediagent`.
2. Configura exactamente estos ajustes del proyecto:

| Ajuste en Vercel | Valor |
| --- | --- |
| **Project Name** | `marketing-os-api` *(o el nombre que prefieras)* |
| **Root Directory** | `apps/api` |
| **Framework Preset** | `Other` *(ya fijado con `"framework": null` en [`apps/api/vercel.json`](../apps/api/vercel.json))* |
| **Install Command** | `cd ../.. && pnpm install --frozen-lockfile` *(tomado de `apps/api/vercel.json`)* |
| **Build Command** | `node scripts/bundle-vercel.mjs` *(tomado de `apps/api/vercel.json`)* |
| **Output Directory** | `dist/public` *(tomado de `apps/api/vercel.json`; solo contiene `robots.txt`)* |
| **Node.js Version** | `24.x` *(en **Settings → Build and Deployment**)* |

[`apps/api/vercel.json`](../apps/api/vercel.json) reescribe todas las rutas `/(.*)` hacia `/api` ([`apps/api/api/index.ts`](../apps/api/api/index.ts)) y establece `maxDuration: 120` segundos en el runtime Node.js. Activa Fluid Compute en Vercel si el plan limita a 60 segundos las funciones sin Fluid Compute. El onboarding dispone de 110 segundos para investigar y conserva margen para enviar el aviso de tiempo agotado al navegador.

Los paquetes `@mos/*` del monorepo publican código TypeScript (`src/index.ts`) que Vercel no compila dentro de `node_modules`. Por eso el build ejecuta [`apps/api/scripts/bundle-vercel.mjs`](../apps/api/scripts/bundle-vercel.mjs): empaqueta `src/vercel.ts` con esbuild en `dist/vercel.mjs`, y la función `api/index.ts` importa ese bundle. Sin este paso la función falla con `ERR_MODULE_NOT_FOUND`.

### Variables de entorno del proyecto API (`apps/api`)

Añádelas en **Settings → Environment Variables** (ámbito **Production** y, si usas previews, **Preview**):

| Variable | Tipo | Obligatoria | Ejemplo / Valor recomendado | Notas |
| --- | --- | --- | --- | --- |
| `SUPABASE_URL` | Config | Sí | `https://<proyecto>.supabase.co` | URL del proyecto Supabase. |
| `SUPABASE_ANON_KEY` | Config | Sí | `eyJhbGciOi...` *(clave pública `anon`)* | Necesaria para verificar JWT de usuarios. |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secreto** | Sí | `eyJhbGciOi...` *(clave `service_role`)* | Activa `SupabaseRepo` y Storage privado. Nunca la expongas al navegador. |
| `SUPABASE_DB_URL` | **Secreto** | Opcional | `postgresql://postgres.<ref>:<pass>@aws-0-<region>.pooler.supabase.com:6543/postgres` | Solo si quieres respaldo `pg` directo; en Vercel usa **Transaction Pooler (6543)**. No hace falta si ya configuraste `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`. |
| `STORAGE_PROVIDER` | Config | Sí | `supabase` | Único proveedor soportado. |
| `SUPABASE_STORAGE_BUCKET` | Config | Sí | `marketing-os` | Debe coincidir con tu bucket privado. |
| `MOS_WEB_ORIGIN` | Config | Sí | `https://marketing-os-web.vercel.app` | Origen permitido por CORS (admite varios separados por comas, sin barra final). Rellénalo en cuanto despliegues la Web y redespliega la API. |
| `MOS_LINK_VERIFY_URL` | Config | Opcional | `https://marketing-os-web.vercel.app/app/settings` | Si se omite, se deriva automáticamente de `MOS_WEB_ORIGIN`. |
| `MINIMAX_API_KEY` | **Secreto** | Para chat/IA | `eyJ...` *(tu clave privada de MiniMax)* | Sin ella, `/v1/chat` y `/v1/onboarding/research` real devuelven `503`. |
| `MINIMAX_BASE_URL` | Config | Opcional | `https://api.minimax.io/v1` | Valor por defecto si se omite. |
| `MINIMAX_MODEL` | Config | Opcional | `MiniMax-M4` | Sobrescribe el modelo por defecto si lo necesitas. |
| `MINIMAX_MODEL_LABEL` | Config | Opcional | `MiniMax M4` | Etiqueta visible en la cabecera del asistente. |
| `MINIMAX_FUNCTION_TOOLS` | Config | Opcional | `1` | Pon `0` para desactivar tool-calling si quieres respuestas más rápidas. |
| `MOS_CHAT_SIGNING_SECRET` | **Secreto** | Recomendada | *(cadena aleatoria de 64 hex)* | Fíjala en serverless para que las propuestas de chat sigan siendo válidas entre invocaciones frías. |
| `MOS_CHAT_TRUSTED_IP_HEADER` | Config | Opcional | `x-real-ip` | En Vercel (`VERCEL=1`) ya toma `x-real-ip` por defecto. |
| `MOS_CHAT_ANON_PER_HOUR` | Config | Opcional | `20` | Límite por hora para demo anónima. |
| `MOS_CHAT_USER_PER_DAY` | Config | Opcional | `100` | Límite diario por usuario autenticado. |
| `MOS_CHAT_GLOBAL_PER_HOUR` | Config | Opcional | `300` | Tope global por hora en cada instancia. |

> **Nunca configures `MOS_DEV_TOKEN` ni `MOS_WORKSPACES_DIR` en Vercel:** `MOS_DEV_TOKEN` se rechaza explícitamente en modo serverless y `MOS_WORKSPACES_DIR` se ignora para evitar escrituras fuera de `/tmp`.

### Verificar la API desplegada

```bash
curl https://<tu-api>.vercel.app/v1/health
# Esperado: {"ok":true}

curl https://<tu-api>.vercel.app/v1/chat/status
# Esperado: {"available":true,"label":"MiniMax M4","maxInputChars":4000}
```

---

## Paso 2. Desplegar la Web App en Vercel (`apps/web`)

1. En Vercel, pulsa **Add New… → Project** y vuelve a importar el mismo repositorio `Aldeanoo/mediagent`.
2. Configura exactamente estos ajustes del proyecto:

| Ajuste en Vercel | Valor |
| --- | --- |
| **Project Name** | `marketing-os-web` *(o el nombre que prefieras)* |
| **Root Directory** | `apps/web` |
| **Framework Preset** | `Next.js` *(fijado en [`apps/web/vercel.json`](../apps/web/vercel.json))* |
| **Install Command** | `cd ../.. && pnpm install --frozen-lockfile` *(tomado de `apps/web/vercel.json`)* |
| **Build Command** | `pnpm run build` *(tomado de `apps/web/vercel.json`)* |
| **Output Directory** | *(vacío — Next.js usa `.next`)* |
| **Node.js Version** | `24.x` *(en **Settings → Build and Deployment**)* |

### Variables de entorno del proyecto Web (`apps/web`)

Todas las variables `NEXT_PUBLIC_*` se incrustan en el bundle de cliente durante el build: **no pongas nunca claves privadas en este proyecto**.

| Variable | Tipo | Obligatoria | Ejemplo / Valor recomendado | Notas |
| --- | --- | --- | --- | --- |
| `NEXT_PUBLIC_API_MOCK` | Público | Sí | `0` | `0` conecta contra tu API real en Vercel; usa `1` solo si quieres una demo estática sin backend. |
| `NEXT_PUBLIC_API_URL` | Público | Sí | `https://<tu-api>.vercel.app` | URL HTTPS del proyecto API creado en el Paso 1 (sin barra final). |
| `NEXT_PUBLIC_SITE_URL` | Público | Sí | `https://<tu-web>.vercel.app` | Origen canónico para Open Graph, sitemap y enlaces de acceso. |
| `NEXT_PUBLIC_SUPABASE_URL` | Público | Sí | `https://<proyecto>.supabase.co` | URL del proyecto Supabase (también autoriza su dominio en `images.remotePatterns`). |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Público | Sí | `eyJhbGciOi...` *(clave pública `anon`)* | Clave pública `anon` de Supabase Auth. |
| `NEXT_PUBLIC_AUTH_METHODS` | Público | Recomendada | `passkey,password,magic_link,anonymous` | Métodos sin consola externa (ver [proveedores de acceso](auth-providers.md)). |
| `NEXT_PUBLIC_AUTH_PROVIDERS` | Público | Opcional | `github` | Proveedores OAuth habilitados en Supabase (vacío para ocultarlos). |
| `NEXT_PUBLIC_AUTH_SHOW_UPCOMING` | Público | Opcional | `0` | `1` muestra el resto de proveedores como «Próximamente». |
| `LEGAL_CONTROLLER_NAME` | Servidor (build) | Opcional | `Marketing OS Demo` | Rellena los textos legales de `/legal/*`. |
| `LEGAL_CONTROLLER_ADDRESS` | Servidor (build) | Opcional | `Madrid, España` | Opcional. |
| `LEGAL_CONTACT_EMAIL` | Servidor (build) | Opcional | `demo@ejemplo.com` | Opcional. |
| `LEGAL_STORAGE_REGION` | Servidor (build) | Opcional | `Unión Europea (Supabase)` | Opcional. |

3. Cuando termine el primer despliegue de la Web, copia su URL definitiva (`https://<tu-web>.vercel.app`), vuelve al proyecto **API** en Vercel, actualiza `MOS_WEB_ORIGIN` con esa URL y lanza un **Redeploy** de la API para que CORS autorice el dominio web.

---

## Paso 3. Configurar Supabase Auth, GitHub OAuth, Passkeys y CORS

Con ambos dominios de Vercel activos, completa estos ajustes manuales en el panel de Supabase (ver también [docs/auth-providers.md](auth-providers.md)):

### 1. Site URL y Redirect URLs

En Supabase → **Authentication → URL Configuration**:

- **Site URL:** `https://<tu-web>.vercel.app`
- **Redirect URLs** (añade las tres líneas, conservando tus URLs de `localhost:3000` si sigues trabajando en local):
  - `https://<tu-web>.vercel.app/auth/callback`
  - `https://<tu-web>.vercel.app/auth/callback?**`
  - `https://<tu-web>.vercel.app/auth/login?recovery=update`

### 2. GitHub OAuth (si `NEXT_PUBLIC_AUTH_PROVIDERS` incluye `github`)

En [GitHub Developer Settings](https://github.com/settings/developers) → tu OAuth App:

- **Homepage URL:** `https://<tu-web>.vercel.app`
- **Authorization callback URL:** mantén el callback de Supabase `https://<proyecto>.supabase.co/auth/v1/callback` *(no cambia al cambiar de dominio de Vercel)*.

### 3. Passkeys / WebAuthn (`webauthn_rp_id` y `webauthn_rp_origins`)

Marketing OS delega WebAuthn directamente a Supabase Auth (`auth.signInWithPasskey()`): no existe ningún `localhost` fijo en el código de la aplicación.

En Supabase → **Authentication → Passkeys** (o mediante Management API `PATCH /v1/projects/{ref}/config/auth`):

- Activa **Passkey authentication** (`passkey_enabled: true`).
- **`webauthn_rp_id`:** `<tu-web>.vercel.app` *(solo el hostname, sin `https://` ni puerto; si usas dominio propio, pon ese dominio)*.
- **`webauthn_rp_origins`:** `https://<tu-web>.vercel.app` *(Supabase rechaza `http://localhost:3000` en esta lista mientras el RP ID sea el dominio de Vercel; para probar passkeys en local vuelve a poner `localhost` como RP ID y origen)*.
- **`webauthn_rp_display_name`:** `Marketing OS`.

> **Aviso:** cambiar `webauthn_rp_id` después de crear passkeys invalida las credenciales emitidas para el RP ID anterior. Fíjalo al dominio final de la demo antes de registrar passkeys.

### 4. Comprobar CORS

La API autoriza automáticamente `http://localhost:3000`, `http://127.0.0.1:3000`, todos los orígenes listados en `MOS_WEB_ORIGIN` y la extensión Chrome/Edge en las rutas de ingesta. Verifica el preflight:

```bash
curl -i -X OPTIONS "https://<tu-api>.vercel.app/v1/chat" \
  -H "Origin: https://<tu-web>.vercel.app" \
  -H "Access-Control-Request-Method: POST"
# Debe devolver HTTP 204 y:
# access-control-allow-origin: https://<tu-web>.vercel.app
# access-control-expose-headers: x-vercel-ai-ui-message-stream, Retry-After
```

---

## Paso 4. Conectar el worker de tu PC (RTX 5060) a la API desplegada

Tu PC sigue encargándose de FFmpeg (NVENC), `faster-whisper`, QA de voz, importación de carpetas locales y compilación de sitios Astro. Solo hace conexiones salientes HTTPS a la API de Vercel (`apps/cli/src/config.ts` exige `https://` para cualquier API remota).

> **Consejo:** si también enlazas tu PC contra tu API local (`http://127.0.0.1:8787`), define un directorio de configuración separado con `MOS_CLI_CONFIG_DIR` para no sobrescribir tus credenciales locales.

1. Abre `https://<tu-web>.vercel.app/app/settings`, entra en **Dispositivos** y pulsa **Generar código de enlace** (8 caracteres, válido 15 minutos).
2. En tu PC, desde la raíz del repositorio:

**PowerShell (Windows):**

```powershell
$env:MOS_API_URL = "https://<tu-api>.vercel.app"
$env:MOS_CLI_CONFIG_DIR = "$env:USERPROFILE\.marketing-os-vercel"

# 1. Comprobar herramientas (Node 24, FFmpeg, Python + faster-whisper)
pnpm --filter @mos/cli start doctor

# 2. Enlazar el PC con el código de 8 caracteres (solo una vez)
pnpm --filter @mos/cli start link --code TU_CODIGO --name "PC-RTX-5060"

# 3. Seleccionar el negocio enlazado y sincronizar el workspace
pnpm --filter @mos/cli start init
pnpm --filter @mos/cli start sync

# 4. Dejar el worker ejecutándose durante toda la demo
pnpm --filter @mos/cli start worker
```

**Bash (macOS / Linux):**

```bash
export MOS_API_URL="https://<tu-api>.vercel.app"
export MOS_CLI_CONFIG_DIR="$HOME/.marketing-os-vercel"

pnpm --filter @mos/cli start doctor
pnpm --filter @mos/cli start link --code TU_CODIGO --name "PC-Worker"
pnpm --filter @mos/cli start init
pnpm --filter @mos/cli start sync
pnpm --filter @mos/cli start worker
```

### Mantener el worker activo durante la demo

- Deja esa ventana de terminal abierta mientras dure la demostración. El worker hace polling cada 2,5 s, renueva leases cada 15 s y reporta sus capacidades de hardware (GPU NVENC, Whisper, disco libre) cada 15 min.
- En **Configuración → Dispositivos** de la Web App debería aparecer **En línea** a los pocos segundos.
- En Windows, evita que el equipo entre en suspensión durante la demo (**Configuración → Sistema → Inicio/apagado y batería** → suspender = *Nunca* con corriente).
- Para consultar la cola en otra terminal con el mismo `MOS_CLI_CONFIG_DIR`:

  ```powershell
  $env:MOS_API_URL = "https://<tu-api>.vercel.app"
  $env:MOS_CLI_CONFIG_DIR = "$env:USERPROFILE\.marketing-os-vercel"
  pnpm --filter @mos/cli start status
  ```

---

## Paso 5. Worker de respaldo opcional en Google Colab

Si durante la demo tu PC no está disponible, el repositorio incluye un cuaderno listo para ejecutar el mismo worker en una sesión gratuita de **Google Colab**:

- Archivo: [`deploy/colab/marketing-os-worker.ipynb`](../deploy/colab/marketing-os-worker.ipynb)

### Cómo usarlo

1. Abre el cuaderno en [Google Colab](https://colab.research.google.com/) (desde GitHub `Aldeanoo/mediagent` → `deploy/colab/marketing-os-worker.ipynb`, o subiendo el archivo `.ipynb`).
2. Selecciona **Entorno de ejecución → Cambiar tipo de entorno de ejecución → GPU T4** (opcional; también funciona en CPU).
3. Ejecuta las celdas en orden:
   - **Celda 1:** comprueba GPU (`nvidia-smi`), CPU y disco.
   - **Celda 2:** monta Google Drive opcionalmente para acceder a carpetas de grabaciones en solo lectura.
   - **Celda 3:** instala Node.js 24, `pnpm@12.8.1` y FFmpeg (compilación estática con NVENC/libass/zscale o respaldo `apt-get`).
   - **Celda 4:** clona `github.com/Aldeanoo/mediagent` (o usa una copia en Drive) e instala dependencias Node y Python (`faster-whisper`).
   - **Celda 5:** ejecuta `marketing-os doctor`.
   - **Celda 6:** solicita `MOS_API_URL` (desde **Secretos de Colab** o `input()`) y el código de enlace de un solo uso (con `getpass`, sin guardarlo ni imprimirlo) y enlaza + sincroniza el dispositivo.
   - **Celda 7:** arranca el bucle `marketing-os worker` contra la API HTTPS.

> **Cumplimiento de términos de Google Colab:** el cuaderno **no** levanta servidores web ni túneles/SSH. Únicamente realiza peticiones HTTPS salientes a tu API y a Supabase Storage.

---

## Plan de contingencia: Cloudflare Tunnel (respaldo de emergencia)

Si Vercel o el despliegue remoto sufren algún problema justo antes de presentar, puedes exponer tu instancia local en segundos sin crear cuenta usando `cloudflared` (Quick Tunnels):

1. Instala `cloudflared` (`winget install Cloudflare.cloudflared` en Windows o `brew install cloudflared` en macOS).
2. Arranca la **API local** en una terminal (`pnpm --filter @mos/api start`) y expón el puerto `8787` en otra:

   ```bash
   cloudflared tunnel --url http://127.0.0.1:8787
   ```

   Copia la URL generada (`https://<api-aleatoria>.trycloudflare.com`).
3. Arranca la **Web local** apuntando a ese túnel de la API y expón el puerto `3000`:

   **PowerShell (Windows):**

   ```powershell
   $env:NEXT_PUBLIC_API_MOCK = "0"
   $env:NEXT_PUBLIC_API_URL = "https://<api-aleatoria>.trycloudflare.com"
   pnpm --filter @mos/web dev
   ```

   En otra terminal:

   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```

   Copia la URL generada (`https://<web-aleatoria>.trycloudflare.com`).
4. Reinicia la API local con `MOS_WEB_ORIGIN=https://<web-aleatoria>.trycloudflare.com` (y añade `https://<web-aleatoria>.trycloudflare.com/auth/callback` en Supabase Auth si vas a iniciar sesión durante la demo).
   - *Atajo sin Supabase:* si solo necesitas mostrar la interfaz y flujos en modo demostración, arranca únicamente `NEXT_PUBLIC_API_MOCK=1 pnpm --filter @mos/web dev` y ejecuta `cloudflared tunnel --url http://localhost:3000`.

> Las URLs `*.trycloudflare.com` son temporales y cambian si reinicias `cloudflared`. Úsalas solo como respaldo de emergencia.

---

## Lista de verificación previa a la demo

- [ ] Las 14 migraciones (`001`–`014`) están aplicadas en Supabase y el proyecto no está pausado.
- [ ] El bucket privado `marketing-os` (50 MiB, `Public = false`) existe en Supabase Storage.
- [ ] `https://<tu-api>.vercel.app/v1/health` devuelve `{"ok":true}` y `/v1/chat/status` devuelve `"available":true`.
- [ ] `MOS_WEB_ORIGIN` en el proyecto API de Vercel coincide exactamente con `https://<tu-web>.vercel.app` (sin barra final) y el preflight `OPTIONS` responde `204`.
- [ ] `MOS_CHAT_SIGNING_SECRET` está definido en la API para que las propuestas de chat sobrevivan entre instancias serverless.
- [ ] En Supabase Auth están configurados **Site URL**, **Redirect URLs** (`/auth/callback`, `/auth/callback?**`, `/auth/login?recovery=update`) y, si usas passkeys, `webauthn_rp_id` + `webauthn_rp_origins`.
- [ ] El acceso (correo/contraseña, enlace mágico, invitado, passkey o GitHub OAuth) inicia sesión correctamente en `https://<tu-web>.vercel.app/auth/login`.
- [ ] El worker de tu PC (`pnpm --filter @mos/cli start worker`) está ejecutándose, sin suspensión del equipo, y aparece **En línea** en **Configuración → Dispositivos**.
- [ ] El chat lateral (`Ctrl+J`) responde con streaming fluido y la investigación de onboarding con IA transmite eventos SSE en vivo.
- [ ] Tienes probado al menos un ciclo completo (importación desde carpeta local → preview 720p → corrección → «Usar esta versión» → alta calidad) antes de la presentación.

---

## Límites conocidos del plan gratuito

| Componente | Límite o restricción | Impacto y mitigación |
| --- | --- | --- |
| **Vercel Hobby** | Uso estrictamente **no comercial** (evaluación, hackathon y demos personales). | Apto para la demo del Deskathon; migra a Pro para uso comercial. |
| **Duración de funciones API** | `maxDuration: 60` s en `apps/api/vercel.json` (con Fluid Compute en Hobby admite hasta `300` s si necesitas ampliarlo). | Suficiente para streaming del chat MiniMax y onboarding SSE. Los renders largos corren siempre en el worker del PC/Colab, nunca en Vercel. |
| **Tamaño de cuerpo en Vercel (4,5 MB) y ausencia de `ffprobe` en serverless** | Las subidas de archivos van del navegador directamente a Supabase Storage mediante URL firmada, pero `POST /v1/businesses/:id/assets/complete` ejecuta `ffprobe` en el servidor de la API y devolverá `503 probe_unavailable` en Vercel al no incluir el binario `ffprobe`. | Para la demo real, importa el material desde tu carpeta local mediante el **worker del PC** (`import_path` / `marketing-os sync`), que ejecuta `ffprobe` localmente y registra los metadatos en la API. |
| **Estado en memoria en serverless** | Las cuotas de chat (`createChatLimiter`) viven en memoria por instancia y las propuestas usan `MOS_CHAT_SIGNING_SECRET`. | Configura siempre `MOS_CHAT_SIGNING_SECRET` y usa Supabase (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`), nunca `MemoryRepo`. |
| **Supabase Free** | Objetos en Storage de hasta **50 MiB** (`MAX_UPLOAD_BYTES`); los proyectos inactivos se pausan tras 7 días. | Los originales > 50 MiB permanecen en tu PC (solo se suben proxies/previews ≤ 50 MiB). Abre el proyecto antes de la demo para confirmar que está activo. |
| **Cómputo Modal en serverless** | En `api/index.ts` no se arranca `compute.start()` (`setInterval`). | Todos los trabajos de medios y Website Studio se procesan a través del worker enlazado (`PC` o `Colab`). |

---

[← Índice de documentación](README.md) · [Instalación local y `.env`](guia-de-uso/02-instalacion.md) · [Proveedores de acceso y OAuth](auth-providers.md)
