# Website Studio

`POST /v1/businesses/:businessId/website/build` (`API_ROUTES.buildWebsite`) devuelve HTTP 202 y `{ jobId, status }`. El cuerpo es opcional y acepta `siteUrl` (HTTP o HTTPS), `themeVariant` (`artisan | modern | bold`) y `locale` (`es | it | en`). Envía el mismo encabezado `Idempotency-Key` y el mismo cuerpo al reintentar la solicitud. Una solicitud sin clave genera un trabajo nuevo.

`GET /v1/businesses/:businessId/website/build` (`API_ROUTES.latestWebsiteBuild`) devuelve `null` si todavía no hay trabajos de sitio web. Cuando hay uno, devuelve `{ jobId, status, progress, progressLabel?, error?, result? }` para el trabajo más reciente, incluidos los estados en cola, en proceso y fallido. El progreso está entre 0 y 1. La UI puede consultar este endpoint mientras el trabajo siga activo.

- `result` contiene `projectDir`, `distDir`, `pages`, `sizeBytes` (tamaño del directorio estático), `warnings`, `builtAt`, `zipSizeBytes` y `zipLocation`. Las rutas de disco son relativas al espacio de trabajo del dispositivo.
- `GET /v1/businesses/:businessId/website/builds/:jobId/zip-url` usa el contrato `SignedUrl`. Solicita la firma al pulsar **Descargar ZIP**. Si la URL caduca, solicítala de nuevo. Para `{ location: "local" }`, muestra **Solo local**. El límite de subida se aplica al ZIP completo y es de 50 MiB (52 428 800 bytes).
- El ZIP privado contiene el proyecto Astro editable en la raíz, con `src/`, `public/`, `astro.config.mjs`, `tsconfig.json`, `package.json`, el lockfile de pnpm y un `README.md`. El sitio compilado está en `dist/`. Para previsualizarlo en el equipo que lo compiló, usa `pnpm --filter @mos/website cli preview "<espacio>/<distDir>"`.

`Business.website` y `Preferences.website` son opcionales. Se editan mediante `updateBusiness` (con `expectedVersion`) o `updatePreferences` (con `version`), respectivamente. Al poner el trabajo en cola, la API combina los ajustes del negocio, los de preferencias y las opciones de la solicitud, en ese orden. El worker genera a partir del contenido y la marca del espacio de trabajo local enlazado, por lo que primero hay que sincronizarlo. Cada `MenuItem` requiere `name` y puede incluir `description`, `category`, `price` y `featured`. Si falta el precio, el sitio lo marca como pendiente.

El sitio usa `reservationUrl` como acción principal cuando está configurada, `whatsappPhone` para el enlace de WhatsApp y `MenuItem.featured` para ordenar primero los productos destacados. Los ajustes valen también al generar el sitio desde el MCP.

Si falta `locale`, la web usa `business.languages.content` cuando hay traducción disponible. Después recurre al idioma de interfaz y al español. Los textos escritos por el negocio y los subtítulos conservan su idioma. `siteUrl` indica la dirección pública de despliegue. Si incluye una subruta, las URLs de Open Graph y JSON-LD se resuelven desde esa subruta. La URL canónica se genera sin consulta ni fragmento. Los enlaces de reserva conservan ambos.

## Medios y compilación

La web solo toma medios de la versión en uso de cada pieza (`inUseRevisionId`). La versión actual, una versión pendiente de uso y el estado de la pieza no cuentan. El vídeo de portada requiere el máster local en alta calidad de esa versión. En una versión subida, ese máster es el vídeo subido o su conversión a H.264. La galería puede usar fotos, pósteres y fotogramas de la misma versión. Se descartan los archivos de un render con QA fallido, las rutas fuera de la versión y los enlaces simbólicos. El logotipo configurado se transforma en una imagen dentro del proyecto.

Si ninguna pieza tiene una versión en uso con medios disponibles, la portada usa el nombre y el monograma del negocio, y la imagen Open Graph se genera con su identidad visual. Los proxies, las hojas de contacto y la tarjeta de cierre del inventario quedan en el espacio de trabajo. El sitio incorpora un vídeo de hasta 8 MB y hasta seis imágenes de galería con un máximo de 1600 píxeles por lado y 1 MB por imagen.

El worker ejecuta Astro en un proceso separado con un entorno reducido, una plantilla limpia y directorios temporales propios. La compilación recibe el contenido ya preparado para la web. El empaquetado incluye solo los archivos del proyecto y `dist/`. El ZIP no incluye variables privadas, archivos `.env`, dependencias instaladas ni cachés. El worker limpia el intento local si la compilación, el empaquetado o la subida fallan.

Si el negocio define `website.umami` (o se pasa `umami` en la compilación), Umami solo se incorpora cuando `enabled` es verdadero y existe `websiteId`. Si no existe configuración de Umami en el negocio, el generador local puede leer el respaldo `MOS_UMAMI_WEBSITE_ID` y `MOS_UMAMI_SCRIPT_URL` cuando se ejecute con esas variables en su entorno.

## Reconstrucción del proyecto

Extrae el ZIP en una carpeta aparte. Con Node.js 24 y pnpm 12.8.1, ejecuta `pnpm install --frozen-lockfile`, `pnpm build` y `pnpm preview`. Los datos del sitio están en `src/data/site.json`. Para desplegar el sitio ya compilado, publica el contenido de `dist/` en el alojamiento estático elegido. La descarga firmada y la compilación local mantienen el sitio privado hasta que lo despliegues.

Los trabajos y sus resultados usan los campos JSON de Supabase que ya existen. Para operar el repositorio actual aplica las migraciones `001`–`013` en orden y configura el bucket privado.

## Prueba remota

Ejecuta `pnpm exec tsx scripts/e2e-remote.ts` con `MOS_E2E_ENV_FILE` apuntando al archivo de entorno del proyecto. Usa `MOS_E2E_PORT` para elegir un puerto libre y `MOS_DEMO_WORKSPACE` si el espacio de demostración no está junto al archivo de entorno. La prueba necesita FFmpeg, FFprobe, tar, los originales autorizados y las transcripciones locales del negocio de ejemplo. Usa una cuenta dedicada y crea una organización, negocio y archivos de prueba independientes por ejecución. Al terminar retira esos datos temporales y revoca el dispositivo.

La prueba comprueba la versión, su elección con `useRevision` y su máster en alta calidad mediante la API, inspecciona el máster con FFprobe y verifica el ZIP de Astro y su descarga firmada. Registra los identificadores, tamaños y tiempos sin mostrar credenciales ni enlaces firmados.
