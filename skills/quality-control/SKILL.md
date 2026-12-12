---
name: quality-control
description: Revisa una preview o un archivo en alta calidad de Marketing OS antes de enseñarlo o entregarlo, contra los controles técnicos y las reglas del negocio. Úsala siempre tras render_preview, cuando termine el render en alta calidad que encola use_revision y cuando termine el trabajo de upload_version.
---

# Control de calidad

Revisa siempre el entregable con datos objetivos del motor y con inspección visual del storyboard antes de enseñarlo al usuario o entregarlo.

## 1. Controles automáticos del motor

1. Llama a `get_content` y lee `preview.qa` o `final.qa` (el archivo en alta calidad) en la versión que revisas.
2. Verifica duración, resolución, FPS, códecs, `sdr_bt709`, decodificación completa (`full_decode`) y trazabilidad (`render_provenance`, que contrasta el SHA-256 del MP4 con el comprobante del render y los insumos esperados).
3. Si hay subtítulos, comprueba `subtitle_content` y `subtitle_timeline` (sin solapamientos y terminados antes del cierre).
4. Si `requireNarrationContinuity` está activo, revisa `narration_source_cuts`, `narration_words`, `audio_encoded_words`, `audio_loudness`, `audio_true_peak` y el aviso `narration_pauses` (umbral ≤ 1,6 s entre palabras).
5. **Bloqueos vs avisos**:
   - Si falla cualquier control `blocker`, **no enseñes el vídeo como listo**: corrige el plan y crea otra versión. Una tarea bloqueada por QA conserva su informe para diagnóstico.
   - `qa.passed` puede ser `true` con avisos (`warning`, p. ej. una pausa > 1,6 s). Analiza cada aviso: si procede de aire muerto recortable, corrígelo antes de entregar.

## 2. Revisión visual del storyboard (retención, encuadre y zonas seguras 9:16)

Abre todos los fotogramas del storyboard y comprueba:

- **Gancho (0–3 s)**: el primer fotograma ya muestra acción clara (sin barridos descuadrados ni fundidos desde negro) y tiene un rótulo de gancho legible si el vídeo se consumirá en silencio.
- **Ritmo y zona media**: detecta bloques planos (tres o más fotogramas consecutivos del mismo plano estático sin cambio visual) y entradas sucias al inicio de cada clip (barridos, planos tapados, desenfoque).
- **Protagonista y legibilidad**: confirma que el protagonista con `mustAppear` se reconoce con claridad y que los subtítulos contrastan bien, sin errores graves de transcripción ni palabras cortadas.
- **Zonas seguras 9:16 (1080×1920)**: comprueba que rostros, rótulos, subtítulos y texto del cierre quedan dentro del área segura universal (`900×1400` centrada; libres `~120 px` arriba, `~320 px` abajo y `~120 px` a la derecha). Si los subtítulos del motor o la tarjeta de cierre invaden la banda inferior de `320 px`, repórtalo explícitamente distinguiendo si se arregla en el plan o requiere cambio en el activo de marca / motor.
- **Cierre**: verifica que la tarjeta se superpone al último fotograma sin subtítulos encima y que su duración no deja varios segundos de silencio congelado sin música.

## 3. Reglas del negocio y veracidad del copy

1. Repasa **cada regla activa** del negocio (`get_business`) y confirma con evidencia si el plan y el resultado la cumplen. Si una regla incluye `attachments[]` (`do` = «así sí», `dont` = «así no», `reference` = «referencia»), compara los fotogramas del storyboard contra esas imágenes locales (`absolutePath` / `localPath`) y reporta cualquier desviación visual (por ejemplo, si el vídeo reproduce un patrón marcado como `dont`). Lo que no pueda comprobarse con imagen o métricas del motor (por ejemplo, naturalidad exacta de la entonación o ausencia de artefactos auditivos fuera de las palabras medidas), márcalo como **«requiere revisión humana»**; nunca afirmes que se cumple sin comprobarlo.
2. Verifica que todo lo mencionado en el copy (ingredientes, platos, nombres, horarios, precios) aparece realmente en el vídeo o en el perfil del negocio. No inventes datos.

## 4. Estilo de la pieza

Si la versión incluye `editPlan.style`, lee el perfil fijado y los controles `style_*`. Resume las variaciones con unidades, por ejemplo «La referencia propone planos de 1,1–1,9 s y el reel corta cada 2,23 s de media». Los controles de estilo son avisos. Revisa a mano las diferencias en gancho y estructura, encuadre, movimiento, transiciones, apariencia del texto y música. Los cortes medidos corresponden a cambios visuales detectables y la comparación musical usa ±80 ms. Si un aviso se debe a una regla activa, explica la decisión con esa regla.

### Versión subida (`origin: "upload"`)

Un vídeo subido con `upload_version` no tiene plan, así que no hay controles de duración contra el plan, subtítulos, narración ni `render_provenance`. Cuando la pieza tiene un estilo, `style_upload_unchecked` avisa de que la versión subida carece del plan necesario para verificar su conformidad. Revísala así:

1. En `get_content`, lee `final.qa` (el archivo publicado) y `preview.qa` (la copia de 720p). Ambos deben estar superados; si no, la versión no existiría. Comprueba `video_codec`, `container_tracks`, `full_decode`, `sdr` (archivo publicado tal cual o reempaquetado) o `sdr_bt709` (archivo convertido o vista previa) y `resolution` en la vista previa. En un archivo publicado tal cual, un `audio_stream` que no es AAC es un aviso, no un bloqueo.
2. Lee `upload.warnings`, `upload.converted` y `upload.remuxed`. Cuenta cada aviso al usuario con su mensaje (sin audio, duración, cadencia, tamaño, audio convertido a AAC). Si `converted` es `true`, di que se convirtió a H.264 SDR para que se vea bien en redes. Si `remuxed` es `true`, di que se reempaquetó en MP4 sin recodificar la imagen. Un vídeo que no se pudo usar nunca llega aquí: `upload_version` lo rechazó con `upload_rejected`.
3. Haz la revisión visual de la sección 2 sobre el storyboard de la versión. El montaje no es tuyo: describe lo que ves (gancho, zonas seguras, cierre, texto quemado) y propone cambios como versión nueva o como otra exportación, sin decir que la versión está mal hecha si cumple los controles.
4. Repasa las reglas activas y el copy como en la sección 3. La versión no tiene `rulesApplied`: todo lo que no veas en el storyboard o en los datos es **«requiere revisión humana»**.

## 5. Formato del informe de revisión

Resume el resultado en una tabla corta con **control, fuente (motor / storyboard / revisión humana), resultado y detalle** (con marcas de tiempo si hay hallazgos).

## Referencias incorporadas

Comprobaciones de gancho en fotograma 0, detección de zona media plana y zonas seguras 9:16 incorporadas a partir de la evaluación práctica de `short-form-video`; comprobación de aire muerto, cortes en acción y entradas de clip adaptadas de `video-editing` (ver `docs/skill-trials/video.md`).
