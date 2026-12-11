---
name: quality-control
description: Revisa una preview o un final de Marketing OS antes de enseñarlo o entregarlo, contra los controles técnicos y las reglas del negocio. Úsala siempre tras render_preview o render_final.
---

# Control de calidad

1. `get_content`: lee el `qa` del entregable (duración, resolución, audio, decodificación completa y controles de voz si `requireNarrationContinuity`). Si hay un control `blocker` fallido, **no lo enseñes como listo**: corrige el plan y vuelve a renderizar.
2. Mira el storyboard: encuadre, presencia del protagonista si es obligatoria, subtítulos legibles y sin tapar el cierre, y que no haya planos tapados ni movidos.
3. Repasa **cada regla activa** del negocio y confirma si el plan y el resultado la cumplen. Las que no puedas verificar por imagen o datos, márcalas como "no verificable automáticamente". No digas que se cumplen.
4. Comprueba que lo que hay en el copy sale realmente en el vídeo (ingredientes, nombres, precios). No inventes.
5. Resume en una tabla corta: control, resultado y detalle. Si mencionas una revisión humana, distingue lo comprobado automáticamente de lo que debe mirar una persona.
