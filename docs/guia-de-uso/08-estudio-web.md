# 08. Estudio web (Astro y Umami)

**Estudio web** (`/app/website`) genera un sitio web estático completo en **Astro** a partir de la información de tu negocio, su identidad visual y **exclusivamente las versiones en uso de tus piezas**. Puedes conectar **Umami** (gratuito) para medir visitas y descargar el proyecto editable + compilado en un archivo ZIP privado.

## Qué entra en tu sitio web (regla de versiones en uso)

El generador (`@mos/website`) nunca toma borradores ni descartes del inventario:

- **Vídeo de portada (hero):** toma el máster local en alta calidad de la versión en uso de un reel, con la QA superada, y lo recomprime automáticamente a H.264/AAC con un tope estricto de **8 MB** (`720 × 1280` máx.) para que cargue rápido en móvil.
- **Galería:** hasta **6 imágenes** (fotos, pósteres o fotogramas de las versiones en uso), optimizadas automáticamente a WebP + JPEG progresivo (`<= 1600 px` por lado y `<= 1 MB` por imagen, más versión móvil de `480 px`).
- **Si todavía no hay versiones en uso con medios:** la portada usa el nombre y el monograma del negocio con tu paleta de marca (y genera una imagen Open Graph coherente).
- **SEO y datos estructurados:** si indicas una dirección pública (`siteUrl`), genera `sitemap.xml`, enlaces canónicos sin parámetros y metadatos Open Graph / JSON-LD.

## Paso a paso: generar y descargar tu sitio Astro

### Paso 1. Verificar que el trabajador local está sincronizado y activo

La compilación de Astro corre en tu equipo vinculado (`build_website`), por lo que necesita tener sincronizados los metadatos y los archivos en alta calidad de las versiones en uso:

```bash
pnpm --filter @mos/cli start sync
pnpm --filter @mos/cli start worker
```

### Paso 2. Configurar opciones y lanzar la compilación

1. Abre **Estudio web** (`/app/website`).
2. En la tarjeta **Generar sitio**, revisa estas opciones (todas opcionales):
   - **Idioma del sitio:** **Según el perfil**, **Español** (`es`), **Italiano** (`it`) o **Inglés** (`en`). Si lo dejas según el perfil, sigue `business.languages.content` cuando hay traducción disponible.
   - **Estilo visual:** **Según la marca** (detección automática del arquetipo), **Artesanal** (`artisan`), **Moderno** (`modern`) o **Expresivo** (`bold`). Todos los estilos comprueban el contraste WCAG automáticamente.
   - **Dirección pública prevista (opcional):** URL `https://tu-dominio.com` donde alojarás el sitio (necesaria para generar `sitemap.xml` y URLs canónicas).
3. Pulsa **Generar sitio web**.

**Qué deberías ver:** la tarjeta **Última compilación** se actualiza cada 4 segundos mostrando el progreso, y al finalizar muestra el número de **Páginas**, el **Tamaño del sitio**, la fecha de **Compilado** y los posibles avisos.

### Paso 3. Previsualizar en local o descargar el ZIP

- **Descargar el paquete ZIP:** si el ZIP ocupa **50 MiB o menos**, aparece el botón **Descargar ZIP · \<tamaño\>**, que pide una URL firmada temporal (2 minutos) al hacer clic. Si supera 50 MiB, aparece **ZIP solo local en \<carpeta\>** y puedes recogerlo directamente en el equipo vinculado.
- **Previsualizar en el equipo que lo compiló:** copia el comando que muestra la tarjeta **Última compilación**:

```bash
pnpm --filter @mos/website cli preview "<ruta-al-espacio>/<distDir>"
```

- **Editar y desplegar el ZIP en tu alojamiento estático:** el ZIP incluye el proyecto editable completo (`src/`, `public/`, `astro.config.mjs`, `tsconfig.json`, `package.json`, `pnpm-lock.yaml`, `README.md`, con tus textos en `src/data/site.json`) más la carpeta `dist/` ya compilada. Nunca incluye `.env`, claves privadas ni `node_modules`. Para reconstruirlo en una carpeta aparte:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm preview
```

Para publicarlo en internet (Netlify, Cloudflare Pages, Vercel o tu servidor web), sube el contenido de `dist/` cuando tú lo decidas.

## Configurar analítica web gratuita con Umami

Marketing OS integra **Umami** sin cookies invasivas y añade automáticamente eventos (`data-umami-event`) en botones clave del sitio generado (reservar, WhatsApp, teléfono, correo y redes sociales).

1. En **Estudio web** (`/app/website`), abre la tarjeta **Analítica web (Umami)**.
2. Activa el interruptor **Seguimiento Umami** (**Activa**).
3. Elige una de las dos modalidades gratuitas:
   - **Opción A · Umami Cloud (Hobby gratis):** hasta 100.000 eventos/mes. Introduce tu **Clave de API de Umami Cloud** (se envía por cabecera `x-umami-api-key`) y el **ID del sitio (UUID)**.
   - **Opción B · Umami autoalojado:** introduce la **URL de tu instancia Umami**, el **ID del sitio (UUID)** y elige el **Método de autenticación del servidor** (**Token Bearer** o **Usuario y contraseña**).
4. Escribe el **Dominio del sitio**. Si todavía no has creado el sitio en Umami, deja marcada **Crear sitio automáticamente vía API si no indico ID del sitio**.
5. Verifica la vista previa en vivo de la etiqueta `<script defer src="..." data-website-id="..."></script>`.
6. Pulsa **Guardar Umami y recompilar sitio**.

**Qué deberías ver:** las credenciales se guardan **únicamente en el servidor** (nunca vuelven al navegador), se encola una recompilación de Astro con el script inyectado y el botón **Ver analítica web** te lleva a `/app/analytics?tab=web`. Tras desplegar el nuevo `dist/`, las visitas aparecerán en esa pestaña.

## Generar y previsualizar desde MCP o Deska

- **Agente MCP:** llama a `generate_website` (admite `siteUrl`, `themeVariant`, `locale`, `umami`, `outDir` y `waitSeconds`) y después a `preview_website` para abrir la vista previa local. Consulta la skill [`website-studio`](../../skills/website-studio/SKILL.md).
- **Panel de Deska:** en la pestaña **Sitio web** pulsa **Generar sitio web**; el agente lee `get_website_request`, compila con `generate_website` y devuelve el resultado con `set_website`.

---

[← 07. Calendario editorial](07-calendario.md) · [Índice](00-indice.md) · Siguiente: [09. Analíticas de redes y web →](09-analiticas.md)
