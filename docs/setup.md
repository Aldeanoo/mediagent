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

1. En un proyecto Supabase aplica las 13 [migraciones](../supabase/README.md) en orden (`001_schema.sql` a `013_version_uploads.sql`, incluidas `008_analytics_ingest.sql` y `009_content_intake.sql`), mediante el SQL Editor o mediante `pnpm --filter @mos/api db:migrate` con `SUPABASE_DB_URL` conectado directamente o por el pooler en modo sesión. Para actualizar un proyecto que ya tiene `001`–`010`, aplica `011_device_extension_metadata.sql` (o `supabase/migrations/apply-settings.sql`) y después `012_data_read_indexes.sql` (o `supabase/migrations/apply-perf.sql`) y `013_version_uploads.sql`, que registra las reservas de los vídeos subidos como versión. En Storage crea un bucket privado llamado `marketing-os` con límite de 500 MiB por archivo, el tamaño máximo de un vídeo subido como versión. El límite global de subida del proyecto debe admitir ese tamaño ([Supabase](../supabase/README.md)). Comprueba que `SUPABASE_STORAGE_BUCKET` coincida.
2. Configura `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` en el `.env` raíz. La Web App usa la URL y la clave pública desde `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` cuando están definidas, o sus equivalentes de servidor para esos dos valores. Para habilitar botones OAuth sociales en `/auth/login` y `/auth/register`, define `NEXT_PUBLIC_AUTH_PROVIDERS` (por ejemplo `google,discord`) y `NEXT_PUBLIC_SITE_URL` según la [guía de proveedores de acceso](auth-providers.md). La URL local de la API por defecto es `http://localhost:8787`. Usa la clave de servicio solo en el servidor.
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

El API local escucha en loopback. Desde **Configuración** solicita el código del negocio y ejecuta la [secuencia de enlace y worker](../apps/cli/README.md). El worker enlazado también procesa los vídeos que se suben como versión desde Estudio. Sin él, la pieza se queda en **Procesando vídeo**. Si ya tienes un negocio local, registra su mismo `business.id` mediante la API antes de enlazar para poder sincronizarlo. [Alta y ejecución local](../apps/api/README.md).

## Asistente MiniMax y prueba abierta

La ruta `/app/chat` admite visitas sin cuenta y usa el ejemplo de Pizzeria Fuoco Lento. En la aplicación, abre el asistente desde la cabecera o con **Ctrl+J**. Las propuestas de la demo se confirman como ensayo. Con una sesión y un negocio activo, el botón de confirmación aplica el cambio al negocio.

En despliegue, configura `MINIMAX_API_KEY` únicamente en el entorno de ejecución de `@mos/api`. Configura `NEXT_PUBLIC_API_URL` con la URL HTTPS de Hono y `MOS_WEB_ORIGIN` con el origen HTTPS de la web. Asegúrate de que el proxy entregue SSE sin buffering y permita hasta 75 segundos para la respuesta. Tanto la web en modo conectado como la web con fixtures usan Hono para el chat.

| Variable del servidor | Valor por defecto | Uso |
| --- | --- | --- |
| `MINIMAX_API_KEY` | Vacío | Credencial de MiniMax en el servidor desplegado. |
| `MINIMAX_MODEL` | `MiniMax-M4` (chat) / `MiniMax-M3.1-Flash` (`/revise`) | Identificador enviado al proveedor. Si se define, se aplica a ambos flujos. |
| `MINIMAX_MODEL_LABEL` | `MiniMax M4` | Etiqueta visible del asistente. Ajústala si se cambia el modelo. |
| `MINIMAX_BASE_URL` | `https://api.minimax.io/v1` | Endpoint compatible con Chat Completions. |
| `MINIMAX_FUNCTION_TOOLS` | `1` | Usa `0` para un modelo que solo acepte texto. En ese caso el asistente responde con contexto recuperado en servidor. |
| `MOS_CHAT_ANON_PER_HOUR` | `20` | Mensajes de demo por IP cada hora. |
| `MOS_CHAT_USER_PER_DAY` | `100` | Mensajes por usuario o dispositivo cada 24 horas. |
| `MOS_CHAT_AUTH_IP_PER_DAY` | `200` | Mensajes autenticados por IP cada 24 horas. |
| `MOS_CHAT_GLOBAL_PER_HOUR` | `300` | Mensajes totales por instancia cada hora. |
| `MOS_CHAT_MAX_INPUT_CHARS` | `4000` | Caracteres del último mensaje. El historial enviado tiene un máximo de seis veces este valor y el cuerpo un límite de 192 KiB. |
| `MOS_CHAT_MAX_OUTPUT_TOKENS` | `3072` | Presupuesto de generación por respuesta, incluido el razonamiento. |
| `MOS_CHAT_TRUSTED_IP_HEADER` | Vacío | Cabecera de IP única escrita por el proxy de confianza. Si se configura, el proxy debe sobrescribirla y el acceso directo a la API debe quedar restringido a través de ese proxy. |
| `MOS_CHAT_SIGNING_SECRET` | Aleatorio por proceso | Secreto independiente para validar propuestas. Configura el mismo valor en todas las réplicas para que las propuestas sobrevivan a reinicios o balanceo. |

Con una instancia de Hono, los contadores se mantienen en memoria y se reinician al reiniciar el proceso. Para varias réplicas configura también límites compartidos en el proxy. `GET /v1/chat/status` indica si la clave está configurada. La prueba E2E ejecuta Hono y un proveedor MiniMax simulado en loopback. [API de chat](api.md) · [Referencia oficial de MiniMax](https://platform.minimax.io/docs/api-reference/text-openai-api).

Para verificar un build con la suite E2E, compila la web con `NEXT_PUBLIC_API_MOCK=1` y `NEXT_PUBLIC_API_URL=http://127.0.0.1:13106`. Ejecuta `pnpm test:e2e` con `E2E_USE_BUILD=1`. Si cambias `E2E_CHAT_PORT`, usa ese puerto también en la URL de compilación.

## Analíticas gratuitas y Umami

Desde **Analíticas → Redes sociales** puedes subir informes CSV o XLSX. Empareja la extensión desde **Configuración → Extensión**. Para activar el respaldo, instala las dependencias Python del trabajador y mantén el trabajador local enlazado y en ejecución. En modo local, configura `MOS_WORKSPACES_DIR` para guardar las instantáneas de negocios registrados con el mismo ID que el workspace. La configuración de Umami Cloud (plan Hobby gratuito) y Umami autoalojado se documenta en las [guías de analíticas](analytics-providers.md).

## Agente local y Deska

El agente puede trabajar sin cuenta a través de MCP. Usa la configuración de [.mcp.json](../.mcp.json) o regístrala manualmente en tu cliente stdio. El MCP carga el `.env` raíz si existe. Elige la carpeta del repo como directorio de trabajo y llama a `list_businesses`. Para importar, registra solo una carpeta autorizada mediante `add_source_folder`. [Referencia MCP](mcp-tools.md).

Cómo cargar el panel en Deska: ejecuta `pnpm panel:release` y carga la carpeta `extension/deska-panel` (**Marketplace → Yours → My panels → Create a panel → Load a folder**), añádelo al canvas y permite su MCP. Para reproducir un vídeo en pruebas locales con medios generados por `get_panel_snapshot`, también puedes cargar directamente [la carpeta fuente del panel](../apps/deska-panel/) (ya libre del banco de pruebas) o apuntar `MOS_PANEL_DIR` a la carpeta cargada y enviar después el snapshot con las acciones del panel. [Carga, recarga y decisiones](../apps/deska-panel/README.md).
