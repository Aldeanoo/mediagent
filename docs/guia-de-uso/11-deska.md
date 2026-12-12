# 11. Deska, MCP y skills

Marketing OS se ha diseñado desde el principio para que puedas trabajar **directamente con tu agente de IA** por **MCP** (sin necesidad de abrir la Web App ni crear cuenta en Supabase) y revisar los entregables visualmente en el **Community Panel de Deska**.

![Panel de Deska en revisión de contenido](../../tools/deska-panel-dev/screenshots/contenido-1200.png)

## 1. Cargar y usar el Community Panel de Deska

### Paso 1. Cargar el panel desde `apps/deska-panel`

1. En Deska, abre **Marketplace → Yours → My panels → Create a panel → Load a folder**.
2. Selecciona la carpeta **`apps/deska-panel`** del repositorio (contiene `panel.json`, versión `0.4.0`, SDK `8`).
   - Si Deska muestra **What to fix**, corrige lo indicado y vuelve a cargar la misma carpeta.
3. Añade el panel al canvas y concede los permisos que solicita (`agent` y `notify`).
4. Este es el flujo recomendado de desarrollo: las nuevas entregas copiadas en `apps/deska-panel/media/` aparecen al recargar la misma carpeta, sin copiar el panel a otra ruta.

Para compartir una copia empaquetada, ejecuta `pnpm panel:release` y carga `extension/deska-panel`. También puedes configurar `MOS_PANEL_DIR` para que el núcleo copie las entregas a esa carpeta.

![Panel de Deska mostrando una pieza aprobada](../../tools/deska-panel-dev/screenshots/aprobado-1200.png)

### Paso 2. Conectar tu agente con las 15 acciones del panel

En una tarea de Deska, el agente comprueba el panel con `panels_connected` (las herramientas directas llevan prefijo `marketing_os__`, o bien usa `panel_action`) y sincroniza el estado local desde MCP mediante `get_panel_snapshot`.

El manifiesto [`apps/deska-panel/panel.json`](../../apps/deska-panel/panel.json) declara **15 acciones** (3 de lectura y 12 de escritura):

| Tipo | Acción | Para qué sirve |
| --- | --- | --- |
| Lectura | `get_panel_state` | Devuelve recuentos, fichas presentes, ficha enfocada y decisiones sin negocio asignado. |
| Lectura | `get_pending_decisions` | Lee hasta 4 decisiones pendientes por página (aprobaciones o cambios con `learnRule`). |
| Lectura | `get_website_request` | Comprueba si el usuario pulsó **Generar sitio web** en el panel. |
| Escritura | `set_snapshot` | Carga la proyección completa del negocio (`setSnapshot` de `get_panel_snapshot`). |
| Escritura | `upsert_content` | Inserta o actualiza una ficha con su vídeo 9:16, póster y hasta 10 fotogramas. |
| Escritura | `remove_content` | Retira una ficha que ya no existe en el núcleo. |
| Escritura | `set_job` | Actualiza estado, barra de progreso y error de un trabajo. |
| Escritura | `set_rules` | Reemplaza la lista de reglas activas e inactivas mostradas. |
| Escritura | `set_calendar` | Reemplaza las entradas del calendario editorial. |
| Escritura | `focus_content` | Abre una ficha concreta en el panel (admite `autoplay`). |
| Escritura | `ack_decisions` | Confirma en la cola el resultado definitivo de cada decisión (`applied`, `stale`, `not_found`, `rejected`). |
| Escritura | `set_website` | Muestra el estado, captura o error de la compilación Astro. |
| Escritura | `set_intake_preview` | Devuelve la vista previa de archivos de una carpeta local solicitada con **Send to task**. |
| Escritura | `set_intake_batch` | Informa el estado e IDs importados tras confirmar una carpeta. |
| Escritura | `set_intake_catalog` | Actualiza campañas y dispositivos disponibles en el diálogo **Subir contenido** del panel. |

![Pestaña Sitio web en el panel de Deska](../../tools/deska-panel-dev/screenshots/web-1200.png)

### Paso 3. Ciclo de decisiones y presupuesto de medios

- **Presupuesto de paquete:** el panel reserva hasta **18 MB de medios** dentro de un límite total de **20 MB** (hasta 3 juegos de vídeo + póster + storyboard por defecto, configurables con `MOS_PANEL_MAX_MEDIA` hasta 14). Recarga la carpeta del panel si `get_panel_snapshot` empaquetó un MP4 nuevo en `apps/deska-panel/media/`.
- **Tramitar decisiones del usuario:** cuando pulses **Aprobar** o **Pedir cambios** (con la casilla **Guardar como regla**), la decisión se guarda en la cola local del panel. El agente lee `get_pending_decisions`, ejecuta `approve_revision` o `request_changes` en MCP, confirma con `ack_decisions` y actualiza la ficha con `upsert_content`.
- **Subir material desde Deska:** en **Subir contenido → Usar carpeta del dispositivo**, pega la ruta absoluta y pulsa **Send to task** en la barra del panel; tras ver la vista previa, pulsa **Confirmar importación** y vuelve a enviarla al agente.

*(También puedes abrir el banco de pruebas de los 18 escenarios en tu navegador ejecutando `node tools/deska-panel-dev/serve.mjs` y abriendo `http://127.0.0.1:4173/dev/harness.html`.)*

## 2. Configurar el servidor MCP (`.mcp.json`)

El repositorio incluye [`.mcp.json`](../../.mcp.json) en la raíz para cualquier cliente MCP por `stdio`:

```json
{
  "mcpServers": {
    "marketing-os": {
      "command": "pnpm",
      "args": ["--silent", "--filter", "@mos/mcp", "start"]
    }
  }
}
```

### Paso a paso

1. Registra [`.mcp.json`](../../.mcp.json) en tu cliente MCP fijando la **raíz del repositorio** como directorio de trabajo.
   - **Nota para Windows:** si tu cliente no encuentra `pnpm` directamente, usa `command: "cmd.exe"` y `args: ["/d", "/c", "pnpm --silent --filter @mos/mcp start"]`.
2. Comprueba que el servidor responde llamando a `list_businesses` y después a `get_business` con `{"business": "fuoco-lento"}`.
3. Todas las herramientas (salvo `list_businesses`, `create_business` y `check_hardware`) aceptan `business?` (slug o ID); si se omite, usan `MOS_DEFAULT_BUSINESS` o el único negocio local existente.

### Flujo recomendado y herramientas principales (34 herramientas)

El servidor [`packages/mcp/src/server.ts`](../../packages/mcp/src/server.ts) expone **34 herramientas**. El orden de trabajo recomendado para un agente es:

1. **Contexto del negocio:** `list_businesses`, `get_business`, `create_business`, `update_business`, `add_rule`, `set_rule_active`, `check_hardware`.
2. **Inventario (sin tocar originales):** `preview_source_folder` → confirmación humana → `add_source_folder` + `import_media` (con el `manifest` de la vista previa) → `wait_for_jobs` → `list_media` → `prepare_media` (`contact_sheet`, `transcribe`, `proxy`, `photo_enhance`) → `get_contact_sheet` / `get_transcript` → `record_media_analysis`.
3. **Producción y revisión de reels:** `create_campaign` → `create_content` → `render_preview` → `wait_for_jobs` → `get_content` (revisar QA y storyboard) → `get_panel_snapshot` → si hay cambios: `request_changes` (`learnRule: true` por defecto) y nuevo `render_preview` → cuando esté listo: `approve_revision` → `render_final`. *(Para revisiones locales antiguas sin insumos fijados existe `reopen_legacy_revision`, y para trabajos fallidos `get_job_status` / `retry_job`.)*
4. **Calendario, informes y web:** `get_calendar`, `set_calendar`, `write_report`, `list_reports`, `generate_website`, `preview_website`.

Consulta los parámetros exactos de las 34 herramientas en [Referencia de herramientas MCP](../mcp-tools.md).

## 3. Skills del repositorio (`.agents/skills/`)

El repositorio incluye **6 skills operativas** en `.agents/skills/` para que tu agente siga el procedimiento exacto de cada fase sin saltarse controles:

| Skill | Archivo | Cuándo activarla |
| --- | --- | --- |
| `business-onboarding` | [`.agents/skills/business-onboarding/SKILL.md`](../../.agents/skills/business-onboarding/SKILL.md) | Dar de alta un negocio nuevo en 6 rondas sin inventar datos. |
| `media-inventory` | [`.agents/skills/media-inventory/SKILL.md`](../../.agents/skills/media-inventory/SKILL.md) | Inventariar una carpeta grabada, preparar hojas de contacto/transcripciones y redactar el informe de inventario. |
| `ugc-video-editing` | [`.agents/skills/ugc-video-editing/SKILL.md`](../../.agents/skills/ugc-video-editing/SKILL.md) | Diseñar el `EditPlan`, renderizar preview 720p, aplicar correcciones, aprender reglas y llegar al máster final. |
| `quality-control` | [`.agents/skills/quality-control/SKILL.md`](../../.agents/skills/quality-control/SKILL.md) | Pasar la puerta de QA técnica, visual (storyboard y zonas seguras 9:16) y de reglas tras cada `render_preview` o `render_final`. |
| `content-calendar` | [`.agents/skills/content-calendar/SKILL.md`](../../.agents/skills/content-calendar/SKILL.md) | Proponer 2 semanas de calendario usando solo piezas aprobadas y redactar copy nativo por red. |
| `website-studio` | [`.agents/skills/website-studio/SKILL.md`](../../.agents/skills/website-studio/SKILL.md) | Generar y previsualizar el sitio Astro con medios aprobados y gestionar peticiones del panel. |

> **Nota para mantenedores:** la carpeta `.agents/skills/` contiene las versiones más recientes usadas por los agentes en `master` (con pasos ampliados de ingesta en Deska, zonas seguras 9:16 y tablas de QA). Antes de ejecutar `pnpm skills` (que copia `skills/` sobre `.agents/skills/` y `.claude/skills/`), comprueba qué carpeta tiene los cambios más recientes.

---

[← 10. Asistente lateral y chat](10-asistente.md) · [Índice](00-indice.md) · Siguiente: [12. Configuración y temas →](12-configuracion-y-temas.md)
