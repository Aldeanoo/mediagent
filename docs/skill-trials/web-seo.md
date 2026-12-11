# Prueba de skills: Website Studio (`astro` + `seo-audit` + `schema`)

**Fecha:** 2026-12-11  
**Caso real probado:** Pizzeria Fuoco Lento (`biz_01M9HQREN1GJXM6N4VYRP7N9XB`, `isExample: true`, metraje real aprobado «Dal banco al forno» rev 2)  
**URL de prueba de despliegue:** `--siteUrl https://fuocolento.example` (ejecutado sobre copia aislada en `.tmp/trial/workspaces/fuoco-lento`, sin tocar `C:/Users/Aldea/Desktop/Deskathon`)  
**Entorno de medición:** Lighthouse CLI (Chrome headless en local sobre `previewSite`, **datos de laboratorio**; métricas de campo CrUX/GSC marcadas como no medidas en entorno local, tal como exige `seo-audit/references/technical-seo.md`).

---

## 1. Tabla comparativa ANTES / DESPUÉS (cifras reales medidas)

### 1.1 Lighthouse (laboratorio · Móvil y Escritorio)

| Métrica | Antes (Móvil) | Después (Móvil) | Cambio (Móvil) | Antes (Escritorio) | Después (Escritorio) | Cambio (Escritorio) |
|---|---:|---:|---:|---:|---:|---:|
| **Performance** | 93 | **100** | +7 | 99 | **100** | +1 |
| **Accessibility** | 100 | **100** | 0 *(ver nota)* | 100 | **100** | 0 *(ver nota)* |
| **Best Practices** | 100 | **100** | 0 | 100 | **100** | 0 |
| **SEO** | 100 | **100** | 0 | 100 | **100** | 0 |
| **FCP** (First Contentful Paint) | 1 598 ms | **1 109 ms** | **−489 ms (−30,6 %)** | 495 ms | **247 ms** | **−248 ms (−50,1 %)** |
| **LCP** (Largest Contentful Paint) | 3 061 ms *(>2,5 s)* | **1 389 ms** | **−1 672 ms (−54,6 %)** | 833 ms | **331 ms** | **−502 ms (−60,3 %)** |
| **CLS** (Cumulative Layout Shift) | 0 | **0** | 0 | 0,0003 | **0,0004** | +0,0001 *(«Bueno» < 0,1)* |
| **Speed Index** | 1 598 ms | **1 109 ms** | **−489 ms (−30,6 %)** | 495 ms | **520 ms** | +25 ms |
| **Render-blocking requests** | Fallo (830 ms) | **Aprobado (0 ms)** | **−830 ms** | Fallo (270 ms) | **Aprobado (0 ms)** | **−270 ms** |
| **Image delivery savings** | Fallo (29 KiB) | **Aprobado (0 KiB)** | **−29 KiB** | Fallo (186 KiB) | **18 KiB** | **−168 KiB (−90,3 %)** |
| **`label-content-name-mismatch`** | Fallo (score 0) | **Aprobado (score 1)** | Corregido | Fallo (score 0) | **Aprobado (score 1)** | Corregido |

*Nota sobre Accesibilidad:* Aunque la puntuación agregada ya era 100 en Lighthouse, la auditoría individual `label-content-name-mismatch` fallaba con `score: 0` en `<a class="brand-mark" aria-label="Pizzeria Fuoco Lento">` por tener un `aria-label` redundante respecto al texto visible interior. Tras la corrección en `Header.astro`, pasa al 100 %.

### 1.2 Peso, assets, SEO técnico y datos estructurados

| Indicador | Antes | Después | Cambio / Efecto |
|---|---:|---:|---|
| **Tamaño total de `dist/`** | 6 677 050 B (6,37 MiB) | **5 634 943 B** (5,37 MiB) | **−1 042 107 B (−15,6 %)** aun añadiendo variantes WebP, `robots.txt` y `sitemap.xml` |
| **Vídeo hero MP4 (`dist/media/*.mp4`)** | 6 244 923 B (5,96 MiB) | **4 899 987 B** (4,67 MiB) | **−1 344 936 B (−21,5 %)** manteniendo H.264 720p + `faststart` |
| **Póster hero servido al navegador** | 74 979 B (JPG sin mozjpeg) | **37 102 B** (WebP) / 65 718 B (JPG prog.) | **−50,5 %** en WebP + `<link rel="preload" fetchpriority="high">` |
| **Fotogramas galería (descarga móvil ~480w)** | 72 + 119 + 76 = **266,9 KiB** (JPG 720w) | 25 + 51 + 26 = **102,5 KiB** (WebP 480w) | **−61,6 %** en transferencia móvil con `<picture>` + `srcset`/`sizes` |
| **JS inline no-JSON-LD en `index.html`** | 3 692 B (serializaba las 55 claves de `site.copy`) | **1 348 B** (solo 4 etiquetas del reproductor) | **−2 344 B (−63,5 %)** |
| **Islands / JS de framework cliente** | 0 B | **0 B** | Arquitectura estática Astro sin hidratación |
| **`<title>` (longitud y formato)** | 85 caracteres, con `—` y `(ficticio)` | **56 caracteres**: `Pizzeria Fuoco Lento \| Pizzería napolitana a Borgo Lieto` | Cumple objetivo 50–60 caracteres de `title-tags.md` |
| **`<meta name="description">`** | 160 caracteres truncada con `...` (sin ciudad) | **148 caracteres**, frase completa con ciudad y oferta | Sin cortes a mitad de frase ni conjunciones sueltas |
| **`<link rel="canonical">`** | Presente (`https://fuocolento.example/`) | Presente (`https://fuocolento.example/`) | Mantenida limpia sin query ni fragmento |
| **`<meta http-equiv="content-language">`** | Ausente | Presente (`it`) | Señal explícita para Bing además de `<html lang="it">` |
| **`robots.txt`** | Ausente | **Presente** (`Allow: /` + `Sitemap:`) | Endpoint estático Astro `src/pages/robots.txt.ts` |
| **`sitemap.xml`** | Ausente | **Presente** (`<urlset>` válido con `<loc>`) | Endpoint estático Astro `src/pages/sitemap.xml.ts` (solo cuando hay `siteUrl`) |
| **`astro.config.mjs` (`site`)** | Sin `site` | `site: "https://fuocolento.example/"` | Configuración oficial de Astro cuando existe URL pública |
| **Open Graph** | 6 etiquetas (`og:type`, `title`, `description`, `locale`, `url`, `image`) | **11 etiquetas** (+ `og:site_name`, `og:image:type`, `width`, `height`, `alt`) | Metadatos completos usando el póster real del reel (`og-image.jpg`, 1200×630) |
| **Twitter Cards** | 4 etiquetas | **5 etiquetas** (+ `twitter:image:alt`) | Accesibilidad y vista previa completa |
| **Imágenes sin `width`/`height` o sin `alt`** | 0 (pero logo tenía `120×40` fijos y 3 fotos compartían el mismo `alt`) | **0** (logo con dimensiones reales + `alt` único por fotograma) | Sin riesgo de CLS y mejor semántica |
| **JSON-LD** | Solo `Restaurant` plano (sin `@id`, sin `WebSite`, sin `hasMenu`, sin marca explícita de ejemplo, `addressCountry: "Italia"`) | **`@graph` con `Restaurant` + `WebSite`** (`@id`, `disambiguatingDescription` de ejemplo, `servesCuisine: "Napoletana"`, `addressCountry: "IT"`, `hasMenu` sin precios inventados, `ReserveAction` condicional, sin `SearchAction` retirado) | Cumple Schema.org sin inventar `priceRange`, `offers`, `aggregateRating` ni horarios |
| **Componentes Astro tipados** | `site: any` en los 8 componentes | Interfaz `SiteData` en `src/types/site.ts` + componente `OptimizedImage.astro` | Código mantenible y limpio en el ZIP editable |

---

## 2. Mejoras aplicadas en el generador (`packages/website` y `templates/website`)

Todos los cambios se aplicaron en el generador y la plantilla compartida (nunca editando a mano el HTML de salida):

1. **Tipos y modelo de datos** ([packages/website/src/types.ts](../../packages/website/src/types.ts), [packages/website/src/mapper.ts](../../packages/website/src/mapper.ts)):
   - `buildSeoTitle` y `buildSeoDescription` generan títulos ≤ 60 caracteres sin `(ficticio)` ni em dashes (`—`) y descripciones ≤ 158 caracteres cortadas en frontera de palabra sin conjunciones colgantes.
   - `buildJsonLd` y `buildJsonLdGraph` generan `@graph` (`Restaurant`/`Bakery`/`LocalBusiness` + `WebSite` sin el `SearchAction` retirado por Google en noviembre de 2024), marcan `disambiguatingDescription` cuando `business.isExample` es `true`, normalizan `addressCountry` a ISO-2 (`IT`, `ES`, etc.), incluyen `hasMenu` solo con los nombres reales y emiten `offers` únicamente cuando el dueño introdujo un precio real (nunca inventan `priceRange`, `aggregateRating`, `review` ni `openingHours`).
   - Añadidos `ogSiteName`, `ogImageWidth`, `ogImageHeight`, `ogImageAlt`, `sitemapUrl`, `logoWidth` y `logoHeight`.
2. **Optimización de medios** ([packages/website/src/media.ts](../../packages/website/src/media.ts), [packages/website/src/video.ts](../../packages/website/src/video.ts)):
   - `writeOptimizedImage` produce variantes **WebP** y responsive `480w` junto al respaldo JPG progresivo, y devuelve las dimensiones reales del logotipo.
   - El póster del reel se re-comprime con `sharp` a JPG progresivo y WebP (`posterWebpSrc`), reduciendo su peso a la mitad.
   - Ajuste de bitrate/CRF en `encodeWebsiteVideo` (CRF 26, techo 1,2 Mbps en 720p H.264 `+faststart`) para reducir más de 1,3 MB el vídeo de portada sin degradar la lectura en el marco de 432 px.
3. **Plantilla y buenas prácticas de Astro** ([packages/website/src/generator.ts](../../packages/website/src/generator.ts), [templates/website/](../../templates/website/)):
   - `astro.config.mjs` escribe `site` automáticamente cuando hay `canonicalUrl`.
   - Endpoints estáticos nativos [robots.txt.ts](../../templates/website/src/pages/robots.txt.ts) y [sitemap.xml.ts](../../templates/website/src/pages/sitemap.xml.ts) (sin dependencias extra ni archivos residuales en `public/`, manteniendo la reproducibilidad del ZIP y la prueba offline de `workers/local/test/website.test.ts`).
   - [BaseLayout.astro](../../templates/website/src/layouts/BaseLayout.astro): carga no bloqueante de Google Fonts (`preload` + `media="print" onload` + `<noscript>`), precarga del póster hero (`fetchpriority="high"`), `content-language`, etiquetas OG/Twitter completas y `@graph` JSON-LD con `<` escapado como `\u003c`.
   - [OptimizedImage.astro](../../templates/website/src/components/OptimizedImage.astro) y [site.ts](../../templates/website/src/types/site.ts): `<picture>` reutilizable con WebP `srcset`/`sizes` y props estrictamente tipadas en todos los `.astro`.
   - [Header.astro](../../templates/website/src/components/Header.astro): corregido `label-content-name-mismatch` y dimensiones reales del logo.
   - [Hero.astro](../../templates/website/src/components/Hero.astro) y [global.css](../../templates/website/src/styles/global.css): `define:vars` recortado a 4 cadenas (−63,5 % de JS inline) y animación de entrada del hero sin `opacity: 0` bloqueando el primer pintado LCP.
4. **Pruebas ampliadas** ([packages/website/test/mapper.test.ts](../../packages/website/test/mapper.test.ts), [packages/website/test/generator.test.ts](../../packages/website/test/generator.test.ts)):
   - 16 pruebas en `@mos/website` + 2 pruebas de ZIP y recompilación determinista en `@mos/worker-local`, todas en verde.

---

## 3. Veredicto por skill

### `astro` — **Veredicto: aporta poco**

- **Por qué:** `C:/Users/Aldea/.agents/skills/astro/SKILL.md` es una ficha muy básica de iniciación (140 líneas: estructura de carpetas, `astro.config.ts` con `site` y cómo añadir adaptadores Vercel/Node/Cloudflare/Netlify). El generador de Marketing OS ya superaba casi todo lo que cubre esa guía (Astro 5 estático, `compressHTML`, `inlineStylesheets`, cero islands).
- **Qué sí rescatamos de ella:** recordar configurar `site` en `astro.config.mjs` (útil para sitemaps/canónicas) y mantener la estructura idiomática de endpoints estáticos (`src/pages/robots.txt.ts`, `src/pages/sitemap.xml.ts`) y componentes tipados. Para optimización avanzada (imágenes WebP, precarga, fuentes no bloqueantes), el valor vino de `seo-audit` y Lighthouse, no de la skill `astro`.

### `seo-audit` — **Veredicto: aporta**

- **Por qué:** sus referencias (`technical-seo.md`, `on-page-and-content.md`, `title-tags.md`, `local-seo-pages-and-measurement.md`, `international-seo.md`) fueron directamente responsables de los saltos más grandes medidos:
  - Detectó la ausencia de `robots.txt` y `sitemap.xml` y estableció el criterio de no inventar fechas de frescura en recompilaciones.
  - Detectó el `<title>` de 85 caracteres con `(ficticio)` y guion largo y guió el recorte limpio a 56 caracteres.
  - Exigió formatos modernos WebP + imágenes responsivas (`image-delivery-insight` pasó de fallo a 0 KiB en móvil) y midió Core Web Vitals con Lighthouse local (LCP móvil bajó de **3 061 ms** en amarillo a **1 389 ms** en verde, Performance móvil subió de **93 a 100**).
  - Aportó `<meta http-equiv="content-language">` para Bing y la disciplina de no fabricar direcciones ni reseñas locales.

### `schema` — **Veredicto: aporta**

- **Por qué:** `SKILL.md` y `references/schema-examples.md` elevaron el JSON-LD de un objeto `Restaurant` mínimo a un `@graph` coherente (`Restaurant` + `WebSite` vinculados por `@id`), evitaron caer en patrones obsoletos (`SearchAction` retirado por Google en noviembre de 2024; `FAQPage`/`HowTo` sin rich results), reforzaron el escapado `\u003c` en el borde HTML y validaron la regla de fidelidad exacta con el contenido visible (incluir `hasMenu` sin inventar precios ni valoraciones y marcar claramente `disambiguatingDescription` para datos de ejemplo).
