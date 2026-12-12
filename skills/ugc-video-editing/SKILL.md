---
name: ugc-video-editing
description: Diseña y revisa reels verticales a partir del inventario de un negocio con Marketing OS (plan de edición → preview 720p → correcciones → versión en uso → alta calidad). Úsala para "saca reels", "haz un vídeo de…", "cambia esto del vídeo", cuando el usuario corrige una preview o cuando quiere subir un vídeo ya editado como versión nueva ("sube este vídeo", upload_version).
---

# Edición de reels

Escribes un **EditPlan** (JSON) y el motor lo renderiza. Tú no ejecutas FFmpeg. Las decisiones creativas y de ritmo son tuyas; la ejecución y la verificación técnica son del motor.

## Antes de planificar

1. `get_business`: lee el perfil, el idioma del contenido (`business.languages.content`), las preferencias de edición y **todas las reglas activas** con alcance `video` o `all`. Las reglas del negocio mandan siempre sobre cualquier heurística genérica.
   - Si alguna regla incluye `attachments[]` (imágenes de referencia clasificadas como `do` = «así sí», `dont` = «así no» o `reference` = «referencia»), **abre e inspecciona visualmente cada imagen** usando `absolutePath` / `localPath` antes de redactar el `EditPlan` para respetar el encuadre, el estilo visual y los elementos a imitar o evitar.
2. `list_media` con `analyzed: true`: elige clips por su análisis visual, sus `moments` y su transcripción (`get_transcript` con `words: true`). Usa las marcas de palabra exactas para cortar en límites limpios y eliminar aire muerto sin truncar ninguna sílaba.
3. Define **una sola idea y su arco** antes de escribir clips: qué pregunta o acción abre el reel (gancho), qué pasos mínimos sostienen el relato (cuerpo) y qué plano en acción cierra la promesa (remate). Si hay dos historias distintas, haz dos reels.
4. Crea la campaña y el contenido (`create_campaign`, `create_content`) con concepto, copy fiel al metraje y plataformas.

Si la pieza tiene `styleId` o `styleReferenceId`, lee `get_content.style` y la skill [Referencias de estilo](../style-reference/SKILL.md). Ajusta el plan a las reglas activas primero, al perfil de la pieza después y a los valores predeterminados del negocio en último lugar. Traduce ritmo, gancho, encuadre, movimientos, transiciones y efectos a decisiones concretas con metraje autorizado. Selecciona música autorizada y marca sus beats al alinear cortes. En `style.applied` anota las decisiones editoriales que aplicaste. El render registra el perfil junto al plan para comparar el resultado.

## Criterios del plan (por defecto; las reglas del negocio prevalecen)

- **Gancho desde el fotograma 0 (acción + texto para visionado en silencio)**:
  - Arranca el primer clip en el instante exacto de la acción principal (`preferences.editing.hookSeconds`), sin aproximaciones lentas, barridos de cámara ni colas muertas al final del plano.
  - Incluye un rótulo de apertura en `overlays` (`start: 0`, `end: 2.2`–`2.5`, `position: "top"`, 3–6 palabras en el idioma del contenido) para captar a quien reproduce sin audio.
- **Compresión y relato guiado por voz (`dialogueLed`)**:
  - Elimina pausas muertas, desplazamientos sin acción, entradas descuadradas y repeticiones de la misma idea.
  - Corta estrictamente entre palabras completas dejando un pequeño margen (`~0,03–0,06 s`) respecto a las marcas de transcripción. Evita dejar conjunciones colgadas antes de una pausa.
  - Cuando la persona habla a cámara, mantén imagen y audio del mismo tramo (sincronía labial) y marca `requireNarrationContinuity: true`.
  - Controla que la pausa máxima entre palabras en toda la línea de tiempo no supere **1,6 s** (umbral de `narration_pauses`). Si intercalas un plano de apoyo sin voz entre dos frases, limítalo a `~1,2–1,5 s` con sonido ambiente real.
- **Protagonistas con `mustAppear`**: deben aparecer de forma reconocible y sustancial, no solo un instante.
- **Ritmo irregular y cambios visuales motivados (sin zona media plana)**:
  - Evita planos estáticos largos (>7–8 s continuos) cuando existan tomas reales del proceso que ilustren lo que ocurre (masa, ingredientes, cocción). Alterna duraciones variadas en torno a `shotChangeSeconds` (2–6 s según la frase) para sostener la atención sin resultar mecánico.
  - Si las reglas del negocio prohíben zooms digitales o cortes bruscos, logra los cambios de ritmo exclusivamente mediante planos reales de apoyo y cortes en acción; nunca fuerces efectos que contradigan al negocio.
- **Orden del proceso y remate en acción**:
  - Respeta el orden lógico de preparación (salvo el plano breve de gancho si una regla del negocio lo pide).
  - Cierra el relato con el momento de mayor energía del resultado (por ejemplo, sacar el plato del horno o servirlo), no con un plano inmóvil ya posado.
- **Zonas seguras 9:16 (1080×1920)**:
  - Encuadra sujeto y textos dentro del área segura universal (`900×1400` centrada): reserva libres `~120 px` arriba, `~320 px` abajo (donde Reels y TikTok pintan subtítulos, cuenta y barra de audio) y `~120 px` a la derecha (botones de interacción).
  - Coloca `overlays` de gancho en `top` (donde el motor deja margen suficiente) y evita apilar texto en la franja inferior.
- **Subtítulos, cierre, música y color**:
  - Configura subtítulos, música y color según `preferences.editing`. Los subtítulos deben terminar antes del cierre.
  - Si el cierre es una tarjeta estática sin cama musical, acorta `closingCard.durationSec` a `2–2,5 s` (salvo que una regla exija otra duración) para evitar segundos de silencio congelado al final.
- Lista en `rulesApplied` los IDs de **todas** las reglas activas con alcance `video` o `all`. Si alguna resulta imposible con el lote, aclara la alternativa con el usuario antes de enviar el plan.

```json
{
  "title": "La pizza del mes",
  "format": "9:16",
  "fps": 30,
  "clips": [
    { "assetId": "ast_…", "start": 217.0, "end": 218.5, "crop": "center", "keepAudio": true, "note": "gancho en fotograma 0: pizza entrando al horno, corte en acción" },
    { "assetId": "ast_…", "start": 33.0, "end": 39.35, "crop": "center", "keepAudio": true, "note": "presenta las pizzas con rostro visible, frase completa" },
    { "assetId": "ast_…", "start": 41.68, "end": 47.05, "crop": "center", "keepAudio": true, "note": "segunda pizza tras recortar la pausa muerta" }
  ],
  "overlays": [
    { "text": "Due pizze, un solo impasto", "start": 0, "end": 2.4, "position": "top" }
  ],
  "subtitles": { "enabled": true, "language": "it", "style": "karaoke", "position": "bottom", "activeWordColor": "#E53935" },
  "closingCard": { "enabled": true, "durationSec": 2 },
  "colorProfile": "natural",
  "rulesApplied": ["rul_…"],
  "requireNarrationContinuity": true
}
```

## Ciclo

1. `render_preview` (crea la versión n+1 con insumos fijados y devuelve un `jobId`), `wait_for_jobs` y después `get_content`. Revisa el QA y el storyboard con la skill `quality-control` antes de enseñarlo.
2. Usa `get_panel_snapshot` con `focusContentId`. Envía `setSnapshot` a `marketing_os__set_snapshot`, cada ficha de `upsertContents` a `marketing_os__upsert_content` y luego llama a `marketing_os__focus_content` con `autoplay: true`. El panel puede conservar una copia de reproducción más ligera. El original de cada entrega queda en su carpeta de revisión. Explica las decisiones y las reglas aplicadas.
3. Si el usuario corrige, llama a `request_changes` con el ID de la versión actual y copia el feedback. Guardar la corrección no cambia el estado de la pieza ni la versión en uso. Usa `learnRule: true` y una formulación reutilizable en `ruleText` para preferencias persistentes. Para un cambio puntual usa `learnRule: false`. Relee las reglas con `get_business`, aplica el cambio al montaje y añade el ID de la regla devuelta a `rulesApplied` en el plan nuevo. Por defecto, `render_preview` crea otra versión (`mode: "new"`). Usa `mode: "replace"` solo si el usuario pide trabajar en la actual: conserva su plan y su preview hasta que el render nuevo termina bien. Una versión en uso o pendiente de uso no se rehace (`version_in_use`); crea otra. Una versión subida tampoco (`uploaded_version`).
4. Lee las decisiones del panel con `marketing_os__get_pending_decisions`. Resuelve su número de versión al ID devuelto por `get_content`. Tramita `use_revision` con la herramienta `use_revision`. En `request_changes`, transmite el valor de `learnRule` y genera la versión con el `mode` indicado (`new` si falta). Si la versión es un vídeo subido, el plan parte de `planBaseRevisionId`. En `upload_version`, llama a la herramienta `upload_version` con el `contentId` y el `path` de la decisión (ver «Vídeo ya editado»). Confirma las decisiones aplicadas con `marketing_os__ack_decisions`.
5. Cuando el usuario elija explícitamente una versión («Usar esta versión»), llama a `use_revision` con su ID. Sirve cualquier versión cuya preview superó el QA, no solo la actual. Si ya tiene su archivo en alta calidad verificado, queda en uso al momento, como una versión subida. Si no, `use_revision` devuelve el `job` que la renderiza en alta calidad (1080p/4K) desde los originales. Mientras tanto la versión espera en `pendingUseRevisionId` («Preparando alta calidad») y la versión en uso no cambia. Sigue el trabajo con `wait_for_jobs`, comprueba el QA del archivo en alta calidad (`final.qa`) y actualiza el panel con la entrega verificada. Si el trabajo falla, vuelve a llamar a `use_revision` («Reintentar alta calidad»).

La versión fija los ajustes, las transcripciones, los hashes de los originales y los archivos de música y cierre. Si usaste un modelo de transcripción distinto de `large-v3`, pasa `transcriptModel` a `render_preview`. Para una tarea fallida recuperable, `retry_job` conserva su ID. Una versión antigua sin insumos fijados ni archivo en alta calidad verificado no se puede usar. Explícaselo al propietario y crea otra versión con `render_preview`.

## Vídeo ya editado (`upload_version`)

Usa `upload_version` cuando el usuario ya tiene el vídeo terminado (lo montó en otra app, lo pide como «sube este vídeo como versión» o el panel envía una decisión `upload_version`). El material bruto no va aquí: va a `import_media` y al inventario.

1. La carpeta del vídeo debe estar autorizada. Si no lo está, autorízala con `add_source_folder` (solo lectura). Llama a `upload_version` con el `contentId` y la ruta absoluta (`path`) del MP4 o MOV. El original no se toca: se copia al espacio de trabajo.
2. Si el vídeo no es vertical 9:16, no tiene pista de vídeo, está dañado, mide menos de 720×1280 o supera 500 MB, se rechaza al momento con `upload_rejected` y no se crea nada. Explica el motivo del mensaje y pide otra exportación. En el panel, confirma la decisión como `rejected`.
3. Si se acepta, devuelve el `jobId` del trabajo `import_version` y los `warnings` (sin audio, duración fuera de 3–90 s, cadencia poco habitual, tamaño mayor de 1080×1920 sin ser 4K, audio que se convertirá a AAC). Son avisos: cuéntalos, pero no bloquean. La pieza pasa a «Procesando vídeo» y la versión en uso no cambia. Espera con `wait_for_jobs` y lee `get_content`. La versión n+1 tiene `origin: "upload"`, `upload` (archivo, `converted`, `remuxed`, `sourceCodec` y avisos), `final` y `preview` de 720p. Si era HEVC, HDR u otro formato, se convirtió una vez a H.264 SDR («Convertido a H.264 para que se vea bien en redes»); si convertido superaría 500 MB, el trabajo falla con `too_large_converted`. Si era H.264 en MOV, con audio que no es AAC o con pistas extra, se reempaquetó en MP4 sin recodificar la imagen («Reempaquetado en MP4 sin recodificar la imagen para que las redes lo acepten»). Si el trabajo falla, no queda versión: explica el error.
4. Revísala con la skill `quality-control` (versión subida) y actualiza el panel como en el ciclo.
5. Una versión subida no tiene plan. No pasa a estar en uso sola. Si el usuario la elige, `use_revision` la pone en uso al momento, sin render en alta calidad. No se rehace (`render_preview` con `mode: "replace"` devuelve `uploaded_version`). Para cambiarla, crea otra versión con `mode: "new"` partiendo del plan de `planBaseRevisionId` (la última versión generada) o sube otro vídeo. Si `get_content` trae `planBaseBlocker` (`no_generated_version`), la pieza solo tiene vídeos subidos y solo cabe subir otro.

## Honestidad

Si el material no permite cumplir una regla (por ejemplo, el protagonista no habla en ningún clip o falta un plano de horno), dilo antes de renderizar y propone qué grabar. No presentes como en uso ninguna versión que el usuario no haya elegido.

## Referencias incorporadas

Criterios de gancho en fotograma 0, estructura de una sola idea, ritmo anti-zona-plana y zonas seguras 9:16 adaptados a partir de la evaluación experimental de `short-form-video`; criterios de compresión sobre metraje real, eliminación de aire muerto y cortes en acción adaptados de `video-editing` (ver `docs/skill-trials/video.md`).
