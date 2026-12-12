---
name: content-calendar
description: Propone el calendario de publicación de los contenidos con una versión en uso de un negocio con Marketing OS. Úsala para "prepara el calendario", "cuándo publico esto" o al cerrar un lote.
---

# Calendario de contenido

1. **Revisa las piezas con versión en uso y el contexto del negocio:**
   - `list_contents`: solo entran en `set_calendar` los contenidos con una versión en uso (`inUseRevisionId`) y su `contentId` real. El estado de la pieza (`draft`, `rendering` o `ready`) y una versión pendiente de uso (`pendingUseRevisionId`) no bastan. Si el lote aún tiene pocas piezas en uso pero `list_media` muestra tomas útiles, puedes proponer piezas derivadas (reel corto, carrusel, foto o story) como **borradores sugeridos de producción**, claramente separados del calendario guardado y sin inventar `contentId` ni saltarte la elección de versión del dueño.
   - `get_business`: lee canales activos, objetivos, reglas editoriales, `strategy.md`, horarios (`contact.hours`) e idiomas (`languages.ui` y `languages.content`). Si falta el horario del local, márcalo explícitamente como pendiente en la propuesta.
2. **Estructura por pilares y objetivos (2 semanas por defecto):**
   - Reparte las piezas según los pilares de `strategy.md` (por ejemplo: oficio/cocina, producto de temporada, encargos/eventos y ambiente/comunidad) en lugar de publicar solo avisos promocionales.
   - Prioriza lo que apoya un objetivo con fecha (días valle entre semana, producto del mes, evento o festivo) y reserva 1–2 huecos abiertos por semana para publicaciones espontáneas del día a día.
   - A partir de una pieza principal en uso y sus tomas largas, propón desdoblarla en distintos formatos repartidos en 1–2 semanas (por ejemplo: reel principal, carrusel de proceso 4:5, foto/historia del ingrediente y story con pregunta), nunca todo el mismo día.
3. **Adapta formato, ritmo, horario y límites a cada plataforma (no copies y pegues el mismo post):**
   - **Instagram:** prioriza Reels (9:16, 15–35 s) y Carruseles (4:5, una idea por lámina), apoyados con Stories detrás de cámara. Coloca el gancho en los primeros ~125 caracteres antes de «más». Usa de **3 a 5 hashtags** específicos de oficio y zona (nunca más de 5 ni etiquetas de relleno). Franjas orientativas: 11:30–13:00 o 18:30–20:30 hora local.
   - **TikTok:** vídeo vertical 9:16 con sensación directa y sonido real del oficio (subtítulos visibles para quien ve sin audio). Gancho en los primeros ~150 caracteres y de **3 a 5 hashtags** concretos (tope 5). Franjas orientativas: 12:00–14:30 o 19:00–21:30 hora local.
   - **Facebook:** enfoque vecinal y comunitario (reservas, encargos, novedades del local). Copy breve (ideal 40–80 caracteres cuando busca conversación) o relato corto, **1 a 2 hashtags** y **sin enlaces externos en el cuerpo del post** (pon el enlace a la web o reservas en el primer comentario o en el perfil). Franjas orientativas: 12:30–15:30 en días laborables.
   - Ajusta la cadencia por canal sin saturar (por defecto 3–4 piezas semanales en los canales principales, espaciando al menos un día entre piezas similares del mismo lote).
4. **Idioma y calidad del copy:**
   - Redacta el texto publicable en `business.languages.content` respetando `brand.tone` y las reglas activas de `preferences.json`. Cuando `languages.content` difiera de `languages.ui`, añade una traducción clara al idioma del dueño en la tabla de revisión para que decida con seguridad.
   - Evita rellenos artificiales: nada de frases cortas de una línea en cascada (*broetry*), listas de emojis al inicio de cada línea, cebos genéricos («¿Qué opinas?», «¿De acuerdo?»), contraposiciones de plantilla («No es X, es Y») ni promesas de precios/horarios que figuren en `pending`.
5. **Guarda en el calendario local con control de versión:**
   - Lee el calendario con `get_calendar` y pasa su versión como `expectedVersion` a `set_calendar`.
   - Cada entrada de `set_calendar` lleva fecha ISO con zona horaria explícita (por ejemplo `2026-12-15T19:00:00+01:00`), `contentId` de un contenido real, `platform`, `format`, `status: "proposed"` y una nota breve con el pilar, el objetivo y la adaptación de copy.
   - Usa una entrada por contenido y plataforma, conserva las publicaciones históricas y, si cambia la versión, vuelve a leer antes de guardar.
6. **Revisión, confirmación y seguimiento:**
   - Presenta el calendario como tabla (fecha/hora local, plataforma, formato, pieza o toma de origen, pilar, copy con traducción si aplica, hashtags y estado) y pide confirmación.
   - `confirmed` registra una fecha acordada de un contenido con versión en uso en el calendario local. `set_calendar` rechaza una entrada `confirmed` de una pieza sin versión en uso. **Publicar o programar en una plataforma siempre requiere confirmación explícita** y un resultado confirmado por la plataforma.
   - Indica qué señales conviene revisar a los 7 días según formato (retención y compartidos en Reels/TikTok; guardados en carruseles; respuestas útiles y clics a reserva/web en Facebook e Instagram), atribuyendo cada cifra a su fuente y fecha.
7. **Actualiza el panel:** llama a `get_panel_snapshot` y después a `marketing_os__set_snapshot`.

---
*Criterios de adaptación por plataforma, límites de hashtags/texto visible, reaprovechamiento en átomos de contenido y reglas anti-relleno incorporados a partir de la evaluación de la skill `social` de [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) (adaptados a los contratos y al flujo de versiones de Marketing OS).*
