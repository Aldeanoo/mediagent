# 05. Reels, revisiones y QA

El corazón de Marketing OS es el ciclo editorial verificable: cada reel pasa por un **plan de edición**, una **vista previa ligera en 720p** y tus **correcciones** (que pueden convertirse en reglas permanentes), que crean versiones nuevas (`v1`, `v2`…). Al elegir **Usar esta versión**, se prepara su archivo en **alta calidad** desde los originales si hace falta. También puedes subir un vídeo ya editado como versión nueva.

![Estudio de contenido y revisión de piezas](../../apps/web/public/landing/studio-1440.webp)

## El flujo paso a paso en Estudio de contenido

### Paso 1. Plan de edición y vista previa en 720p

1. Abre **Estudio de contenido** (`/app/studio`) y entra en una pieza (`/app/studio/<contentId>`).
2. A partir del inventario analizado, las transcripciones y las reglas activas, se genera un `EditPlan` con cortes, audio, subtítulos ASS y tarjeta de cierre.
3. El trabajador local renderiza la vista previa en **`720 × 1280`** (para 9:16), convierte cualquier toma HDR (HLG o PQ) a **SDR BT.709**, masteriza el audio hacia **`-14 LUFS`** y genera un póster más un storyboard de hasta **10 fotogramas**.
4. Cada revisión recibe un número consecutivo (`v1`, `v2`, …) y un identificador inmutable (`rev_…`) vinculado al hash SHA-256 del archivo generado.

**Qué deberías ver.** La ficha se abre en **Revisión**, con el reproductor vertical 9:16, el texto sugerido de la publicación y el selector de **Versiones** (`v1`, `v2`…). En la barra superior de la ficha puedes abrir **Control QA** (`?tab=qa`), **Reglas aplicadas** (`?tab=rules`), **Fotogramas** (`?tab=storyboard`) y **Plan de edición** (`?tab=plan`). En la lista de Estudio, las pestañas de inspección siguen junto a la decisión.

### Paso 2. Revisar, comparar versiones y pedir cambios

1. Reproduce la vista previa y abre **Fotogramas** en la barra superior. Puedes ampliar cada fotograma en pantalla completa para revisar el arranque en el fotograma 0, la legibilidad de los subtítulos y el cierre.
2. Si ya existen varias versiones, pulsa **Comparar v1 y vN** para contrastar qué cambió entre revisiones.

![Comparativa visual de revisión 1](../../apps/web/public/landing/revision-1.webp)

![Comparativa visual de revisión 2](../../apps/web/public/landing/revision-2.webp)

3. Si necesitas cambios, pulsa **Crear otra versión** y escribe tus indicaciones en **Qué quieres cambiar de vN** (por ejemplo: *«El gancho es lento, empieza con la pizza entrando al horno»*).
4. Revisa la casilla **Guardar como regla del negocio** (viene marcada por defecto):
   - Déjala marcada si quieres que el criterio se aplique en **todas las ediciones futuras** y aparezca en `/app/rules`. Puedes acortar el enunciado en **Texto resumido de la regla (opcional)**.
   - Desmárcala si es un ajuste puntual solo para esta pieza.
5. Junto al botón de envío elige dónde aplicar los cambios: **Crear nueva versión** (por defecto) o **Trabajar en la actual**. La segunda opción no está disponible si la versión está en uso o preparando su alta calidad (**Esta versión está en uso**).
6. Pulsa **Enviar cambios**.

**Qué deberías ver:** en modo conectado, si la versión tiene plan de edición, la API prepara el plan nuevo (`reviseContent`) y encola una vista previa 720p. Con **Crear nueva versión** aparece la versión siguiente; la versión en uso no cambia. Con **Trabajar en la actual**, la versión conserva su número y su vista previa anterior hasta que el render nuevo termina bien. Si prefieres ajustar el montaje a mano (o si MiniMax no está configurado), la ficha muestra la opción plegable **Usar un plan de edición manual** para pegar un `EditPlan` en JSON.

### Paso 3. Usar una versión

1. Elige en el selector de **Versiones** la que quieras publicar. Puede ser cualquier versión, no solo la última.
2. **Usar esta versión** está disponible cuando:
   - La versión tiene un entregable de vista previa generado.
   - Existe un informe QA cuyo hash coincide con el archivo de vídeo.
   - Hay **0 controles bloqueantes fallidos**. (Los avisos `warning` no bloquean, pero conviene revisarlos.)
3. Pulsa **Usar esta versión**.

**Qué deberías ver:** si la versión ya tiene su archivo en alta calidad verificado, pasa a **En uso** al momento. Si no, la ficha muestra **Preparando alta calidad** y la versión en uso anterior no cambia hasta que termine. Como mucho una versión de cada pieza está **En uso** (`inUseRevisionId`).

### Paso 4. Alta calidad desde los originales

1. Al usar una versión sin alta calidad, el trabajador (requiere modo real y un equipo vinculado con `marketing-os worker` en ejecución) vuelve a procesar el montaje **desde los archivos originales** en **`1080 × 1920`** (o `2160 × 3840` únicamente si `preferences.editing.finalResolution` está en `"2160p"` y todas las tomas recortadas tienen resolución UHD suficiente) y vuelve a ejecutar la batería completa de QA.
2. Cuando termina bien, la versión pasa a **En uso**:
   - Si el archivo final ocupa **50 MiB o menos**, se sube al bucket privado y aparece el botón **Descargar máster** (con URL firmada válida 2 minutos).
   - Si supera **50 MiB**, se conserva íntegro en tu equipo vinculado y la ficha muestra el distintivo **Solo en local**.

*(Si la alta calidad falla, la versión en uso no cambia y aparece **Reintentar alta calidad**. Si falla una vista previa, usa **Reintentar vista previa**; el historial del fallo se conserva.)*

### Paso 5. Subir un vídeo ya editado

1. Si ya tienes el vídeo terminado (montado en otra app), pulsa **Subir vídeo** en la ficha de la pieza y elige un MP4 o MOV vertical 9:16 de hasta 50 MB con la configuración predeterminada. Para archivos mayores puedes añadir hasta 500 MiB localmente desde MCP o el panel Deska.
2. Un vídeo que no se puede usar (no vertical, dañado, menor de `720 × 1280`) se rechaza al momento sin crear nada. Si se acepta, la ficha muestra **Procesando vídeo** y la versión en uso no cambia.
3. Al terminar aparece la versión siguiente marcada como subida, con sus avisos (sin audio, duración, cadencia…). Si era HEVC, HDR u otro formato, se convierte una vez a H.264 SDR.
4. La vista **Plan de edición** indica que la versión subida no tiene plan. Esta versión pasa a **En uso** al momento con **Usar esta versión** y no se puede rehacer. Para cambiarla, crea otra versión (parte del plan de la última versión generada) o sube otro vídeo.

## Controles de calidad (QA) automáticos y visuales

La vista **Control QA** de la ficha muestra el resultado real de las verificaciones del motor (`@mos/media-engine` + `mos_worker guard`).

### Controles automáticos ejecutados por el motor

| Control | Severidad | Qué comprueba |
| --- | --- | --- |
| `duration` y `audio_duration` | Bloqueante | Duración de contenedor, pista de vídeo y pista de audio dentro de la tolerancia del plan. |
| `resolution` | Bloqueante | Ancho/alto exactos (`720×1280` en preview, `1080×1920` en final) y rotación `0`. |
| `fps` | Bloqueante | Tasa de fotogramas dentro de `±0,12` del plan. |
| `video_codec`, `audio_stream`, `container_tracks` | Bloqueante | Contenedor MP4 con exactamente 2 pistas: `h264` y `aac`. |
| `sdr_bt709` | Bloqueante | Conversión correcta a SDR `bt709` y rango `tv` (evita HDR HLG lavado). |
| `full_decode` | Bloqueante | Decodificación completa sin paquetes corruptos (`-xerror -err_detect explode`). |
| `subtitle_content`, `subtitle_dialogue`, `subtitle_timeline` | Bloqueante | Archivo `.ass` íntegro, sin solapamientos y terminado antes de la tarjeta de cierre. |
| `render_provenance` | Bloqueante | Coincidencia de SHA-256 con el recibo de render y sus insumos fijados. |
| `narration_transcript`, `narration_source_cuts`, `narration_muted_words`, `narration_words` *(con continuidad de narración)* | Bloqueante | Ninguna palabra cortada en bordes de clip (`±0,02 s`) ni silenciada por error. |
| `audio_decoded_duration`, `audio_finite_samples`, `audio_packet_continuity`, `audio_encoded_words` *(con continuidad de narración)* | Bloqueante | Continuidad de paquetes AAC (`< 0,04 s`), muestras válidas y correlación de cada palabra frente al original. |
| `audio_true_peak` *(con continuidad de narración)* | Bloqueante | Sin saturación ni clipping (`<= -0,3 dBTP`). |
| `narration_pauses` y `audio_loudness` *(con continuidad de narración)* | Aviso | Pausas entre palabras `<= 1,6 s` y sonoridad dentro de `-16` a `-12 LUFS`. |

### Revisión visual de storyboard (agente y persona)

Revisa manualmente los **fotogramas negros o congelados**, el **ritmo visual**, el **gancho en el fotograma 0** y el **solapamiento visual con la interfaz de Reels/TikTok** en la vista **Fotogramas**. Si trabajas con un agente, usa la skill [`quality-control`](../../skills/quality-control/SKILL.md).

![Storyboard de prueba de reel v2](../../docs/skill-trials/assets/storyboard-v2.webp)

![Storyboard de prueba de reel v3](../../docs/skill-trials/assets/storyboard-v3.webp)

## Zonas seguras en vertical 9:16

Al publicar en Instagram Reels, TikTok o YouTube Shorts, la propia interfaz de la red cubre los bordes con iconos, pie de foto y barra superior. Ten en cuenta estas dos referencias:

- **Caja segura recomendada para 9:16 (`1080 × 1920`):** área útil central de **`900 × 1400 px`** — deja libres **~120 px arriba**, **~320 px abajo** (pies y botones de audio) y **~120 px a la derecha** (botones de «Me gusta», comentarios y compartir).
- **Márgenes actuales que aplica `@mos/media-engine` en subtítulos ASS:** margen lateral del **8 %** (`86 px` en 1080p) y margen vertical del **12 %** en subtítulos (`230 px` en 1920 px de alto) y del **10 %** en rótulos superiores (`192 px`). Por eso, si colocas subtítulos en posición **Abajo**, comprueba en **Fotogramas** que no queden demasiado cerca de la franja inferior de 320 px; si notas invasión, cambia la posición a **Centro** o pide el ajuste en la revisión.
- *(La superposición visual de guías de zona segura sobre el reproductor en Estudio de contenido está prevista próximamente.)*

---

[← 04. Material y carpetas fuente](04-material.md) · [Índice](00-indice.md) · Siguiente: [06. Reglas del negocio →](06-reglas-de-negocio.md)
