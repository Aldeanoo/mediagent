# 06. Reglas del negocio

Las reglas del negocio son la memoria editorial de Marketing OS. Guardan todo lo que te funciona y todo lo que quieres evitar —tanto en texto como con **imágenes de referencia**— para que no tengas que repetir las mismas correcciones en cada vídeo o publicación.

![Vista de Reglas del negocio](../../apps/web/public/landing/rules-1440.webp)

## Cómo se crean las reglas

Puedes crear reglas por cuatro vías; todas se guardan dentro de las preferencias versionadas del negocio (`preferences.rules[]`):

1. **Al describir cambios de una versión (aprendizaje automático):** en **Estudio de contenido**, pulsa **Crear otra versión**, escribe tu corrección y deja marcada la casilla **Guardar como regla del negocio**. La regla queda registrada con origen **Aprendida** y enlaza a la revisión que la originó (**Ver revisión de origen**).
2. **Manualmente desde `/app/rules`:**
   1. Abre **Reglas del negocio** (`/app/rules`). En la cabecera verás el contador `X/Y activas`.
   2. Pulsa **Nueva regla** en la cabecera y, en el diálogo **Añadir regla manual**, escribe la **Indicación** (mínimo 3 caracteres).
   3. Selecciona en **Aplica a** el ámbito de la regla:
      - **Todo el contenido** (`all`)
      - **Vídeo y reels** (`video`, predeterminado)
      - **Fotografía** (`photo`)
      - **Textos y subtítulos** (`copy`)
      - **Sitio web** (`web`)
   4. *(Opcional)* Pulsa **Adjuntar referencia** para añadir una o varias imágenes antes de crearla.
   5. Pulsa **Añadir**.
3. **Desde el asistente lateral (`Ctrl+J`):** pídele crear una regla (por ejemplo: *«Guarda como regla no usar música electrónica»*). El asistente genera una propuesta firmada que solo se guarda cuando pulsas **Confirmar propuesta**.
4. **Desde un agente MCP:** con la herramienta `add_rule` (que acepta `text`, `scope`, `source` y `attachments[]` con rutas locales que se copian a `workspaces/<slug>/rules/attachments/` sin tocar los originales).

## Adjuntar imágenes de referencia («Así sí» / «Así no»)

A veces una foto explica mejor el criterio que tres párrafos (por ejemplo, el encuadre exacto de un plato, el logotipo correcto de una camiseta o un estilo de subtítulo que no quieres ver).

1. Al crear una regla nueva (botón **Adjuntar referencia**) o en cualquier regla ya existente (botón **Adjuntar imagen**), selecciona el **Tipo de referencia**:
   - **Así sí** (`do`): ejemplo visual que quieres imitar.
   - **Así no** (`dont`): ejemplo visual a evitar.
   - **Referencia** (`reference`): logotipo, paleta, envase o guía neutral.
2. Añade un **Pie de foto opcional** (hasta 300 caracteres) para explicar qué mirar en la imagen.
3. Incorpora la imagen de cualquiera de estas tres formas:
   - Arrastrando y soltando el archivo en el recuadro.
   - Pegando desde el portapapeles con **`Ctrl+V`** (o `Cmd+V` en macOS).
   - Pulsando **Seleccionar archivo**.
4. **Formatos y límites:** `JPG`, `PNG`, `WebP` o `HEIC`, hasta **10 MB por imagen** (y hasta 20 imágenes preparadas al crear una regla nueva). El servidor valida tamaño, dimensiones y cabecera real del archivo (*magic bytes*) antes de confirmarlo.
5. Para editar o borrar una imagen ya adjunta, haz clic en su miniatura: se abre el visor donde puedes cambiar su tipo (`Así sí` / `Así no` / `Referencia`), modificar el pie de foto (**Guardar**) o borrarla (**Eliminar imagen → Confirmar**).

**Qué deberías ver:** las miniaturas aparecen en tira debajo del texto de la regla con su insignia de color, y cuando un agente MCP llama a `get_business`, recibe las rutas locales de esos adjuntos para inspeccionarlos visualmente antes de editar.

## Filtrar, activar y pausar reglas

1. Usa la barra de la página en `/app/rules` para revisar tus criterios por categoría: **Todas**, **Configuración inicial**, **Aprendidas**, **Vídeo** y **Textos**.
2. En el lado derecho de cada regla tienes el interruptor **Activa** / **Pausada**:
   - Desactívalo para pausar temporalmente una regla sin borrarla (útil en campañas estacionales o pruebas).
   - Vuelve a activarlo cuando quieras que vuelva a influir en el planificador y el control de calidad.
3. En la ficha de una pieza (`/app/studio/<contentId>`), elige **Reglas aplicadas** en la barra superior (`?tab=rules`) para comprobar qué reglas se tuvieron en cuenta en esa revisión y su origen (**Aprendida**, **Configuración inicial** o **Manual**).

*(Desde MCP puedes alternar el estado de cualquier regla con `set_rule_active` indicando `ruleId` y `active`.)*

---

[← 05. Reels, revisiones y QA](05-reels.md) · [Índice](00-indice.md) · Siguiente: [07. Calendario editorial →](07-calendario.md)
