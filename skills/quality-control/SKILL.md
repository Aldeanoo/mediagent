---
name: quality-control
description: Revisa una preview o un archivo en alta calidad de Marketing OS antes de enseñarlo o entregarlo, contra los controles técnicos y las reglas del negocio. Úsala siempre tras render_preview, cuando termine el render en alta calidad que encola use_revision y cuando termine el trabajo de upload_version.
---

# Control de calidad

1. Llama a `get_content` y lee `preview.qa` o `final.qa` (el archivo en alta calidad) en la versión solicitada. Comprueba duración, resolución, audio y decodificación completa. Si hay subtítulos, comprueba los resultados de `subtitle_content` y `subtitle_timeline` contra el texto y los intervalos esperados. `render_provenance` contrasta el SHA-256 del MP4 con el comprobante del render y los insumos esperados. Con `requireNarrationContinuity` se comprueban además las palabras cortadas y la correspondencia del audio renderizado con el original. Una tarea bloqueada por QA conserva su informe para diagnóstico. Corrige el plan y crea otra versión si hay que cambiar la edición.
2. Abre el storyboard y comprueba el gancho, el encuadre, la presencia del protagonista y la legibilidad de los subtítulos. En un montaje con cierre comprueba que la tarjeta se superpone al último fotograma y que el karaoke termina antes del cierre.
3. Repasa **cada regla activa** del negocio y confirma si el plan y el resultado la cumplen. Si alguna regla tiene `attachments[]` (`do` / `dont` / `reference`), contrasta los fotogramas del storyboard con las imágenes locales (`absolutePath` / `localPath`). Las que no puedas verificar por imagen o datos, márcalas como "no verificable automáticamente". No digas que se cumplen.
4. Comprueba que lo que hay en el copy sale realmente en el vídeo (ingredientes, nombres, precios). No inventes.
5. Resume los bloqueos y los avisos con sus detalles. `qa.passed` permite avisos, por ejemplo una pausa larga. Atribuye cada comprobación a los datos del motor o al visionado.

## Versión subida (`origin: "upload"`)

Un vídeo subido con `upload_version` no tiene plan, así que no hay controles de duración contra el plan, subtítulos, narración ni `render_provenance`. Revísalo así:

1. En `get_content`, lee `final.qa` (el archivo publicado) y `preview.qa` (la copia de 720p). Ambos deben estar superados; si no, la versión no existiría. Comprueba `video_codec`, `container_tracks`, `full_decode`, `sdr` (archivo publicado tal cual o reempaquetado) o `sdr_bt709` (archivo convertido o vista previa) y `resolution` en la vista previa. En un archivo publicado tal cual, un `audio_stream` que no es AAC es un aviso, no un bloqueo.
2. Lee `upload.warnings`, `upload.converted` y `upload.remuxed`. Cuenta cada aviso al usuario con su mensaje (sin audio, duración, cadencia, tamaño, audio convertido a AAC). Si `converted` es `true`, di que se convirtió a H.264 SDR para que se vea bien en redes. Si `remuxed` es `true`, di que se reempaquetó en MP4 sin recodificar la imagen. Un vídeo que no se pudo usar nunca llega aquí: `upload_version` lo rechazó con `upload_rejected`.
3. Abre el storyboard y revisa gancho, encuadre, zonas seguras y cierre. El montaje no es tuyo: describe lo que ves y propone cambios como versión nueva o como otra exportación, sin decir que la versión está mal hecha si cumple los controles.
4. Repasa las reglas activas y el copy como en los pasos 3 y 4. La versión no tiene `rulesApplied`: lo que no veas en el storyboard o en los datos es "no verificable automáticamente".
