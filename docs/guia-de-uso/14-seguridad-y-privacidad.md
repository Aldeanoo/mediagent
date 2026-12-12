# 14. Seguridad y privacidad

Marketing OS separa estrictamente lo que vive en tu servidor, lo que se queda en tu disco local y lo que llega al navegador. Esta guía resume las garantías reales implementadas en el código y las buenas prácticas que debes seguir al desplegarlo.

## 1. Claves y secretos únicamente en servidor

- **Separación de variables de entorno:** `apps/web/next.config.ts` (`lib/root-env.ts`) solo reenvía al navegador variables con prefijo `NEXT_PUBLIC_*` (más `SUPABASE_URL` y `SUPABASE_ANON_KEY` como respaldo público).
- **Nunca en el navegador ni en Git:**
  - `SUPABASE_SERVICE_ROLE_KEY` y `SUPABASE_DB_URL` permanecen exclusivamente en `@mos/api`.
  - `MINIMAX_API_KEY` y `MOS_CHAT_SIGNING_SECRET` solo se leen en `@mos/api`; el navegador habla con `POST /v1/chat` sin conocer la clave del proveedor. Además, el servidor redacta automáticamente cualquier coincidencia de `MINIMAX_API_KEY` si apareciera en la etiqueta del modelo.
  - Las credenciales de **Umami** (`apiKey`, `token`, `password`) se guardan en la columna `analytics_integrations.secrets` (excluida de los permisos `SELECT` del rol `authenticated`) o en `analytics/integrations.secret.json` en local, y nunca se devuelven al cliente web.
  - La clave privada RSA-2048 usada para firmar el ID fijo de la extensión no se versiona en Git.
- **Modo `MOS_DEV_TOKEN` acotado:** el token de prueba en memoria exige al menos 32 caracteres y la API se niega a arrancar con él si escucha fuera de loopback (`127.0.0.1` / `::1`) o si hay credenciales de Supabase configuradas.

## 2. Originales de solo lectura y protección del disco local

- **Nunca se modifican tus grabaciones:** las carpetas fuente autorizadas son estrictamente de solo lectura. Todos los derivados (proxies, hojas de contacto, transcripciones, vistas previas, másteres y adjuntos de reglas) se escriben únicamente dentro de `workspaces/<slug>/`.
- **Control estricto de rutas (`MOS_IMPORT_ROOTS`):** tanto el worker como el MCP verifican cada carpeta antes de leerla y rechazan automáticamente:
  - Enlaces simbólicos y archivos con enlaces duros (`nlink > 1`).
  - Carpetas protegidas (`.ssh`, `.aws`, `.gnupg`, `.azure`, `.kube`, `.config`, `.local`, `.git`, `.env*`, keychains y credenciales).
  - Raíces de unidad y directorios del sistema operativo.
- **Credenciales de la CLI protegidas por usuario:** `~/.marketing-os/credentials.json` guarda el token revocable del dispositivo con permisos `0700`/`0600` en macOS/Linux y con una ACL restringida a tu usuario (`icacls.exe /inheritance:r`) en Windows. En Postgres solo se guarda el **hash** del token y del código de enlace.

## 3. Privacidad de la extensión de navegador (sin cookies ni contraseñas)

La extensión `@mos/browser-extension` está diseñada para leer únicamente contadores y métricas públicas o de tus paneles de estadísticas ya abiertos, con múltiples barreras técnicas:

- **Sin permiso `cookies`:** el manifiesto (`apps/browser-extension/manifest.json`) **no solicita** acceso a cookies; solo declara `storage`, `alarms`, `tabs`, `scripting` y `notifications`.
- **Entorno aislado y limpieza de datos sensibles:** el script lector se ejecuta en mundo aislado (`chrome.scripting.executeScript`), no accede a variables globales del sitio y filtra cualquier clave JSON que contenga `token`, `cookie`, `secret`, `password`, `credential`, `csrf`, `authorization`, `auth`, `session`, `tracking`, `logging`, `config`, `streamingData`, `video_versions` o `url_list`.
- **Sin contraseñas, pies de foto ni mensajes:** si detecta un campo de contraseña, un muro de acceso (`login_wall`) o un CAPTCHA, la extensión detiene de inmediato las lecturas de esa red, cierra la pestaña temporal y te avisa para que actúes manualmente.
- **Comunicación estrictamente local:** las peticiones a la API usan `credentials: "omit"`, `redirect: "error"` y `cache: "no-store"`, y solo se permiten contra `http://127.0.0.1:8787` o `http://localhost:8787`. Los mensajes externos desde la web se restringen a `http://localhost:3000` y `http://127.0.0.1:3000`, y `chrome.storage.local` fija `TRUSTED_CONTEXTS`.
- **Revocación instantánea:** puedes pulsar **Desemparejar** en la extensión (elimina token, alarma e historial local) o **Revocar acceso** en **Configuración → Extensión**.

## 4. Control de acceso en Supabase, Storage privado y Website Studio

- **RLS multi-organización:** las políticas de Row Level Security (`001` y endurecidas en `005` bajo `mos_internal`) restringen las lecturas directas de Supabase y Realtime únicamente a miembros de la organización propietaria del negocio. Todas las escrituras pasan por la API Hono.
- **Storage privado con enlaces efímeros:** el bucket `marketing-os` es privado. Todas las URLs firmadas de lectura caducan a los **2 minutos**. Las subidas validan tamaño, tipo MIME/magic bytes, `ffprobe` y hash **SHA-256** antes de registrarse; el worker verifica tamaño y SHA-256 al descargar originales remotos y borra sus copias temporales al cerrar el intento.
- **ZIP limpio de Website Studio:** el paquete descargable de Astro se empaqueta desde una lista blanca de entradas del proyecto (`src`, `public`, `dist`, `astro.config.mjs`, `tsconfig.json`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `README.md`) y excluye siempre `.env`, secretos y `node_modules`.
- **Páginas legales en despliegue público:** si despliegas la Web App públicamente, completa las variables de servidor `LEGAL_CONTROLLER_NAME`, `LEGAL_CONTROLLER_ADDRESS`, `LEGAL_CONTACT_EMAIL` y `LEGAL_STORAGE_REGION` usadas por `/legal/terminos`, `/legal/privacidad`, `/legal/cookies` y `/legal/aviso-legal`.

Consulta también la nota técnica de [Seguridad](../security.md) y el informe de [Auditoría](../audit-hardening.md).

---

[← 13. Solución de problemas](13-solucion-de-problemas.md) · [Volver al Índice](00-indice.md)
