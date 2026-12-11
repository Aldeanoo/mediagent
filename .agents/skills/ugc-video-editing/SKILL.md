---
name: ugc-video-editing
description: Diseña y revisa reels verticales a partir del inventario de un negocio con Marketing OS (plan de edición → preview 720p → correcciones → aprobación → final). Úsala para "saca reels", "haz un vídeo de…", "cambia esto del vídeo" o cuando el usuario corrige una preview.
---

# Edición de reels

Escribes un **EditPlan** (JSON) y el motor lo renderiza. Tú no ejecutas FFmpeg. Las decisiones creativas son tuyas; la ejecución y la verificación son del motor.

## Antes de planificar

1. `get_business`: lee el perfil, el idioma del contenido (`business.languages.content`), las preferencias de edición y **todas las reglas activas** con alcance `video` o `all`. Las reglas del negocio mandan siempre sobre cualquier heurística genérica.
   - Si alguna regla incluye `attachments[]` (imágenes de referencia clasificadas como `do` = «así sí», `dont` = «así no» o `reference` = «referencia»), **abre e inspecciona visualmente cada imagen** usando `absolutePath` / `localPath` antes de redactar el `EditPlan` para respetar el encuadre, el estilo visual y los elementos a imitar o evitar.
2. `list_media` con `analyzed: true`: elige clips por su análisis visual, sus `moments` y su transcripción (`get_transcript` con `words: true`). Usa las marcas de palabra exactas para cortar en límites limpios y eliminar aire muerto sin truncar ninguna sílaba.
3. Define **una sola idea y su arco** antes de escribir clips: qué pregunta o acción abre el reel (gancho), qué pasos mínimos sostienen el relato (cuerpo) y qué plano en acción cierra la promesa (remate). Si hay dos historias distintas, haz dos reels.
4. Crea la campaña y el contenido (`create_campaign`, `create_content`) con concepto, copy fiel al metraje y plataformas.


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

1. `render_preview` (crea la revisión n+1 y devuelve un `jobId`), `wait_for_jobs` y después `get_content`. Revisa el QA y el storyboard antes de enseñarlo.
2. Usa `get_panel_snapshot` con `focusContentId`. Envía `setSnapshot` a `marketing_os__set_snapshot`, cada ficha de `upsertContents` a `marketing_os__upsert_content` y luego llama a `marketing_os__focus_content` con `autoplay: true`. El panel puede conservar una copia de reproducción más ligera. El original de cada entrega queda en su carpeta de revisión.
3. Si el usuario corrige, llama a `request_changes` con el ID de la revisión actual y copia el feedback. Usa `learnRule: true` y una formulación reutilizable en `ruleText` para preferencias persistentes. Para un cambio puntual usa `learnRule: false`. Relee las reglas con `get_business`, aplica el cambio al montaje y añade el ID de la regla devuelta a `rulesApplied` en la nueva revisión.
4. Lee las decisiones del panel con `marketing_os__get_pending_decisions`. Resuelve su número de versión al ID devuelto por `get_content`, transmite el valor de `learnRule` y confirma las decisiones aplicadas con `marketing_os__ack_decisions`.
5. Tras la aprobación explícita, usa `approve_revision` para la revisión actual con QA superado y después `render_final` desde los originales. Comprueba el QA del final y actualiza el panel con la entrega verificada.

La revisión fija los ajustes, las transcripciones, los hashes de los originales y los archivos de música y cierre. Si usaste un modelo de transcripción distinto de `large-v3`, pasa `transcriptModel` a `render_preview`. Para una tarea fallida recuperable, `retry_job` conserva su ID. Si una aprobación antigua carece de insumos fijados y de final verificado, confirma con el propietario que desea volver a revisar, usa `reopen_legacy_revision` y genera una nueva preview para su aprobación.

## Honestidad

Si el material no permite cumplir una regla (por ejemplo, el protagonista no habla en ningún clip), dilo antes de renderizar y propone qué grabar. No presentes como aprobado nada que el usuario no haya aprobado.
