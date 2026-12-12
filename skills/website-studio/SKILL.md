---
name: website-studio
description: Genera y revisa el sitio estático de un negocio con Marketing OS. Úsala cuando pidan crear o actualizar la web, mostrar la última compilación o preparar una web con las fotos y los reels en uso.
---

# Website Studio

1. Llama a `get_business`. Usa su perfil, marca, idioma de interfaz y reglas activas de alcance `web` o `all`. Conserva el idioma original del contenido en uso.
2. Consulta `list_contents` y `get_content`. La web solo usa la versión en uso de cada pieza (`inUseRevisionId`). La versión actual, una versión pendiente de uso y el estado de la pieza no cuentan. El vídeo principal usa el archivo en alta calidad de esa versión. La galería puede mostrar fotos en uso y fotogramas de sus storyboards. Si a la versión en uso le falta el archivo en alta calidad, comprueba su QA y pide al usuario que la vuelva a elegir; con su confirmación, `use_revision` encola ese render.
3. Llama a `generate_website`. El comando devuelve `jobId` y estado. Sigue el trabajo con `wait_for_jobs` y revisa `result.pages`, `result.sizeBytes`, `result.warnings` y `result.previewPath`. Un fallo de captura puede dejar disponible la web compilada.
4. Llama a `preview_website`. Comprueba en escritorio y móvil la reproducción silenciada, el póster, la galería, el contacto y los avisos. Si solo hay material de referencia, identifica la web como vista previa pendiente de material en uso.
5. En Deska, lee `marketing_os__get_website_request` si la solicitud viene del panel. Usa su `businessId` en `generate_website`. Envía `setSnapshot` y, si está presente, `setWebsite` de `get_panel_snapshot` a sus acciones correspondientes. Repite al terminar para entregar el estado, la captura y la ruta local. El panel muestra la captura desde su carpeta `media/`.

## Datos que requieren confirmación

- Carta, ingredientes, precios, alérgenos, horarios, ubicación, teléfonos, reservas, enlaces, promociones y testimonios salen de fuentes confirmadas. Deja como pendientes los datos que falten.
- Una pieza sin versión en uso no sale en la web, aunque esté «Lista». Conserva los originales y el máster. La web recibe una copia compatible con el navegador.
- Una compilación local no publica la web. Informa de los datos de ejemplo y solicita autorización expresa antes de publicar para un público externo.
