---
name: ugc-video-editing
description: Diseña y revisa reels verticales a partir del inventario de un negocio con Marketing OS (plan de edición → preview 720p → correcciones → versión en uso → alta calidad). Úsala para "saca reels", "haz un vídeo de…", "cambia esto del vídeo" o cuando el usuario corrige una preview.
---

# Edición de reels

Escribes un **EditPlan** (JSON) y el motor lo renderiza. Tú no ejecutas FFmpeg. Las decisiones creativas son tuyas; la ejecución y la verificación son del motor.

## Antes de planificar

1. `get_business`: lee el perfil, el idioma del contenido, las preferencias de edición y, sobre todo, las **reglas activas**. Son obligatorias. Si alguna regla incluye `attachments[]` (`do` = «así sí», `dont` = «así no», `reference` = «referencia»), inspecciona las imágenes usando `absolutePath` / `localPath` antes de redactar el `EditPlan`.
2. `list_media` con `analyzed: true`: elige clips por su análisis, sus `moments` y su transcripción (`get_transcript` con `words: true` para cortar en límites de frase).
3. Crea la campaña y el contenido (`create_campaign`, `create_content`) con concepto, copy y plataformas.

## Criterios del plan (por defecto; las reglas del negocio mandan)

- **Gancho en los primeros segundos** (`preferences.editing.hookSeconds`): una acción clara desde el primer plano.
- **Si el vídeo es con voz** (`dialogueLed`): el relato lo lleva la voz original. Corta en límites de palabra y deja que las frases terminen. Mantén imagen y audio **del mismo tramo** cuando la persona habla a cámara (sincronía labial). Usa planos de apoyo solo para ilustrar lo que se explica. Marca `requireNarrationContinuity: true`.
- **Protagonistas con `mustAppear`**: deben verse de forma reconocible y sustancial, no solo un instante.
- **Ritmo natural**: cambia de plano cuando la acción lo pida (orientativo, `shotChangeSeconds`). Evita los zooms digitales grandes, los insertos repetidos y ralentizar la acción bajo una voz que no le corresponde.
- **Orden del proceso**: en recetas, no adelantes el plato terminado si luego vuelves a la masa.
- Subtítulos, cierre, música y color según `preferences.editing`. Los subtítulos terminan antes del cierre.
- Lista en `rulesApplied` los ids de todas las reglas activas con alcance `video` o `all`. Si alguna resulta imposible con el lote, aclara qué alternativa acepta el usuario antes de enviar el plan.

```json
{
  "title": "La pizza del mes",
  "format": "9:16",
  "fps": 30,
  "clips": [
    { "assetId": "ast_…", "start": 12.4, "end": 18.9, "crop": "center", "keepAudio": true, "note": "gancho: harina sobre mármol" },
    { "assetId": "ast_…", "start": 40.1, "end": 52.0, "crop": "center", "keepAudio": true, "note": "explica el radicchio, habla a cámara" }
  ],
  "subtitles": { "enabled": true, "language": "it", "style": "karaoke", "position": "bottom", "activeWordColor": "#E53935" },
  "closingCard": { "enabled": true, "durationSec": 4 },
  "colorProfile": "natural",
  "rulesApplied": ["rul_…"],
  "requireNarrationContinuity": true
}
```

## Ciclo

1. `render_preview` (crea la versión n+1 y devuelve un `jobId`), `wait_for_jobs` y después `get_content`. Revisa el QA y el storyboard antes de enseñarlo.
2. Usa `get_panel_snapshot` con `focusContentId`. Envía `setSnapshot` a `marketing_os__set_snapshot`, cada ficha de `upsertContents` a `marketing_os__upsert_content` y luego llama a `marketing_os__focus_content` con `autoplay: true`. El panel puede conservar una copia de reproducción más ligera. El original de cada entrega queda en su carpeta de revisión.
3. Si el usuario corrige, llama a `request_changes` con el ID de la versión actual y copia el feedback. Guardar la corrección no cambia el estado de la pieza ni la versión en uso. Usa `learnRule: true` y una formulación reutilizable en `ruleText` para preferencias persistentes. Para un cambio puntual usa `learnRule: false`. Relee las reglas con `get_business`, aplica el cambio al montaje y añade el ID de la regla devuelta a `rulesApplied` en el plan nuevo. Por defecto, `render_preview` crea otra versión (`mode: "new"`). Usa `mode: "replace"` solo si el usuario pide trabajar en la actual: conserva su plan y su preview hasta que el render nuevo termina bien. Una versión en uso o pendiente de uso no se rehace (`version_in_use`); crea otra.
4. Lee las decisiones del panel con `marketing_os__get_pending_decisions`. Resuelve su número de versión al ID devuelto por `get_content`. Tramita `use_revision` con la herramienta `use_revision`. En `request_changes`, transmite el valor de `learnRule` y genera la versión con el `mode` indicado (`new` si falta). Confirma las decisiones aplicadas con `marketing_os__ack_decisions`.
5. Cuando el usuario elija explícitamente una versión («Usar esta versión»), llama a `use_revision` con su ID. Sirve cualquier versión cuya preview superó el QA, no solo la actual. Si ya tiene su archivo en alta calidad verificado, queda en uso al momento. Si no, `use_revision` devuelve el `job` que la renderiza en alta calidad (1080p/4K) desde los originales. Mientras tanto la versión espera en `pendingUseRevisionId` («Preparando alta calidad») y la versión en uso no cambia. Sigue el trabajo con `wait_for_jobs`, comprueba el QA del archivo en alta calidad (`final.qa`) y actualiza el panel con la entrega verificada. Si el trabajo falla, vuelve a llamar a `use_revision` («Reintentar alta calidad»).

La versión fija los ajustes, las transcripciones, los hashes de los originales y los archivos de música y cierre. Si usaste un modelo de transcripción distinto de `large-v3`, pasa `transcriptModel` a `render_preview`. Para una tarea fallida recuperable, `retry_job` conserva su ID. Una versión antigua sin insumos fijados ni archivo en alta calidad verificado no se puede usar. Explícaselo al propietario y crea otra versión con `render_preview`.

## Honestidad

Si el material no permite cumplir una regla (por ejemplo, el protagonista no habla en ningún clip), dilo antes de renderizar y propone qué grabar. No presentes como en uso ninguna versión que el usuario no haya elegido.
