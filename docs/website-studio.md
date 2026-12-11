# Website Studio

`POST /v1/businesses/:businessId/website/build` (`API_ROUTES.buildWebsite`) devuelve HTTP 202 y `{ jobId, status }`. El cuerpo es opcional y acepta `siteUrl` (HTTP o HTTPS), `themeVariant` (`artisan | modern | bold`) y `locale` (`es | it | en`). Envía el mismo encabezado `Idempotency-Key` y el mismo cuerpo al reintentar la solicitud. Una solicitud sin clave genera un trabajo nuevo.

`GET /v1/businesses/:businessId/website/build` (`API_ROUTES.latestWebsiteBuild`) devuelve `null` si todavía no hay trabajos de sitio web. Cuando hay uno, devuelve `{ jobId, status, progress, progressLabel?, error?, result?, zip? }` para el trabajo más reciente, incluidos los estados en cola, en proceso y fallido. El progreso está entre 0 y 1. La UI puede consultar este endpoint mientras el trabajo siga activo.

- `result` contiene `projectDir`, `distDir`, `pages`, `sizeBytes` (tamaño del directorio estático), `warnings`, `builtAt`, `zipSizeBytes` y `zipLocation`. Las rutas de disco son relativas al espacio de trabajo del dispositivo.
- `zip` usa el contrato `SignedUrl`. Para `{ location: "remote", url, expiresAt }`, la UI puede ofrecer **Descargar ZIP** y volver a consultar el endpoint si caduca la URL. Para `{ location: "local" }`, muestra **Solo local**. Un ZIP de más de 52 428 800 bytes permanece en el espacio de trabajo.
- El ZIP contiene los archivos de `dist` en la raíz y sirve para exportar o previsualizar. En el equipo que compiló el sitio, `pnpm --filter @mos/website cli preview "<espacio>/<distDir>"` abre un servidor de previsualización local. El API entrega el ZIP privado y no publica el sitio.

`Business.website` y `Preferences.website` son opcionales. Se editan mediante `updateBusiness` (con `expectedVersion`) o `updatePreferences` (con `version`), respectivamente. Al poner el trabajo en cola, la API combina los ajustes del negocio, los de preferencias y las opciones de la solicitud, en ese orden. El worker genera a partir del contenido y la marca del espacio de trabajo local enlazado, por lo que primero hay que sincronizarlo. Cada `MenuItem` requiere `name` y puede incluir `description`, `category`, `price` y `featured`. Si falta el precio, el sitio lo marca como pendiente.

El sitio usa `reservationUrl` como acción principal cuando está configurada, `whatsappPhone` para el enlace de WhatsApp y `MenuItem.featured` para ordenar primero los productos destacados. Los ajustes valen también al generar el sitio desde el MCP.

Los trabajos y sus resultados usan los campos JSON de Supabase que ya existen. Las migraciones 001–003 son suficientes.

## Prueba remota

Ejecuta `pnpm exec tsx scripts/e2e-remote.ts` con `MOS_E2E_ENV_FILE` apuntando al archivo de entorno del proyecto. Usa `MOS_E2E_PORT` para elegir un puerto libre y `MOS_DEMO_WORKSPACE` si el espacio de demostración no está junto al archivo de entorno. La prueba necesita FFmpeg, FFprobe, tar, los originales autorizados y las transcripciones locales del negocio de ejemplo. Usa una cuenta dedicada y crea una organización, negocio y archivos de prueba independientes por ejecución. Al terminar retira esos datos temporales y revoca el dispositivo.

La prueba comprueba la revisión, la aprobación y el máster mediante la API, inspecciona el máster con FFprobe y verifica el ZIP de Astro y su descarga firmada. Registra los identificadores, tamaños y tiempos sin mostrar credenciales ni enlaces firmados.
