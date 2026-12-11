---
name: ugc-video-editing
description: Diseña y revisa reels verticales a partir del inventario de un negocio con Marketing OS (plan de edición → preview 720p → correcciones → aprobación → final). Úsala para "saca reels", "haz un vídeo de…", "cambia esto del vídeo" o cuando el usuario corrige una preview.
---

# Edición de reels

Escribes un **EditPlan** (JSON) y el motor lo renderiza. Tú no ejecutas FFmpeg. Las decisiones creativas son tuyas; la ejecución y la verificación son del motor.

## Antes de planificar

1. `get_business`: lee el perfil, el idioma del contenido, las preferencias de edición y, sobre todo, las **reglas activas**. Son obligatorias.
2. `list_media` con `analyzed: true`: elige clips por su análisis, sus `moments` y su transcripción (`get_transcript` con `words: true` para cortar en límites de frase).
3. Crea la campaña y el contenido (`create_campaign`, `create_content`) con concepto, copy y plataformas.

## Criterios del plan (por defecto; las reglas del negocio mandan)

- **Gancho en los primeros segundos** (`preferences.editing.hookSeconds`): una acción clara desde el primer plano.
- **Si el vídeo es con voz** (`dialogueLed`): el relato lo lleva la voz original. Corta en límites de palabra y deja que las frases terminen. Mantén imagen y audio **del mismo tramo** cuando la persona habla a cámara (sincronía labial). Usa planos de apoyo solo para ilustrar lo que se explica. Marca `requireNarrationContinuity: true`.
- **Protagonistas con `mustAppear`**: deben verse de forma reconocible y sustancial, no solo un instante.
- **Ritmo natural**: cambia de plano cuando la acción lo pida (orientativo, `shotChangeSeconds`). Evita los zooms digitales grandes, los insertos repetidos y ralentizar la acción bajo una voz que no le corresponde.
- **Orden del proceso**: en recetas, no adelantes el plato terminado si luego vuelves a la masa.
- Subtítulos, cierre, música y color según `preferences.editing`. Los subtítulos terminan antes del cierre.
- Lista en `rulesApplied` los ids de **todas** las reglas activas que el plan respeta.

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
2. Enséñalo: `get_panel_snapshot`, después `marketing_os__set_snapshot` y `marketing_os__focus_content` con `autoplay`, para que el vídeo se reproduzca en el panel de Deska. Explica en dos o tres líneas qué hiciste y qué reglas aplicaste.
3. Si el usuario corrige, usa `request_changes`. Redacta una regla **general y reutilizable** en `ruleText` (no "quita el segundo 4", sino "No empezar con planos de manos sin la cara del pizzaiolo"). Por defecto `learnRule: true`; si la corrección es puntual y no debe repetirse, `learnRule: false`. Después escribe el plan nuevo **respetando la regla nueva** y vuelve al paso 1.
4. Las decisiones tomadas en el panel se leen con `marketing_os__get_pending_decisions`, se ejecutan con las herramientas del núcleo y se confirman con `marketing_os__ack_decisions`.
5. Aprobación explícita: `approve_revision` y después `render_final` (desde los originales). Comprueba el QA del final.

## Honestidad

Si el material no permite cumplir una regla (por ejemplo, el protagonista no habla en ningún clip), dilo antes de renderizar y propone qué grabar. No presentes como aprobado nada que el usuario no haya aprobado.
