---
name: style-reference
description: Analiza un vídeo de referencia a partir de un archivo o enlace público y un brief. Deriva un perfil editable y aplícalo a una pieza o guárdalo para el negocio.
---

# Referencias de estilo

Una referencia orienta el montaje. Edita con grabaciones autorizadas del negocio y música autorizada por separado.

1. Recoge **un archivo o un enlace al vídeo público** y el brief del usuario. Aclara cualquier dimensión que el usuario quiera conservar o evitar. Llama a `add_style_reference` con `filePath` o `url` y `userBrief`. La ruta debe estar dentro de `MOS_IMPORT_ROOTS`. Para una referencia creada desde la web, usa su ID en el equipo que ejecutó la tarea.
2. Espera con `wait_for_jobs` para una tarea creada por MCP o consulta la tarea en la web. Lee `get_style_reference`. Cuando el estado sea `awaiting_visual`, **abre e inspecciona todos los JPG de `keyframes[].absolutePath` y la hoja `contactSheetAbsolutePath`**. Si faltan rutas, continúa en el equipo que analizó el vídeo. La hoja sirve para comparar secuencias y los JPG para ver detalles.
3. Al llamar a `record_style_analysis` con el `expectedVersion` leído, contrasta estas ocho dimensiones con las métricas y con lo que observaste.

   | Dimensión | Qué registrar |
   | --- | --- |
   | Ritmo | Duraciones, alternancia entre planos, momentos en que el ritmo cambia y corte al beat cuando corresponda. Usa la tabla de planos. |
   | Gancho y estructura | Apertura, desarrollo, cierre e hitos con marcas de tiempo. |
   | Color | Grado, contraste, temperatura y saturación. Contrasta la paleta con los JPG. |
   | Subtítulos | Estáticos, karaoke o ausentes. Describe aspecto, caja, peso, color, realce, tamaño y posición si se ven. |
   | Encuadre y cámara | Especifica escala, posición y movimiento a partir de la secuencia de JPG. |
   | Música | Pulso, ambiente, sincronía de cortes y voz. Si la música o el género no son identificables, indícalo. |
   | Transiciones y efectos | Registra solo los que veas, y usa listas vacías cuando corresponda. |
   | Texto en pantalla | Anota texto legible, segundo, posición y función. Si no hay, usa una lista vacía. |

   Rellena `framing`, `cameraMovement`, `subtitleStyle`, `onScreenText`, `transitions`, `effects`, `structure`, `colorGrade`, `music`, `doList`, `dontList` y `summary`. Usa lenguaje observacional y señala las inferencias. Escribe `fontLook` como familia si puedes identificarla, `size` como píxeles y los colores como `#RRGGBB` si se pueden estimar de forma razonable. Indica `upper`, `lower` o `sentence` en `case` cuando proceda. Los patrones de rótulos guardan el rol, posición y segundo de aparición. Redacta el texto nuevo en el idioma de la pieza. El análisis visual ocurre en tu sesión de agente.
4. Enseña al usuario el resumen y el perfil derivado. Si hace falta, cambia el perfil mediante `update_style_profile` con su versión esperada. Aplica la referencia con `apply_style_to_content` y `styleReferenceId`, o usa `save_business_style` con un nombre y aplica el `styleId` guardado. Las dos acciones pueden hacerse para el mismo material.
5. Genera el montaje con [Edición de reels](../ugc-video-editing/SKILL.md). Las reglas activas del negocio tienen prioridad, luego el perfil de la pieza y después los valores predeterminados del negocio. Usa los beats de la referencia para entender el ritmo y marca el pulso de la pista elegida para ubicar los cortes de esa pieza.
6. Revisa con [Control de calidad](../quality-control/SKILL.md). Explica los avisos con cifras y comprueba visualmente encuadre, transiciones, textos y estructura.

Para retirar el vídeo privado y sus derivados usa `delete_style_reference`. Un estilo guardado conserva su perfil editable.
