# Solicitud de documentación — Interfaz de Referencias de estilo

Documentación para integrar en `docs/guia-de-uso/15-referencias-de-estilo.md` una vez se fusionen las ramas `feat/style-reference` y `feat/style-reference-ui`.

## Pantallas y flujos construidos

1. **Estudio › Estilos (`/app/studio?tab=styles`)**
   - Lista de **Estilos del negocio** reutilizables (tarjetas con ritmo objetivo, perfil de color, subtítulos, rango BPM, indicador «Al pulso», acciones de editar, usar en pieza y eliminar con confirmación).
   - Lista de **Referencias de vídeo** con chips de estado (`En cola`, `Descargando`, `Analizando`, `Esperando análisis visual`, `Listo`, `Error`), filtros por estado, progreso sincronizado con el trabajo `analyze_reference` y borrado con confirmación.
   - Para referencias en estado `awaiting_visual`, bloque destacado con el botón **Copiar instrucción** y el texto exacto para el agente local por MCP (`get_style_reference` + `record_style_analysis` con `expectedVersion`).
   - Diálogo **Nueva referencia** con dos pestañas:
     - **Pegar enlace**: validación HTTPS mediante `publicReferenceLink` e icono/etiqueta automática de plataforma (TikTok, Instagram, YouTube, Vimeo, Facebook).
     - **Subir archivo**: arrastrar y soltar o selector para `MP4`/`MOV`/`WebM`/`M4V`, comprobación en cliente del límite de **50 MB** indicando usar `add_style_reference` con el agente local para archivos mayores, cálculo de SHA-256 y subida firmada en dos pasos.
     - Campo libre **Indicaciones del estilo** (`userBrief`).

2. **Detalle de referencia (`/app/studio/styles/[referenceId]`)**
   - Reproductor de vídeo sincronizado con la **línea de tiempo de planos** (segmentos proporcionales clicables para saltar en el vídeo, ventana de gancho `0–3 s`, marcadores de transición, marcas de pulso musical y bandas de texto en pantalla `superior`/`centro`/`inferior`).
   - Tarjetas de métricas: **Cortes/min**, **Plano medio**, **BPM**, **Cortes al ritmo** y **Gancho**.
   - **Paleta de color y etalonaje**: muestras hexadecimales, etiqueta descriptiva y barras de brillo, contraste, saturación y calidez.
   - **Fotogramas clave**: cuadrícula con código de tiempo, número de plano y motivo (`Gancho`, `Plano`, `Texto`), ampliable en visor lightbox.
   - **Análisis visual del agente**: resumen, encuadre, movimiento de cámara, subtítulos observados, etalonaje, música, estructura narrativa con hitos clicables, texto en pantalla y listas **Así sí** / **Así no**.
   - **Perfil de estilo editable** (`StyleProfile`): formulario completo con controles de rango, selectores, color pickers y listas; guardado con control de versión (`expectedVersion`).
   - Acciones **Guardar como estilo del negocio** (diálogo con nombre) y **Usar en una pieza** (selector de pieza).

3. **Creación de pieza y ficha de pieza (`/app/studio/[contentId]?tab=style`)**
   - Selector opcional **Estilo (opcional)** al crear una pieza (estilos del negocio y referencias listas).
   - Nueva subvista **Estilo** en la ficha de pieza mostrando el estilo aplicado, los campos respetados en la versión (`EditPlan.style.applied`), las comprobaciones y **avisos QA de conformidad con cifras** (p. ej. ritmo de cortes y sincronía al pulso) y botones para **Cambiar estilo** o **Quitar estilo** para la siguiente versión.

4. **Reglas del negocio (`/app/rules`), Buscador global (`Ctrl+K`) y Community Panel de Deska**
   - Tarjeta resumen de **Estilos del negocio** en `/app/rules` con enlace directo a **Estudio › Estilos** (sin duplicar edición).
   - Indexación de estilos del negocio, referencias de vídeo y accesos rápidos en la paleta `Ctrl+K`.
   - En `apps/deska-panel`: tarjeta de **Estilos** en Inicio con recuento y piezas asociadas, insignia de estilo por pieza en el listado de Contenido y tarjeta compacta **Estilo aplicado** en el detalle de la ficha.

## Capturas de revisión visual (no incluidas en Git)

Carpeta local generada en verificación: `apps/web/.screenshots/style-ui/` (390 px y 1440 px en tema claro y oscuro):
- `studio-styles-{1440|390}-{light|dark}.png`
- `new-reference-dialog-{1440|390}-{light|dark}.png`
- `reference-detail-{1440|390}-{light|dark}.png`
- `piece-style-tab-{1440|390}-{light|dark}.png`
- `rules-styles-{1440|390}-{light|dark}.png`

## Brechas conocidas frente al backend actual

- **Streaming y miniaturas remotas de referencias**: el contrato actual de `apps/api` expone `workerReferenceSource` (solo para dispositivos/workers con token de dispositivo), pero no cuenta aún con una ruta de usuario firmada para reproducir el vídeo de referencia ni para servir los JPG de `keyframes` desde almacenamiento remoto. En modo demostración se usan vídeos y fotogramas locales de ejemplo (`/demo/studio/*`); contra la API real, cuando los archivos solo residen en el equipo local, la interfaz muestra el aviso honesto «Solo en el equipo local» sin enlaces rotos.
- **Transporte del panel de Deska (`packages/core/src/panel.ts`)**: `apps/deska-panel` acepta ya las proyecciones opcionales `stylesCount` en `set_snapshot` y `styleName` / `styleSummary` en `contents[]` y `upsert_content` (respetando el límite de profundidad ≤ 4 de Deska). Falta que `toPanelTransport` propague esos campos opcionales desde `buildPanelSnapshot().styleSummary`.
