# 07. Calendario editorial

El calendario de Marketing OS organiza cuándo y en qué red se publicará cada pieza aprobada. Como el producto **no publica automáticamente sin tu autorización**, el calendario funciona como hoja de ruta compartida entre la Web App, tus agentes MCP y el panel de Deska.

## Moverte por el calendario (`/app/calendar`)

1. Abre **Calendario** en la barra lateral (`/app/calendar`).
2. Alterna la vista desde la barra de la página (`?tab=month`, `?tab=week` o `?tab=agenda`):
   - **Mes:** cuadrícula mensual completa para ver el ritmo editorial de varias semanas.
   - **Semana:** vista semanal detallada con los bloques del periodo.
   - *(En pantallas estrechas o móvil aparece automáticamente debajo el bloque **Eventos del periodo** en formato lista.)*
3. Usa **Mes anterior** / **Semana anterior**, **Hoy** y **Mes siguiente** / **Semana siguiente** para desplazarte por las fechas.

## Crear, editar y reprogramar publicaciones

### Crear un evento

1. Haz clic sobre cualquier casilla de día en el calendario para abrir el cuadro **Nuevo evento**.
2. Rellena los campos:
   - **Título:** nombre breve de la publicación.
   - **Pieza de contenido (opcional):** selecciona una pieza de tu Estudio de contenido.
   - **Fecha** y **Hora** (predeterminada: `09:00`).
   - **Red:** plataforma donde se publicará (`Instagram`, `TikTok`, `Facebook`, `YouTube`, etc.).
   - **Estado:** elige en qué fase está la entrada:
     - **Propuesto** (`proposed`): fecha sugerida pendiente de tu visto bueno.
     - **Confirmado** (`confirmed`): fecha cerrada y lista para publicar manualmente.
     - **Publicado** (`published`): ya se publicó en la red.
3. Pulsa **Guardar evento**.

> **Importante — Piezas vinculadas frente a notas sueltas:**
> - Los eventos **vinculados a una pieza de contenido** se guardan en el calendario oficial del negocio a través de la API (`calendar.json` / tabla `calendar` en Supabase) y se sincronizan con tu agente MCP y el panel de Deska.
> - Los eventos **sin pieza vinculada** (notas o recordatorios sueltos) se guardan únicamente en el almacenamiento local (`localStorage`) de tu navegador actual.

### Reprogramar arrastrando y editar

- **Arrastrar y soltar (escritorio):** arrastra la tarjeta de un evento hacia otra casilla de día para cambiar su fecha conservando la hora configurada.
- **Editar o eliminar:** haz clic sobre cualquier evento para abrir **Editar evento**. Desde ahí puedes saltar a la pieza con **Ver pieza vinculada**, cambiar fecha/red/estado o pulsar **Eliminar → Confirmar eliminación**.

## Trabajar el calendario con el asistente o con MCP

- **Desde el asistente lateral (`Ctrl+J`):** pídele programar una pieza (por ejemplo: *«Propón publicar el reel del horno el jueves a las 19:00 en Instagram»*). El asistente devolverá una tarjeta **Añadir al calendario** que solo se aplica tras pulsar **Confirmar propuesta**.
- **Desde un agente MCP:** la skill [`content-calendar`](../../skills/content-calendar/SKILL.md) lee el calendario actual con `get_calendar`, propone dos semanas de publicaciones usando **solo piezas en estado `approved` o `final_ready`**, y guarda las entradas en estado `proposed` mediante `set_calendar` pasando `expectedVersion` (para evitar pisar cambios concurrentes).
- **Desde Deska:** el panel comunitario muestra el calendario actualizado mediante la acción `set_calendar`.

## Confirmación fuera del producto

Una vez que hayas publicado realmente la pieza en Instagram, TikTok, YouTube o Facebook:

1. Cambia su estado en el calendario a **Publicado** (`published`).
2. Si quieres dejar un comprobante de publicación preparada en las métricas operativas, puedes usar el bloque de preparación manual en **Analíticas → Resumen** (cuando `MOS_ANALYTICS_MANUAL_PREPARATION=1`).

---

[← 06. Reglas del negocio](06-reglas-de-negocio.md) · [Índice](00-indice.md) · Siguiente: [08. Estudio web (Astro y Umami) →](08-estudio-web.md)
