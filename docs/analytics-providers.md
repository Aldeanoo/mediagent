# Proveedores de analíticas y redes sociales (vías gratuitas)

Fecha de verificación: **11 de diciembre de 2026**.

Marketing OS prioriza siempre vías **100 % gratuitas** y datos **reales o explícitamente etiquetados como «Ejemplo»**. Esta guía documenta los métodos oficiales gratuitos por plataforma, sus cuotas, requisitos de cuenta/revisión, métricas disponibles y la alternativa gratuita sin API mediante exportación nativa de CSV.

---

## Resumen comparativo

| Plataforma | Vía gratuita oficial | Credenciales (`.env`) | Requisitos clave | Métricas principales | Alternativa gratis sin API |
|---|---|---|---|---|---|
| **Instagram** | Instagram API with Instagram Login / Meta Graph API | `META_APP_ID`, `META_APP_SECRET` | Cuenta profesional (Empresa o Creador); App Review para usuarios externos | Alcance, impresiones/reproducciones, seguidores, me gusta, comentarios, compartidos, guardados (cuenta y reels) | CSV de Meta Business Suite |
| **Facebook** | Meta Graph API (Pages Insights) | `META_APP_ID`, `META_APP_SECRET` | Página de Facebook administrada; App Review para uso público | Alcance, impresiones, interacciones, seguidores de página, reproducciones de vídeo | CSV de Meta Business Suite |
| **YouTube (público)** | YouTube Data API v3 (API key) | `YOUTUBE_API_KEY` | Proyecto Google Cloud gratuito (sin App Review) | Suscriptores, visualizaciones totales, vídeos publicados, vistas/me gusta/comentarios por vídeo | CSV de YouTube Studio |
| **YouTube (privado)** | YouTube Analytics API (OAuth 2.0) | OAuth Google (`YOUTUBE_CLIENT_ID`/`SECRET`) | Propietario o gestor del canal; verificación OAuth en producción | Tiempo de reproducción, retención media (%), CTR de impresiones, demografía, fuentes de tráfico | CSV de YouTube Studio |
| **TikTok** | TikTok Login Kit + Display API v2 | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | App en TikTok for Developers + revisión de scopes (`user.info.stats`, `video.list`) | Seguidores, me gusta totales, lista de vídeos con visualizaciones, me gusta, comentarios y compartidos | CSV de TikTok Studio |
| **Google Business Profile** | Business Profile Performance API | OAuth Google (proyecto aprobado) | Ficha verificada + solicitud formal de acceso a la API en Google Cloud | Impresiones en Search y Maps, clics al sitio web, llamadas, solicitudes de cómo llegar | Exportación manual desde el panel de Google |
| **X (Twitter)** | **Sin vía gratuita** para lectura de analíticas | — (no activar de pago) | La lectura de analíticas/posts usa modelo pay-per-use con créditos | Solo disponible en planes/créditos de pago | Enlace de perfil en Marketing OS |
| **LinkedIn** | Community Management API (solo páginas, con aprobación) | OAuth LinkedIn (solo tras aprobación comercial) | Organización verificada + aprobación explícita (no self-serve; no cubre perfiles personales) | Impresiones, clics, reacciones y seguidores de página de empresa | Exportación CSV/XLSX desde LinkedIn Pages |
| **Web (Umami Cloud)** | Umami Cloud — Plan Hobby (gratis) | API key (`x-umami-api-key`) guardada en servidor | Cuenta gratuita en `cloud.umami.is` (hasta 100.000 eventos/mes) | Visitantes, visitas, páginas vistas, rebote, duración media, páginas top, referentes, países y dispositivos | Umami autoalojado (MIT) |
| **Web (Umami propio)** | Umami Self-Hosted (open-source MIT) | URL de instancia + token Bearer o usuario/contraseña | Instancia propia de Umami v2/v3 | Mismas métricas que Umami Cloud sin límite de cuota externa | — |

---

## 1. Instagram y Facebook (Meta)

- **Documentación oficial:**
  - Instagram API with Instagram Login: <https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login>
  - Instagram Insights: <https://developers.facebook.com/docs/instagram-platform/insights>
  - Facebook Pages / Graph API Insights: <https://developers.facebook.com/docs/graph-api/reference/insights>
- **Coste:** Gratuito.
- **Requisitos:**
  - Instagram requiere una **cuenta profesional** (Empresa o Creador). Con *Instagram API with Instagram Login* ya no es obligatorio vincularla a una Página de Facebook.
  - En modo **Standard Access** puedes probar y leer datos reales de tus propias cuentas profesionales añadidas como *Testers* en Meta for Developers sin pasar por revisión.
  - Para abrir el conector OAuth a negocios de terceros (**Advanced Access**), Meta exige **App Review** con un vídeo de demostración del flujo OAuth y uso de cada permiso.
- **Permisos (scopes):**
  - Instagram Login: `instagram_business_basic`, `instagram_business_manage_insights`.
  - Facebook Pages: `pages_show_list`, `pages_read_engagement`, `read_insights`.
- **Cuotas y notas técnicas:**
  - Límite estándar de Graph API basado en usuarios activos (200 llamadas/hora por usuario en aplicaciones de volumen bajo).
  - Las métricas orgánicas de Reels e Insights pueden tardar hasta **48 horas** en consolidarse.
- **Métricas disponibles:** seguidores, alcance (`reach`), impresiones/visualizaciones (`views`), interacciones totales, me gusta, comentarios, compartidos y guardados, tanto a nivel de cuenta como por publicación/Reel (`GET /{media-id}/insights`).
- **En Marketing OS:** conector OAuth en `/v1/businesses/:businessId/integrations/meta/connect` y `/callback` usando `META_APP_ID` y `META_APP_SECRET`. Si faltan esas variables en el servidor, la interfaz muestra honestamente **«Falta configurar la app»** y permite importar CSV de Meta Business Suite.

---

## 2. YouTube

### 2.1 YouTube Data API v3 (pública por API key — inmediata y sin OAuth)

- **Documentación oficial:**
  - Referencia de YouTube Data API v3: <https://developers.google.com/youtube/v3/docs>
  - Calculadora de cuotas: <https://developers.google.com/youtube/v3/determine_quota_cost>
- **Coste y cuota gratuita:** **10.000 unidades de cuota al día gratis** por proyecto de Google Cloud (se reinician a medianoche hora del Pacífico).
- **Requisitos:** Crear un proyecto gratuito en Google Cloud Console, habilitar *YouTube Data API v3* y generar una API key (`YOUTUBE_API_KEY`). No requiere OAuth ni revisión de aplicación.
- **Endpoints usados por Marketing OS (solo 3 unidades por sincronización):**
  1. `GET https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&forHandle=@canal` (o `id=UC...`) — **1 unidad**.
  2. `GET https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=<uploads>&maxResults=25` — **1 unidad**.
  3. `GET https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&id=...` — **1 unidad**.
- **Métricas disponibles:** suscriptores públicos, visualizaciones totales del canal, recuento de vídeos y, por vídeo/Short, visualizaciones, me gusta, comentarios y fecha de publicación.
- **Estado en Marketing OS:** se muestra como **«Solo pública»** (no incluye retención ni CTR privados, que sí están disponibles importando el CSV de YouTube Studio o mediante YouTube Analytics API).

### 2.2 YouTube Analytics API (OAuth 2.0 — métricas privadas del propietario)

- **Documentación oficial:** <https://developers.google.com/youtube/analytics>
- **Coste:** Gratuito dentro de la cuota del proyecto de Google Cloud.
- **Requisitos:** OAuth 2.0 con scope `https://www.googleapis.com/auth/yt-analytics.readonly` y verificación de pantalla de consentimiento de Google para usuarios externos.
- **Métricas adicionales:** tiempo de reproducción (`estimatedMinutesWatched`), porcentaje medio visto / retención (`averageViewPercentage`), duración media de visualización, suscriptores ganados/perdidos por día, fuentes de tráfico y demografía.

---

## 3. TikTok

- **Documentación oficial:**
  - Login Kit for Web: <https://developers.tiktok.com/doc/login-kit-web>
  - Display API (User Info y Video List): <https://developers.tiktok.com/doc/display-api-overview>
- **Coste:** Gratuito.
- **Requisitos:**
  - Registrar una app gratuita en TikTok for Developers (`TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`), configurar la URL de retorno y solicitar los scopes `user.info.basic`, `user.info.stats` y `video.list`.
  - Requiere revisión (*App Review*) antes de pasar a producción; en *Sandbox* funciona con cuentas de prueba autorizadas.
- **Endpoints usados por Marketing OS:**
  - Autorización: `https://www.tiktok.com/v2/auth/authorize/`
  - Intercambio de código: `POST https://open.tiktokapis.com/v2/oauth/token/`
  - Perfil y totales: `GET https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,follower_count,likes_count,video_count`
  - Vídeos y métricas: `POST https://open.tiktokapis.com/v2/video/list/?fields=id,title,create_time,share_url,view_count,like_count,comment_count,share_count,duration`
- **Métricas disponibles:** seguidores, me gusta acumulados, recuento de vídeos y, por publicación, visualizaciones, me gusta, comentarios y compartidos. La Display API v2 no expone retención ni tiempo medio visto; para esas métricas exactas, usa la importación CSV de **TikTok Studio**.

---

## 4. Google Business Profile

- **Documentación oficial:**
  - Business Profile Performance API: <https://developers.google.com/my-business/reference/performance/rest>
  - Solicitud de acceso: <https://developers.google.com/my-business/content/prereqs>
- **Coste:** Gratuito.
- **Requisitos:** Proyecto Google Cloud + ficha verificada + **aprobación manual previa** mediante el formulario de solicitud de acceso de Google Business Profile API (no es inmediato/self-serve).
- **Métricas disponibles:** impresiones en Búsqueda de Google y Google Maps (móvil/ordenador), clics hacia la web, clics de llamada telefónica y solicitudes de rutas.
- **En Marketing OS:** se guarda el enlace de la ficha en `business.socialLinks.googleBusiness` y se muestra el estado honesto sin simular datos hasta que el proyecto cuente con acceso aprobado.

---

## 5. X (antes Twitter) y LinkedIn

### X (Twitter)

- **Documentación oficial:** <https://docs.x.com/x-api/getting-started/about-x-api>
- **¿Hay vía gratuita para leer estadísticas?** **No.** X eliminó la lectura gratuita de métricas/publicaciones y opera bajo modelo de créditos prepago (*pay-per-use*). Marketing OS **nunca activa integraciones de pago**, por lo que X queda como enlace público del negocio (`business.socialLinks.x`) sin consumo de API de pago.

### LinkedIn

- **Documentación oficial:** <https://learn.microsoft.com/en-us/linkedin/marketing/community-management/community-management-overview>
- **¿Hay vía gratuita?** Llamar a la **Community Management API** no tiene coste por petición, pero está **restringida a organizaciones aprobadas** tras solicitud comercial (sin modo self-serve y limitada a Páginas de Empresa administradas, nunca perfiles personales).
- **Recomendación en Marketing OS:** guardar el enlace en `business.socialLinks.linkedin` y usar la exportación nativa de estadísticas de LinkedIn Pages si se desea registrar evolución sin pasar por aprobación comercial.

---

## 6. Analítica web: Umami Cloud y Umami autoalojado

- **Documentación oficial:**
  - API key de Umami Cloud: <https://umami.is/docs/cloud/api-key>
  - Referencia de API de Umami: <https://umami.is/docs/api>
  - Estadísticas de sitio: <https://umami.is/docs/api/website-stats>
  - Gestión de sitios: <https://umami.is/docs/api/websites>
  - Autenticación autoalojada: <https://umami.is/docs/api/authentication>
- **Opción A — Umami Cloud (plan Hobby gratuito):**
  - Base API: `https://api.umami.is/v1`
  - Cabecera de autenticación: `x-umami-api-key: <tu-api-key>`
  - Límite de velocidad: **50 llamadas cada 15 segundos**.
  - Script de seguimiento (ligero, sin cookies ni banner invasivo): `<script defer src="https://cloud.umami.is/script.js" data-website-id="..."></script>`
  - Creación de sitio vía API (si la clave tiene permiso): `POST https://api.umami.is/v1/websites` con `{ "name": "...", "domain": "..." }`.
- **Opción B — Umami autoalojado (open-source MIT):**
  - Base API: `<https://tu-instancia>/api`
  - Autenticación: `Authorization: Bearer <token>` (directo o intercambiando usuario/contraseña mediante `POST /api/auth/login`; la contraseña nunca se guarda en texto plano).
  - Script de seguimiento: `<script defer src="https://tu-instancia/script.js" data-website-id="..."></script>`.
- **Rutas de estadísticas verificadas:**
  - `GET /websites/:websiteId/stats?startAt=<ms>&endAt=<ms>` → `visitors`, `visits`, `pageviews`, `bounces`, `totaltime` y periodo anterior (`comparison` o `prev`).
  - `GET /websites/:websiteId/pageviews?startAt=<ms>&endAt=<ms>&unit=day&timezone=UTC` → serie temporal diaria de `pageviews` y `sessions`.
  - `GET /websites/:websiteId/metrics?startAt=<ms>&endAt=<ms>&type=<path|url|referrer|country|device>&limit=10` → páginas principales, referentes, países y dispositivos.

---

## 7. Importación de exportaciones nativas (CSV gratis y de máxima precisión)

Cuando una plataforma requiere *App Review* o no expone métricas privadas (como retención, guardados o alcance orgánico completo), las **exportaciones nativas CSV** son la vía gratuita más precisa y rápida:

1. **Meta Business Suite (Instagram y Facebook):**
   - Ruta: *Meta Business Suite → Estadísticas → Contenido → Exportar datos (CSV)*.
   - Columnas soportadas (español e inglés): `Post ID` / `Identificador de la publicación`, `Description` / `Title` / `Descripción`, `Publish time` / `Hora de publicación`, `Reach` / `Alcance`, `Impressions` / `Views` / `Impresiones` / `Visualizaciones`, `Likes` / `Reactions` / `Me gusta`, `Comments` / `Comentarios`, `Shares` / `Veces que se ha compartido`, `Saves` / `Guardados`, `3-second video views` / `Plays`, `Average watch time`.
2. **TikTok Studio:**
   - Ruta: *TikTok Studio → Analíticas → Contenido / Resumen → Descargar datos (CSV)* (si exportas en XLSX, guárdalo como CSV UTF-8).
   - Columnas soportadas (español e inglés): `Date` / `Fecha`, `Video link` / `Video ID`, `Video title` / `Título`, `Video views` / `Visualizaciones de vídeo`, `Likes` / `Me gusta`, `Comments` / `Comentarios`, `Shares` / `Veces compartido`, `Average watch time` / `Tiempo medio de visualización`, `Watched full video` / `Retención`, `Followers` / `Seguidores`.
3. **YouTube Studio:**
   - Ruta: *YouTube Studio → Estadísticas → Modo avanzado → Exportar vista actual → Valores separados por comas (.csv)* (`Table data.csv`).
   - Columnas soportadas (español e inglés): `Content` / `Contenido`, `Video title` / `Título del vídeo`, `Video publish time` / `Hora de publicación del vídeo`, `Views` / `Visualizaciones`, `Impressions` / `Impresiones`, `Watch time (hours)` / `Tiempo de visualización`, `Average percentage viewed (%)` / `Porcentaje medio visto (%)`, `Subscribers` / `Suscriptores`, `Likes` / `Me gusta`, `Comments` / `Comentarios`.

Al importar un CSV en Marketing OS (`/v1/businesses/:businessId/analytics/import-csv` o desde **Analíticas → Redes → Importar CSV**), los datos se normalizan por publicación y por día, se guardan en Supabase (`analytics_daily_snapshots` y `analytics_post_snapshots`) o en el workspace local (`workspaces/<slug>/analytics/snapshots.json`) y se enlazan automáticamente con su pieza del **Content Studio** (`contentId`) cuando coincide el título o identificador externo.
