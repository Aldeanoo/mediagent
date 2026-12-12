# Onboarding asistido por IA (MiniMax M4)

Marketing OS ofrece en `/onboarding` un camino rápido **«Rellenar con IA»** junto al asistente manual de 5 pasos. Permite describir el negocio en texto libre (o por dictado de voz mediante Web Speech API) y opcionalmente pegar el perfil de Google Business/Maps, la web oficial o las redes sociales para que **MiniMax M4** investigue los datos públicos y proponga una ficha verificable **antes de guardar nada**.

## Cómo funciona la investigación en servidor

La ruta `POST /v1/onboarding/research` (en `apps/api/src/onboarding-research.ts`) responde mediante **Server-Sent Events (`text/event-stream`)** con eventos `progress`, `source`, `result` y `error`:

1. **Extracción de intención (MiniMax M4)**: interpreta la descripción libre del usuario para identificar nombre comercial, sector, ciudad, país y consulta de búsqueda sin inventar datos.
2. **Lectura de enlaces proporcionados**: descarga las URLs públicas que pegó el usuario (Google Business/Maps, web oficial, Instagram, TikTok, Facebook) con:
   - Protección SSRF (bloqueo de IP privadas, loopback, enlace local y esquemas no HTTP/HTTPS, validando redirecciones salto a salto, incluidos enlaces cortos `maps.app.goo.gl`).
   - Respeto a `robots.txt` (`MarketingOSBot/1.0` y `*`, con caché acotada y tiempo límite de 3,5 s).
   - Límites de tiempo (7,5 s por página) y tamaño (512 KiB).
   - Extracción estructurada determinista (`apps/api/src/onboarding-extractor.ts`): JSON-LD (`LocalBusiness`, `Restaurant`, `PostalAddress`, `OpeningHoursSpecification`, `hasMenu`/`MenuItem`, `sameAs`), OpenGraph (`og:*`, `business:contact_data:*`), microdatos (`itemprop`), `tel:`, `mailto:`, `<address>`, redes sociales y colores de marca (`theme-color` y variables CSS propias, descartando neutros).
3. **Búsqueda web pública**:
   - **Primaria**: herramienta nativa de servidor **`web_search` (`web_search_20250305`) de MiniMax M4** a través de su endpoint compatible con Anthropic Messages (`https://api.minimax.io/anthropic/v1/messages`).
   - **Respaldo sin clave**: si la búsqueda nativa de MiniMax falla o no devuelve enlaces, consulta **DuckDuckGo HTML** (`https://html.duckduckgo.com/html/`) únicamente para obtener candidatos y URLs reales.
   - Descarga hasta 2 URLs oficiales descubiertas (priorizando el dominio del negocio sobre directorios) respetando `robots.txt`.
4. **Síntesis y verificación de fuentes (MiniMax M4 + guardrails)**:
   - Resume en el esquema del perfil de negocio (`nombre`, `sector`, `descripción`, `propuesta de valor`, `servicios/productos`, `público`, `dirección`, `ciudad`, `región`, `país`, `teléfono`, `correo`, `horarios`, `web`, `Google Business`, `redes`, `tono de marca`, `colores`, `idioma de contenido`, `objetivos`) con **fuente enlazada y nivel de confianza (`high` / `medium` / `low`) por campo**.
   - Nunca inventa datos faltantes: los campos sin evidencia quedan en `null` (vacíos) y, al guardar, se anotan en `business.pending`.
   - Valida en servidor que cada `sourceUrl` citada exista en las evidencias descargadas o recibidas de búsqueda, normaliza redes con `SocialLinks` de `@mos/schemas` y redacta `MINIMAX_API_KEY` antes de emitir cualquier evento.
   - Si detecta varios negocios homónimos sin enlace ni ciudad concluyente, devuelve `status: "needs_disambiguation"` con la lista de candidatos para que el usuario elija antes de rellenar la ficha.

## Verificación, confirmación y seguridad

- **Nada se guarda sin confirmación**: `POST /v1/onboarding/research` no escribe en el repositorio ni en Supabase. El negocio solo se crea al pulsar **«Sí, es correcto — guardar»** (o al finalizar el asistente completo de 5 pasos), llamando a `POST /v1/businesses`.
- **Aviso explícito**: la vista de verificación muestra el aviso *«¿Esta información es correcta? La IA puede equivocarse. Revisa antes de guardar.»*, la fuente y confianza de cada campo, y el botón **«Corregir»** para editar inline cualquier dato.
- **Límites y cuotas**: reutiliza los límites del asistente (`MOS_CHAT_ANON_PER_HOUR`, `MOS_CHAT_USER_PER_DAY`, `MOS_CHAT_AUTH_IP_PER_DAY`, `MOS_CHAT_GLOBAL_PER_HOUR`, `MOS_CHAT_MAX_INPUT_CHARS` y `CHAT_BODY_BYTES`).
- **Sin clave / modo ejemplo**: si `MINIMAX_API_KEY` no está configurada en el servidor, la API devuelve `503 minimax_unavailable` con mensaje claro en español y permite probar el ejemplo ficticio **«La Fonda de Mario»** (`demo: true`, `isExample: true`), claramente marcado como datos de demostración. La clave nunca se expone al navegador ni al repositorio.

## Referencias

- [Índice de documentación](README.md)
- [API HTTP](api.md)
- [Seguridad](security.md)
