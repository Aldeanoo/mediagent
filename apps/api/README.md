# API de Marketing OS

Servidor Hono en Node.js 24. Implementa `API_ROUTES` de `@mos/schemas`. El servidor usa Supabase para persistir datos, verificar sesiones y firmar archivos. La web y la CLI usan las mismas rutas.

## Arranque desde la raíz

```sh
pnpm install --frozen-lockfile
pnpm --filter @mos/api start
pnpm --filter @mos/cli start --help
pnpm -r typecheck
pnpm -r test
```

Por defecto, la API escucha en `http://127.0.0.1:8787`. El origen `http://localhost:3000` tiene acceso por CORS. `GET /v1/health` es público y devuelve `{"ok":true}`. Las rutas protegidas aceptan `Authorization: Bearer <token>`.

```powershell
Invoke-RestMethod http://127.0.0.1:8787/v1/health
```

| Variable en el `.env` de la raíz | Uso |
| --- | --- |
| `SUPABASE_DB_URL` | URI opcional para ejecutar el comando de migración por Postgres. |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Verificación de tokens de usuario mediante Supabase Auth. |
| `SUPABASE_SERVICE_ROLE_KEY` | Credencial exclusiva del servidor para PostgREST y el bucket privado. |
| `STORAGE_PROVIDER`, `SUPABASE_STORAGE_BUCKET` | Valores predeterminados `supabase` y `marketing-os`. El bucket privado tiene un límite de 50 MB por archivo. |
| `MOS_FFPROBE` | Ejecutable opcional. Por defecto usa `ffprobe` del PATH del servidor para validar subidas. |
| `MINIMAX_API_KEY` | Habilita el chat. La ruta devuelve `503 minimax_unavailable` si falta. |
| `MINIMAX_BASE_URL`, `MINIMAX_MODEL` | Opcionales. Valores por defecto `https://api.minimax.io/v1` y `MiniMax-M3.1-Flash`. [Compatibilidad OpenAI de MiniMax](https://platform.minimax.io/docs/api-reference/text-openai-api.md) |
| `PORT`, `MOS_API_HOST`, `MOS_WEB_ORIGIN`, `MOS_LINK_VERIFY_URL` | Puerto, interfaz, origen web adicional y URL que acompaña el código de enlace. |
| `MOS_DEV_TOKEN` | Token elegido por el operador, de 32 caracteres o más, para ejecutar en memoria sin Supabase Auth. Requiere que la API escuche en loopback. |
| `MOS_API_URL`, `MOS_WORKSPACES_DIR`, `MOS_WORKSPACE_ADAPTER`, `MOS_PYTHON` | URL de la API, raíz local de espacios, módulo de sincronización e intérprete de la CLI. |
| `YOUTUBE_API_KEY` | Opcional y gratuita (YouTube Data API v3) para estadísticas públicas de canal y vídeos en `/app/analytics`. |
| `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI` | Opcionales para OAuth de Instagram/Facebook (Meta Graph API). Si faltan, la API responde «Falta configurar la app» y sigue activa la importación CSV nativa. |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI` | Opcionales para OAuth de TikTok (Login Kit / Display API v2). Si faltan, la API responde «Falta configurar la app» y sigue activa la importación CSV nativa. |

Para una prueba local sin credenciales de nube, configura `MOS_DEV_TOKEN` y úsalo como Bearer al crear un negocio y solicitar un código de enlace. La verificación de una cuenta real usa Supabase Auth cuando se configura la URL y la clave pública. El modo en memoria es explícito y ejecuta las mismas operaciones de la API, incluida la cola.

## Migraciones y seed

1. En el **SQL Editor** de Supabase, ejecuta las migraciones de `supabase/migrations` en orden, hasta `006_analytics.sql` inclusive.
2. Crea el bucket privado `marketing-os` en Storage, con límite de 50 MiB por archivo.
3. Para cargar el negocio ficticio en una base aislada, ejecuta `supabase/seed.sql` precedido de `SET mos.seed_user_id = 'UUID_DE_UN_USUARIO_DE_AUTH';` en la misma sesión. Incluye marca, reglas, una campaña, borradores y una propuesta de calendario con el ID del espacio de Fuoco Lento.
4. Configura la URL y las dos claves de Supabase en el `.env` de la raíz y arranca con `pnpm --filter @mos/api start`.

Si dispones de un URI directo o del pooler en modo sesión, `pnpm --filter @mos/api db:migrate` también puede aplicar los archivos. El arranque del servidor con Supabase solo requiere las credenciales de su API. [Conexión a Postgres en Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres)

Las lecturas directas de Supabase y Realtime dependen de la membresía de la organización. Las escrituras pasan por la API. Realtime publica `jobs`, `contents`, `revisions` y `notifications`; cada fila incluye `id`, `business_id`, `data`, `version` y `updated_at`. Los hashes de dispositivo y códigos no se conceden al rol web.

La web puede enumerar los dispositivos de un negocio en `GET /v1/businesses/:businessId/devices` y revocarlos mediante `POST /v1/devices/:deviceId/revoke`.

## Enlace y trabajo local

Genera un código en los ajustes de la web o con `POST /v1/link/start` y un Bearer de usuario. El código caduca en diez minutos y admite un solo canje. La CLI guarda el token en `~/.marketing-os/credentials.json` con permisos de usuario. En Windows aplica una ACL al directorio; en Unix usa modos `0700` y `0600`.

```sh
pnpm --filter @mos/cli start link --code CODIGO8C
pnpm --filter @mos/cli start init
pnpm --filter @mos/cli start doctor
pnpm --filter @mos/cli start status
pnpm --filter @mos/cli start sync
pnpm --filter @mos/cli start worker
```

El binario del paquete se llama `marketing-os`. `login` es alias de `link`. `init` selecciona el negocio enlazado y guarda la configuración local. `worker --once` hace una sola consulta a la cola. Usa `--types` para restringir los tipos reclamados y `--workspace-dir` para indicar una raíz de espacios distinta.

El ejecutor reclama trabajos `local` y mantiene la reserva con heartbeat. Reclamar, actualizar y cerrar exige token de dispositivo. Progreso, finalización, fallo y descarga de originales requieren `X-Job-Attempt` con el valor `attempts` devuelto al reclamar. La revocación vence de inmediato la reserva para que otro dispositivo pueda reclamarla. La CLI comprueba que `runJob` esté disponible antes de reclamar. La API devuelve `422 worker_unavailable` para destinos y tipos sin ejecutor.

El render usa el `editPlan` de la revisión. Para la vista previa, crea un trabajo `render_preview` con `input.revisionId`. La revisión debe ser la actual. La aprobación exige una vista previa con QA aprobada y el render final también verifica su propia QA. Si un intento admite reintento, el worker puede volver a reclamar el mismo trabajo. Si el render final falla de forma definitiva, repite la solicitud de render final y usa el nuevo `jobId` para seguir el progreso. Las peticiones concurrentes devuelven el mismo trabajo nuevo y el fallo anterior queda disponible en el historial. Al cerrar un render, envía `{"result":{"deliverable":{…}}}` con un `Deliverable` completo y, opcionalmente, `posterPath` y `storyboardPaths`. La misma confirmación, por el mismo dispositivo e intento, devuelve el trabajo ya guardado. Los resultados sin copia remota muestran «solo local».

La consulta `GET /v1/businesses/:businessId/website/build` devuelve estado y metadatos. Para descargar un ZIP completado, firma al hacer clic mediante `GET /v1/businesses/:businessId/website/builds/:jobId/zip-url`. Una incidencia en almacenamiento durante la firma deja disponible el estado de la compilación.

Una corrección se guarda en la revisión actual y, con `learnRule`, en las preferencias. La ruta de feedback devuelve la regla guardada cuando corresponda. Usa la operación de revisión para validar un plan suministrado o solicitar otro al planificador de MiniMax.

## Sincronización y archivos

`@mos/sync` inyecta un `WorkspaceAdapter` que implementa `collectChanges`, `acknowledge` y `applyRemoteChanges`. La CLI incluye el adaptador predeterminado. Puedes pasar un módulo local con `--adapter` o `MOS_WORKSPACE_ADAPTER`. Los cambios pendientes se guardan en `~/.marketing-os/sync/`. La CLI comunica los conflictos con código de salida 2 y conserva las ediciones pendientes.

- `GET /v1/sync/pull?businessId=…&since=…&limit=250` devuelve cambios y el cursor del servidor. Omite `since` para la primera descarga. Si llega `nextPage`, repite la consulta con los mismos filtros y `page=<nextPage>`. Guarda el cursor tras aplicar todas las páginas.
- `POST /v1/sync/push` compara `expectedVersion` por registro y devuelve `applied` y `conflicts`. Usa `null` al crear registros. Las reglas viven en preferencias y su versión esperada es la versión de ese documento. La API administra el estado de los trabajos activos.
- `PATCH /v1/businesses/:businessId` recibe `expectedVersion`. En el PUT de preferencias, `version` actúa como versión esperada si el cliente omite `expectedVersion`. Un conflicto individual devuelve HTTP 409 y `error.details.current`. Al registrar un negocio local en la web, `POST /v1/businesses` admite `business.id` para conservar su ID.
- El primer sync descarga las versiones del servidor antes de enviar cambios. Si hay diferencias con un negocio precargado como Fuoco Lento, conserva las dos copias y devuelve los conflictos con sus versiones.
- Ante un conflicto, revisa el registro y usa `marketing-os sync --resolve local|remote --entity <tipo> --id <id> --remote-version <versión>`. `local` usa esa versión remota como base para enviar la edición local. `remote` aplica la copia del servidor y conserva los originales autorizados y sus derivados cuando el hash coincide. Si el mismo ID apunta a bytes distintos y existe un original local, conserva los archivos con IDs distintos. Los planes históricos requieren una revisión nueva.
- Para un entregable registrado usa `POST /v1/businesses/:businessId/uploads?kind=deliverable&id=dlv_…`. Tras el PUT, sincroniza su clave `objectKey`. Las lecturas expiran en dos minutos. Los archivos mayores de 50 MB quedan en local.
- Las imágenes usan `?kind=asset-poster&id=ast_…` con `poster.jpg`, o `?kind=revision-image&id=rev_…` con `poster.jpg` o `storyboard-01.jpg` a `storyboard-10.jpg`. Las rutas de lectura comprueban si el objeto existe y devuelven `{location:"local"}` cuando solo está en el equipo.

### Registrar material subido desde la web

1. Solicita un ticket con `POST /v1/businesses/:businessId/uploads` y el cuerpo `{fileName, sizeBytes, mime}`.
2. Envía los bytes con `PUT` a `uploadUrl` dentro de su vigencia. Usa el MIME declarado y `x-upsert: false`.
3. Usa `API_ROUTES.completeAssetUpload` para `POST /v1/businesses/:businessId/uploads/complete` con `{"objectKey":"…"}`. Devuelve `200` y el `MediaAsset` registrado con `location: "remote-only"`. El servidor comprueba el tamaño, ejecuta ffprobe y calcula el SHA-256 de los bytes. Repetir la petición devuelve el mismo recurso.

Para registrar el lote de navegador y emitir su actualización por Realtime, envía los IDs ya registrados a `POST /v1/businesses/:businessId/intake/browser`. La interfaz usa la URL firmada para archivos pequeños y TUS con el token firmado para archivos de más de 6 MiB, hasta el límite del bucket.

Para una carpeta local, `POST /v1/businesses/:businessId/intake/preview` crea un trabajo `import_path` reservado al equipo indicado. Consulta `GET /v1/jobs/:jobId` para leer archivos y duraciones. Después de que el usuario confirme, `POST /v1/businesses/:businessId/intake/import` usa el ID de la vista previa y encola la indexación en el mismo equipo. El worker verifica la huella y comparte los metadatos de los medios. Los derivados opcionales que caben en Storage usan permisos firmados por intento. Aplica la migración `008_content_intake.sql` antes de activar la cola en entornos con Supabase o Postgres.

`POST /v1/businesses/:businessId/intake/pieces` crea la ficha en una campaña y encola la primera previsualización para vídeo o la mejora de foto. La ficha conserva los medios seleccionados. Si los vídeos solo viven en un equipo vinculado, la cola dirige el render a ese equipo.

| Tipo | Extensiones |
| --- | --- |
| Vídeo | MP4 y MOV |
| Foto | JPG, JPEG, PNG, WebP, HEIC y HEIF |
| Audio | MP3, M4A y WAV |

Cada subida admite hasta 50 MB, con el MIME de su formato o `application/octet-stream` cuando el navegador no identifica el tipo. Los errores principales son `400 validation_error` para un cuerpo, nombre o tamaño de reserva inválido, `404 not_found` para una reserva ajena o desconocida, `409 upload_incomplete` si falta el PUT, `410 upload_expired`, `415 unsupported_media`, `422 upload_size_mismatch` o `422 invalid_media`, y `503 storage_unavailable` o `503 probe_unavailable`.

El recurso aparece en inventario y se descarga como metadatos al sincronizar. El worker obtiene una URL firmada para un original remoto cuando su intento activo referencia ese recurso. Comprueba tamaño y SHA-256 antes de usar la copia de trabajo y la elimina al cerrar el intento.

## Chat

`POST /v1/chat` recibe `businessId` y `messages` en formato UI de AI SDK y devuelve un stream de UI Messages. Autentica la cuenta o el dispositivo y restringe las herramientas al negocio elegido. Puede consultar archivos, contenidos y trabajos, guardar la corrección solicitada, aprobar la revisión actual y pedir un render final.

Las pruebas usan memoria, Postgres embebido y respuestas locales de prueba del proveedor de chat. Ejecutar contra las cuentas de la nube requiere sus credenciales.

La [referencia HTTP](../../docs/api.md) enumera la API pública. `pnpm --filter @mos/api typecheck` y `pnpm --filter @mos/api test` comprueban tipos y operaciones del servidor.
