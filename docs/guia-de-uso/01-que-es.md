# 01. Qué es Marketing OS

Marketing OS es un sistema de marketing guiado por agentes diseñado para negocios con material grabado real (una pizzería, un taller, una tienda o una peluquería). Transforma tomas en bruto de móvil o cámara en **reels verticales revisados, fotografías mejoradas, calendarios editoriales, sitios web estáticos en Astro e informes de analíticas**, manteniendo siempre a la persona al mando de qué versión se usa y se publica.

![Panel principal de Marketing OS en modo demostración](../images/mvp/panel.webp)

## El flujo completo: de tus grabaciones al reel final

1. **Tomas originales intactas:** señalas una carpeta local con tus vídeos y fotos (o subes archivos pequeños desde el navegador). Marketing OS nunca edita ni sobrescribe los originales: trabaja con copias derivadas (proxies, hojas de contacto y transcripciones) dentro de `workspaces/<slug>/`.
2. **Propuesta y vista previa en 720p:** a partir del inventario analizado y del perfil de tu negocio, se monta un plan de edición (`EditPlan`) y se renderiza una vista previa ligera (`720 × 1280` en formato vertical 9:16), acompañada de un storyboard de fotogramas y un informe automático de control de calidad (QA).
3. **Revisión humana y correcciones que se convierten en reglas:** si algo no te convence (por ejemplo, *«El gancho es lento, empieza con la pizza entrando al horno»*), escribes el cambio en la revisión. Con la casilla **Guardar como regla del negocio** marcada, esa corrección pasa a formar parte de las reglas activas del negocio y se aplica en la nueva revisión y en todos los vídeos futuros.
4. **Versión en uso y alta calidad:** cada pieza tiene versiones (`v1`, `v2`…) y como mucho una está **En uso**, la que tú eliges entre las que tienen la QA en verde. Al usarla, el equipo local renderiza el archivo en alta calidad (`1080 × 1920`, o `2160p` si lo configuras y todas las tomas lo permiten) directamente desde los originales. También puedes subir un vídeo ya editado como versión nueva.
5. **Calendario, sitio web y analíticas:** una fecha confirmada del calendario editorial exige una versión en uso, y el generador de sitios web en Astro solo publica piezas con una versión en uso. Después, puedes medir el rendimiento combinando exportación CSV/XLSX, la extensión de navegador, el respaldo público y Umami para tu web.

## Cómo aprenden las reglas del negocio

Las preferencias editoriales no están fijadas en el código: pertenecen a cada negocio (`preferences.json` en local y tabla `businesses` en Supabase). Existen tres orígenes de reglas:

- **Configuración inicial (`onboarding`):** criterios recogidos al dar de alta el negocio.
- **Aprendidas (`feedback`):** nacen cuando pides cambios sobre una revisión y mantienes marcada la opción **Guardar como regla del negocio**. Quedan enlazadas a la revisión de origen para saber por qué existen.
- **Manuales (`manual`):** creadas directamente desde **Reglas del negocio**, desde el asistente lateral o por un agente MCP. Admiten imágenes de referencia clasificadas como **Así sí**, **Así no** o **Referencia**.

Cada vez que el agente o el planificador crea una revisión nueva, lee todas las reglas activas (y sus referencias visuales) y registra cuáles aplicó (`rulesApplied`).

## Cuatro formas de usar el mismo núcleo

Todas las interfaces comparten los mismos contratos de datos (`@mos/schemas`) y el mismo modelo de revisiones:

| Interfaz | Cuándo usarla | Qué hace |
| --- | --- | --- |
| **Web App** (`apps/web`, puerto `3000`) | Operación visual diaria en escritorio o móvil. | Alta del negocio, subida/indexación, revisión de reels, reglas con imágenes, calendario, estudio web Astro, analíticas, asistente lateral (`Ctrl+J`), búsqueda (`Ctrl+K`) y temas. |
| **Agente + MCP** (`packages/mcp`, stdio) | Automatización local asistida por IA sin cuenta obligatoria. | Expone 41 herramientas sobre el workspace local (`workspaces/<slug>`) guiadas por las 7 skills de `skills/`. |
| **CLI y trabajador local** (`apps/cli` + `workers/local`) | Procesar vídeo en tu propio PC/GPU sin subir 4K a la nube. | Enlaza tu equipo con la API (`marketing-os link`), reporta GPU/FFmpeg/Whisper, sincroniza cambios y ejecuta la cola de renders, transcripciones y compilaciones Astro. |
| **Community Panel de Deska** (`apps/deska-panel`) | Revisar piezas junto a tu agente dentro del canvas de Deska. | Muestra inventario, vistas previas empaquetadas, reglas, calendario y sitio web, y envía tus decisiones al agente mediante 15 Panel Actions. |

A estas cuatro piezas se suma la **Extensión de Chrome/Edge** (`apps/browser-extension`), que lee métricas de tus redes usando la sesión que ya tienes abierta en tu navegador, sin contraseñas ni claves OAuth de plataformas.

## Qué hace y qué no hace Marketing OS

- **Lo que sí hace:** procesa medios reales con FFmpeg/FFprobe y `faster-whisper`, valida cada entrega con controles QA ligados al hash SHA-256, genera un proyecto Astro completo descargable en ZIP y mide resultados con fuentes gratuitas.
- **Lo que no hace sin tu intervención:** nunca publica automáticamente en redes sociales ni despliega tu sitio web en un servidor externo. Las publicaciones se confirman fuera del producto y el ZIP de Astro queda privado hasta que tú decidas subirlo a tu alojamiento.

---

[← Índice](00-indice.md) · Siguiente: [02. Instalación y puesta en marcha →](02-instalacion.md)
