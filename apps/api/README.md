# API de Marketing OS

Servidor Hono en Node.js 24. Implementa las 37 entradas de `API_ROUTES` de `@mos/schemas`. El servidor usa Supabase para persistir datos, verificar sesiones y firmar archivos. La web y la CLI usan las mismas rutas.

## Arranque desde la raíz

```sh
pnpm install --no-frozen-lockfile
pnpm --filter @mos/api start
pnpm --filter @mos/cli start --help
pnpm -r typecheck
pnpm -r test
```

Por defecto, la API escucha en `http://127.0.0.1:8787`. El origen `http://localhost:3000` tiene acceso por CORS. `GET /v1/health` es público y devuelve `{"ok":true}`. Las rutas protegidas aceptan `Authorization: Bearer <token>`.

| Variable en el `.env` de la raíz | Uso |
| --- | --- |
| `SUPABASE_DB_URL` | URI opcional para ejecutar el comando de migración por Postgres. |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Verificación de tokens de usuario mediante Supabase Auth. |
| `SUPABASE_SERVICE_ROLE_KEY` | Credencial exclusiva del servidor para PostgREST y el bucket privado. |
| `STORAGE_PROVIDER`, `SUPABASE_STORAGE_BUCKET` | Valores predeterminados `supabase` y `marketing-os`. El bucket privado tiene un límite de 50 MB por archivo. |
| `MINIMAX_API_KEY` | Habilita el chat. La ruta devuelve `503 minimax_unavailable` si falta. |
| `MINIMAX_BASE_URL`, `MINIMAX_MODEL` | Opcionales. Valores por defecto `https://api.minimax.io/v1` y `MiniMax-M3.1-Flash`. [Compatibilidad OpenAI de MiniMax](https://platform.minimax.io/docs/api-reference/text-openai-api.md) |
| `PORT`, `MOS_API_HOST`, `MOS_WEB_ORIGIN`, `MOS_LINK_VERIFY_URL` | Puerto, interfaz, origen web adicional y URL que acompaña el código de enlace. |
| `MOS_DEV_TOKEN` | Token elegido por el operador, de 32 caracteres o más, para ejecutar en memoria sin Supabase Auth. Requiere que la API escuche en loopback. |
| `MOS_API_URL`, `MOS_WORKSPACES_DIR`, `MOS_WORKSPACE_ADAPTER`, `MOS_PYTHON` | URL de la API, raíz local de espacios, módulo de sincronización e intérprete de la CLI. |

Para una prueba local sin credenciales de nube, configura `MOS_DEV_TOKEN` y úsalo como Bearer al crear un negocio y solicitar un código de enlace. La verificación de una cuenta real usa Supabase Auth cuando se configura la URL y la clave pública. El modo en memoria es explícito y ejecuta las mismas operaciones de la API, incluida la cola.

## Migraciones y seed

1. En el **SQL Editor** de Supabase, ejecuta `001_schema.sql`, `002_queue.sql` y `003_supabase_rpc.sql` de `supabase/migrations`, en ese orden. Los scripts admiten volver a ejecutarse.
2. Para cargar el negocio ficticio, ejecuta `supabase/seed.sql` precedido de `SET mos.seed_user_id = 'UUID_DE_UN_USUARIO_DE_AUTH';` en la misma sesión. El negocio comparte ID con el espacio de trabajo de Fuoco Lento. Las reglas se sincronizan desde su onboarding.
3. Configura la URL y las dos claves de Supabase en el `.env` de la raíz y arranca con `pnpm --filter @mos/api start`.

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

El ejecutor reclama trabajos `local` y mantiene la reserva con heartbeat. Reclamar, actualizar y cerrar exige token de dispositivo. Progreso, finalización y fallo también requieren `X-Job-Attempt` con el valor `attempts` devuelto al reclamar. La CLI carga `runJob(job, deps)` de `@mos/worker-local`. Le pasa el directorio real del negocio, la resolución de originales autorizados, la señal de cancelación, el progreso y el contexto de render. Si falta el ejecutor, el trabajo recibe `handler_missing`. Los trabajos `modal` requieren un ejecutor remoto.

El render usa el `editPlan` de la revisión. Para la vista previa, crea un trabajo `render_preview` con `input.revisionId`. La revisión debe ser la actual. El render final se solicita tras aprobarla y usa los originales autorizados. Al cerrar un render, envía `{"result":{"deliverable":{…}}}` con un `Deliverable` completo y, opcionalmente, `posterPath` y `storyboardPaths`. El final requiere QA aprobada. Los archivos producidos por el worker quedan en el espacio de trabajo. Los resultados sin copia remota muestran «solo local».

Una corrección se guarda en la revisión actual y, con `learnRule`, en las preferencias. Preparar el plan de una nueva revisión corresponde al agente editorial. La ruta de feedback devuelve la regla guardada cuando corresponda.

## Sincronización y archivos

`@mos/sync` inyecta un `WorkspaceAdapter` que implementa `collectChanges`, `acknowledge` y `applyRemoteChanges`. El paquete de workspace puede exportar `createSyncAdapter({ workspaceDir })`, o se puede pasar un módulo local con `--adapter` o `MOS_WORKSPACE_ADAPTER`. Los cambios pendientes se guardan en `~/.marketing-os/sync/`. La CLI comunica los conflictos con código de salida 2 y conserva las ediciones pendientes.

- `GET /v1/sync/pull?businessId=…&since=…` devuelve cambios y el cursor del servidor. Omite `since` para la primera descarga.
- `POST /v1/sync/push` compara `expectedVersion` por registro y devuelve `applied` y `conflicts`. Usa `null` al crear registros. Las reglas viven en preferencias y su versión esperada es la versión de ese documento. La API administra el estado de los trabajos activos.
- `PATCH /v1/businesses/:businessId` recibe `expectedVersion`. En el PUT de preferencias, `version` actúa como versión esperada si el cliente omite `expectedVersion`. Un conflicto individual devuelve HTTP 409 y `error.details.current`. Al registrar un negocio local en la web, `POST /v1/businesses` admite `business.id` para conservar su ID.
- `POST /v1/businesses/:businessId/uploads` devuelve una URL de subida válida durante dos horas. El bucket privado limita cada archivo a 50 MB y el plan gratuito dispone de 1 GB total. Para un entregable registrado usa `?kind=deliverable&id=dlv_…`. Una vez subido, sincroniza `location: "synced"` y la clave del objeto en el campo `r2Key` del contrato actual. Las lecturas expiran en dos minutos. Los finales en 4K y los archivos mayores de 50 MB quedan en local. [Subidas firmadas de Supabase](https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl)
- Las imágenes usan `?kind=asset-poster&id=ast_…` con `poster.jpg`, o `?kind=revision-image&id=rev_…` con `poster.jpg` o `storyboard-01.jpg` a `storyboard-10.jpg`. Las rutas de lectura comprueban si el objeto existe y devuelven `{location:"local"}` cuando solo está en el equipo.

## Chat

`POST /v1/chat` recibe `businessId` y `messages` en formato UI de AI SDK y devuelve un stream de UI Messages. Autentica la cuenta o el dispositivo y restringe las herramientas al negocio elegido. Puede consultar archivos, contenidos y trabajos, guardar la corrección solicitada, aprobar la revisión actual y pedir un render final.

Las pruebas usan memoria, Postgres embebido y respuestas locales de prueba del proveedor de chat. Ejecutar contra las cuentas de la nube requiere sus credenciales.
