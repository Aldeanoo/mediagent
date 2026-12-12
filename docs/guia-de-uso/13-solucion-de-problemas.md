# 13. Solución de problemas

Esta guía recoge los fallos reales más frecuentes al instalar y usar Marketing OS, su causa exacta en el código y los comandos para resolverlos.

## 1. Puertos ocupados (`8787` o `3000`)

**Síntoma:** al arrancar `@mos/api` o `@mos/web` aparece `EADDRINUSE` (`address already in use`) en `8787` o `3000`.

**Solución:**

1. Comprueba qué proceso está usando el puerto:

**PowerShell (Windows):**

```powershell
Get-NetTCPConnection -LocalPort 8787,3000 -ErrorAction SilentlyContinue | Select-Object LocalPort, State, OwningProcess
```

**Bash (macOS / Linux):**

```bash
lsof -i :8787 -i :3000
```

2. Detén el proceso duplicado (`Stop-Process -Id <PID>` en PowerShell o `kill <PID>` en bash), **o bien** cambia de puerto:
   - Para la API: define `PORT=8788` en `.env` y actualiza `NEXT_PUBLIC_API_URL=http://localhost:8788`. *(Ten en cuenta que la extensión de Chrome/Edge tiene los permisos de host fijados al puerto `8787`, así que para usar la extensión mantén la API en `8787`.)*
   - Para la Web App: `pnpm --filter @mos/web dev -- -p 3001` (y ajusta `MOS_WEB_ORIGIN=http://localhost:3001` en `.env`).

## 2. Extensión no detectada o emparejamiento rechazado

**Síntoma A — La web muestra «No detectada» en Configuración → Extensión:**

1. Comprueba que cargaste **`<repo>/extension/marketing-os`** tras ejecutar `pnpm extension:release` y **no** una carpeta distinta sin `"key"` en el manifiesto. En `chrome://extensions` o `edge://extensions`, el ID visible debe ser exactamente **`boaceooedcmicgcmfklgcomgafdhddbc`** (a menos que hayas definido `NEXT_PUBLIC_EXTENSION_ID`).
2. Comprueba que abres la Web App en `http://localhost:3000` o `http://127.0.0.1:3000` (son los dos orígenes permitidos en `externally_connectable`).
3. Si actualizaste la extensión, pulsa **Recargar** en la ficha del navegador y luego **Comprobar estado** en la web.

**Síntoma B — Emparejamiento rechazado (`400 invalid_link_code` — «El código no es válido, caducó o ya se usó.»):**

- Los códigos de emparejamiento de la extensión (y los de `marketing-os link`) son de **un solo uso** y caducan a los **10 minutos** (`600 s`).
- **Solución:** vuelve a **Configuración → Extensión**, pulsa **Generar código**, pégalo en **Configuración** de la extensión y pulsa **Emparejar** antes de 10 minutos.
- Si fallaste más de 20 intentos en un minuto, recibirás `429 link_rate_limited` (*«Demasiados intentos. Espera un minuto.»*): espera 60 segundos y genera un código nuevo.

## 3. Cuota o indisponibilidad de MiniMax (`429` / `503`)

| Error HTTP / código | Mensaje exacto | Causa y qué hacer |
| --- | --- | --- |
| `503 minimax_unavailable` | *«La API de MiniMax no está configurada.»* | Falta `MINIMAX_API_KEY` en el `.env` de `@mos/api`. Añádela, reinicia la API y verifica con `GET /v1/chat/status`. |
| `429 chat_rate_limited` | *«Has alcanzado el límite de mensajes. Vuelve a intentarlo en X min.»* | Has superado alguna cuota (`MOS_CHAT_ANON_PER_HOUR`, `MOS_CHAT_USER_PER_DAY`, `MOS_CHAT_AUTH_IP_PER_DAY` o `MOS_CHAT_GLOBAL_PER_HOUR`). Espera los segundos indicados en la cabecera `Retry-After` o ajusta la variable en `.env` (si administras el servidor) y reinicia la API. |
| `503 planner_unavailable` / `planner_invalid` | *«El asistente de edición no está configurado…»* | Ocurre al pedir una revisión automática sin MiniMax o ante un fallo del proveedor. Usa el bloque desplegable **Usar un plan de edición manual** en la ficha de la pieza para continuar sin depender de MiniMax. |
| `410 proposal_expired` / `409 proposal_stale` | *«La propuesta caducó…»* / *«El negocio cambió…»* | Las propuestas firmadas caducan a los **15 minutos** (o si reiniciaste la API sin fijar `MOS_CHAT_SIGNING_SECRET`, o si el negocio cambió). Pide una propuesta nueva en el chat. |

## 4. Migraciones pendientes en Supabase (`PGRST202` / `42P01`)

**Síntoma:** la API devuelve `503 database_unavailable` (*«Comprueba la conexión y las migraciones de Supabase.»*) y en los logs del servidor aparece **`PGRST202`** (función RPC no encontrada, como `mos_clock`, `mos_claim_device`, `mos_redeem_link` o `mos_commit_ops`) o **`42P01`** (tabla inexistente, como `rule_attachments` o `analytics_integrations`), o faltan las capacidades de dispositivos (`009`).

**Solución:**

1. Comprueba que se hayan aplicado las **11 migraciones** de `supabase/migrations/` en orden exacto (`001_schema.sql` hasta `011_device_extension_metadata.sql`, **incluidas tanto `008_analytics_ingest.sql` como `009_content_intake.sql`**).
2. Si tienes `SUPABASE_DB_URL` configurada en `.env`, ejecuta desde la raíz:

```bash
pnpm --filter @mos/api db:migrate
```

3. Si usas el **SQL Editor** de Supabase, ejecuta las migraciones que te falten en orden y recarga el esquema de PostgREST si fuera necesario (`NOTIFY pgrst, 'reload schema';`).

## 5. Límite de 50 MB en Supabase Storage

**Síntoma:** al subir un vídeo desde el navegador recibes `400 validation_error` (*«El archivo supera el límite de 50 MB y debe quedarse en el espacio de trabajo local.»*), o un máster / ZIP aparece marcado como **Solo local**.

**Causa:** el bucket privado `marketing-os` en el plan gratuito de Supabase tiene un tope de **50 MiB** (`52.428.800` bytes) por archivo (`MAX_UPLOAD_BYTES`).

**Solución:**

- **Para grabar e importar vídeos 4K o pesados:** no los subas desde el navegador. Enlaza tu equipo con `marketing-os link`, arranca `marketing-os worker` y usa **Subir contenido → Usar carpeta del dispositivo** (ver [04. Material y carpetas fuente](04-material.md#vía-2-usar-una-carpeta-del-equipo-vinculado-sin-doble-subida)).
- **Para másteres finales o ZIPs mayores de 50 MiB:** el archivo se genera y verifica igualmente, pero permanece en tu disco en `workspaces/<slug>/` (por eso la interfaz muestra **Solo local**).
- **Para imágenes en reglas:** el límite específico es **10 MB** (`400 file_too_large`).

## 6. Fallo en el callback OAuth (`/auth/callback?error=callback`)

**Síntoma:** al iniciar sesión con Google, Discord u otro proveedor OAuth vuelves a `/auth/login?error=callback` (o `?error=cancelled` si cerraste el consentimiento).

**Qué comprobar paso a paso:**

1. **Dos callbacks distintos (el error más común):**
   - En la **consola del proveedor** (Google, Discord, GitHub, etc.), el Redirect URI debe ser el de Supabase: `https://<tu-proyecto>.supabase.co/auth/v1/callback`.
   - En **Supabase → Authentication → URL Configuration → Redirect URLs**, debes autorizar el de Marketing OS: `http://localhost:3000/auth/callback` (y `http://localhost:3000/auth/callback?**` si valida parámetros) además de `http://localhost:3000/auth/login?recovery=update` (y sus equivalentes `https://` en producción).
2. **Mismo navegador para PKCE:** abre siempre el enlace de confirmación o enlace mágico en el mismo navegador desde el que iniciaste el flujo.
3. **Variable leída al compilar:** si modificaste `NEXT_PUBLIC_AUTH_PROVIDERS` en `.env`, reinicia `pnpm --filter @mos/web dev` (o vuelve a compilar en producción).
4. **Modo demo activo por error:** si ves los campos de login desactivados con el aviso *«Estás en modo demostración»*, cambia `NEXT_PUBLIC_API_MOCK=0` en `.env` y reinicia Next.js.

## 7. Otros problemas frecuentes (vídeo, sincronización y Windows)

| Síntoma | Causa y solución rápida |
| --- | --- |
| **`marketing-os sync` sale con código `2`** | Hay un conflicto de versión entre local y servidor. Revisa el registro y resuélvelo con `pnpm --filter @mos/cli start sync --resolve local\|remote --entity <tipo> --id <id> --remote-version <n>`. |
| **HTTP `409 version_conflict`** | Otra pestaña o dispositivo actualizó el registro. Pulsa **Cargar versión actual** (o vuelve a leer la pieza) y reaplica tu cambio. |
| **NVENC falla aunque FFmpeg lo liste** | El motor hace una prueba real de 1 s (`check_hardware`) y cambia automáticamente a `libx264` en CPU. CUDA para Whisper se gestiona aparte; fuerza CPU con `MOS_WHISPER_DEVICE=cpu`. |
| **HDR HLG se ve lavado o apagado** | Verifica que tu FFmpeg incluye `zscale` y `libass` y que el original conserva metadatos de color (`ffprobe -v error -select_streams v:0 -show_entries stream=color_space,color_transfer,color_primaries <archivo>`). |
| **Turbopack se queda esperando en Windows** | Arranca la Web App con Webpack: `pnpm --filter @mos/web dev --webpack`. |
| **Rutas demasiado largas (`ENAMETOOLONG`) en Windows** | Define `MOS_WORKSPACES_DIR=C:\mos-ws` (una ruta absoluta corta) en `.env`. |
| **Epidemic Sound devuelve `401`** | Define `MOS_DEMO_NO_MUSIC=1` en `.env` o usa pistas locales en `workspaces/<slug>/music/`. |

Para más comandos de diagnóstico técnico consulta [Diagnóstico](../troubleshooting.md).

---

[← 12. Configuración y temas](12-configuracion-y-temas.md) · [Índice](00-indice.md) · Siguiente: [14. Seguridad y privacidad →](14-seguridad-y-privacidad.md)
