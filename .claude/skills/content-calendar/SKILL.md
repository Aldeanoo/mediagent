---
name: content-calendar
description: Propone el calendario de publicación de los contenidos aprobados de un negocio con Marketing OS. Úsala para "prepara el calendario", "cuándo publico esto" o al cerrar un lote.
---

# Calendario de contenido

1. `list_contents`: usa solo contenidos `approved` o `final_ready`. Los que estén en revisión pueden entrar como propuesta si el usuario lo pide.
2. `get_business`: canales, objetivos y horarios del negocio. Si faltan horarios, pregúntalos o márcalos como pendientes.
3. Reparte las piezas sin saturar (por defecto, de 3 a 4 por semana y por canal). Pon delante lo que apoya un objetivo con fecha (evento, menú del mes, festivo) y alterna formatos.
4. Guarda con `set_calendar`. Cada entrada lleva fecha ISO con zona horaria, `contentId`, `platform`, `format`, `status: "proposed"` y una nota con el motivo.
5. Presenta el calendario como tabla y pide confirmación. **Publicar o programar en una plataforma siempre requiere confirmación explícita**, y solo se marca como programado cuando la plataforma lo confirma.
6. Actualiza el panel: `get_panel_snapshot` y después `marketing_os__set_snapshot`.
