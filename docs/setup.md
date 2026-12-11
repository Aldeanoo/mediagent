# Configuración

Ejecuta los comandos desde la raíz salvo que se indique otro directorio. El [manifiesto raíz](../package.json) admite Node 22 o superior y fija pnpm 12.8.1. La referencia para desarrollo y pruebas es Node 24. Para procesar medios, instala FFmpeg 9 y FFprobe en PATH, con filtros zscale y libass. NVENC y CUDA son opcionales. Usa un Python compatible con las dependencias del adaptador, con espacio para descargar el modelo de Whisper.

```powershell
node --version
pnpm --version
ffmpeg -version
ffprobe -version
pnpm install --frozen-lockfile
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Solo para transcribir y ejecutar los controles de voz, instala las dependencias con el mismo intérprete que va a usar el worker. [Adaptador Python](../workers/local/README.md#adaptador-de-python).

```powershell
python -m pip install -r workers/local/python/requirements.txt
```

## Web App con fixtures

```powershell
$env:NEXT_PUBLIC_API_MOCK = '1'
pnpm --filter @mos/web dev
```

Abre `http://localhost:3000`. La interfaz identifica los datos de demostración y usa recursos incluidos en el repo. Para volver al modo conectado, reinicia Next con `NEXT_PUBLIC_API_MOCK=0`. [Configuración de la Web App](../apps/web/README.md).

## API y Web App con Supabase

1. En un proyecto Supabase aplica las [migraciones](../supabase/README.md) en orden (`001` a `008_analytics_ingest.sql`), mediante el SQL Editor o mediante `pnpm --filter @mos/api db:migrate` con `SUPABASE_DB_URL` conectado directamente o por el pooler en modo sesión. En Storage crea un bucket privado llamado `marketing-os` con límite de 50 MiB por archivo. Comprueba que `SUPABASE_STORAGE_BUCKET` coincida.
2. Configura `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` en el `.env` raíz. La Web App usa la URL y la clave pública desde `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` cuando están definidas, o sus equivalentes de servidor para esos dos valores. La URL local de la API por defecto es `http://localhost:8787`. Usa la clave de servicio solo en el servidor.
3. Deja `NEXT_PUBLIC_API_MOCK=0` y arranca cada servicio en una terminal. Registra la cuenta en la Web App. Si Supabase exige confirmación por correo, confírmala y entra antes de crear un negocio o cargar el seed SQL para ese usuario.

```powershell
pnpm --filter @mos/api start
```

```powershell
pnpm --filter @mos/web dev
```

```powershell
Invoke-RestMethod http://127.0.0.1:8787/v1/health
```

El API local escucha en loopback. Desde **Configuración** solicita el código del negocio y ejecuta la [secuencia de enlace y worker](../apps/cli/README.md). Si ya tienes un negocio local, registra su mismo `business.id` mediante la API antes de enlazar para poder sincronizarlo. [Alta y ejecución local](../apps/api/README.md).

## Analíticas gratuitas y Umami

Desde **Analíticas → Redes** puedes subir informes CSV o XLSX. Empareja la extensión desde **Configuración → Extensión**. Para activar el respaldo, instala las dependencias Python del trabajador y mantén el trabajador local enlazado y en ejecución. En modo local, configura `MOS_WORKSPACES_DIR` para guardar las instantáneas de negocios registrados con el mismo ID que el workspace. La configuración de Umami Cloud (plan Hobby gratuito) y Umami autoalojado se documenta en las [guías de analíticas](analytics-providers.md).

## Agente local y Deska

El agente puede trabajar sin cuenta a través de MCP. Usa la configuración de [.mcp.json](../.mcp.json) o regístrala manualmente en tu cliente stdio. El MCP carga el `.env` raíz si existe. Elige la carpeta del repo como directorio de trabajo y llama a `list_businesses`. Para importar, registra solo una carpeta autorizada mediante `add_source_folder`. [Referencia MCP](mcp-tools.md).

En Deska, usa **Load a folder** y elige [la carpeta del panel](../apps/deska-panel/). Para reproducir un vídeo, el panel debe cargar la versión de su carpeta que ya incluye los medios generados por `get_panel_snapshot`. Envía después el snapshot con las acciones del panel. [Carga, recarga y decisiones](../apps/deska-panel/README.md).
