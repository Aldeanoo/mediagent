---
name: quality-control
description: Revisa una preview o un archivo en alta calidad de Marketing OS antes de enseñarlo o entregarlo, contra los controles técnicos y las reglas del negocio. Úsala siempre tras render_preview y cuando termine el render en alta calidad que encola use_revision.
---

# Control de calidad

1. Llama a `get_content` y lee `preview.qa` o `final.qa` (el archivo en alta calidad) en la versión solicitada. Comprueba duración, resolución, audio y decodificación completa. Si hay subtítulos, comprueba los resultados de `subtitle_content` y `subtitle_timeline` contra el texto y los intervalos esperados. `render_provenance` contrasta el SHA-256 del MP4 con el comprobante del render y los insumos esperados. Con `requireNarrationContinuity` se comprueban además las palabras cortadas y la correspondencia del audio renderizado con el original. Una tarea bloqueada por QA conserva su informe para diagnóstico. Corrige el plan y crea otra versión si hay que cambiar la edición.
2. Abre el storyboard y comprueba el gancho, el encuadre, la presencia del protagonista y la legibilidad de los subtítulos. En un montaje con cierre comprueba que la tarjeta se superpone al último fotograma y que el karaoke termina antes del cierre.
3. Repasa **cada regla activa** del negocio y confirma si el plan y el resultado la cumplen. Si alguna regla tiene `attachments[]` (`do` / `dont` / `reference`), contrasta los fotogramas del storyboard con las imágenes locales (`absolutePath` / `localPath`). Las que no puedas verificar por imagen o datos, márcalas como "no verificable automáticamente". No digas que se cumplen.
4. Comprueba que lo que hay en el copy sale realmente en el vídeo (ingredientes, nombres, precios). No inventes.
5. Resume los bloqueos y los avisos con sus detalles. `qa.passed` permite avisos, por ejemplo una pausa larga. Atribuye cada comprobación a los datos del motor o al visionado.
