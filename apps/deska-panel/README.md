# Marketing OS para Deska

Panel comunitario para consultar el inventario, seguir trabajos, revisar versiones de contenido, consultar el calendario y las reglas del negocio, y solicitar la generación de un sitio web. El agente envía datos del núcleo de Marketing OS. Las decisiones del usuario quedan en el almacenamiento local de Deska hasta que el agente las tramita.

## Cargar el panel

Flujo recomendado para desarrollo: carga directamente `apps/deska-panel` en Deska (**Marketplace → Yours → My panels → Create a panel → Load a folder**). Así las entregas nuevas que el núcleo copie en `apps/deska-panel/media/` aparecen al recargar la misma carpeta, sin copiar el panel a otra ruta. `pnpm panel:release` es para compartir un paquete preparado; también puedes establecer `MOS_PANEL_DIR` en `extension/deska-panel`.

1. Para compartir una copia empaquetada, desde la raíz ejecuta `pnpm panel:release`. El script limpia `extension/deska-panel/`, copia los archivos runtime (incluida `media/` si existe, hasta el presupuesto de 18 MB) y ejecuta `pnpm panel:check` sobre el resultado.
2. En Deska, abre **Marketplace → Yours → My panels → Create a panel → Load a folder**.
3. Selecciona `extension/deska-panel`, la carpeta generada con `panel.json` y los archivos de runtime (sin documentación ni herramientas de desarrollo). Si necesitas cargar el paquete directamente desde el código fuente con `media/` generada por `get_panel_snapshot`, `apps/deska-panel` también es cargable directamente al estar libre de archivos de desarrollo. Si Deska muestra **What to fix**, revisa ahí el resultado de sus comprobaciones.
4. Añade el panel al canvas y permite el acceso al MCP del panel. Los avisos son opcionales.
5. En una tarea de Deska, consulta `panels_connected` y pide al agente `get_panel_snapshot` del negocio. Envía el objeto `setSnapshot` a `set_snapshot` y cada elemento de `upsertContents` a `upsert_content` con el `businessId` de la proyección. Usa `focus_content` con el ID de una ficha para abrirla.
6. Tras cambiar el manifiesto o los archivos del panel, vuelve a ejecutar `pnpm panel:release`, recarga la misma carpeta en Deska y consulta `panels_connected` para comprobar los esquemas activos. Mantener la ruta conserva el almacenamiento de desarrollo.

**Try an action** ejecuta las mismas validaciones que una tarea. Para datos anidados como el snapshot usa una tarea. Si la lista de herramientas omite acciones (`withheld`), usa `panel_action` con el identificador de `panels_connected`. Los nombres de las herramientas directas llevan el prefijo `marketing_os__`. [Paneles locales en Deska](https://www.deska.dev/docs/panel-debugging) · [Acciones MCP](https://www.deska.dev/docs/panel-mcp)

## Diseño

El panel replica en CSS las primitivas de shadcn/ui **new-york**. Usa papel cálido `#F7F3EC`, tarjetas `#FFFDF8` y terracota `#B83823` para la acción principal y el foco. El radio base es `0.625rem`. Los controles usan alturas de 32, 36 o 40 px según su tamaño. Plus Jakarta Sans se usa en la interfaz, Fraunces en los nombres del negocio y la pieza, y JetBrains Mono en versiones, duraciones e identificadores. Las fuentes y sus licencias OFL están en `fonts/`.

En la revisión, la cabecera muestra estado, versión y duración. El vídeo 9:16 usa póster y controles nativos, con los fotogramas alineados debajo. En escritorio, el bloque de revisión queda a su lado. En pantallas estrechas queda debajo. **Pedir cambios** abre el campo de texto y la casilla **Guardar como regla**. Los identificadores y las rutas quedan en detalles técnicos plegables.

Las etiquetas de estado y sus tonos se definen en un solo mapa de [views.js](views.js). Las reglas muestran el origen y si están activas. Los trabajos usan el elemento nativo `progress` y el inventario agrupa recuentos y miniaturas. [panel.css](panel.css) incluye las variantes de botón, las piezas de tarjeta, las pestañas, los campos, el separador, el esqueleto, las alertas y los estilos de interruptor y tooltip. Las transiciones duran 150 ms y se desactivan con `prefers-reduced-motion`.

## Acciones

Los ejemplos usan datos abreviados del banco local. El manifiesto declara los campos completos a partir de los contratos de `@mos/schemas`. Para cada escritura parcial con ámbito opcional, envía el `businessId` leído junto a la proyección. Así una llamada retrasada de otro negocio devuelve `conflict`.

| Acción | Entrada de ejemplo | Resultado |
| --- | --- | --- |
| `set_snapshot` | `setSnapshot` de `get_panel_snapshot`, o `snapshot` de [tools/deska-panel-dev/fixtures.js](../../tools/deska-panel-dev/fixtures.js) | Reemplaza la vista del negocio. Los fotogramas se mandan por separado. |
| `upsert_content` | `{ ...card, businessId: "biz_fuoco", storyboardFiles }` | Actualiza una ficha con sus medios locales. |
| `remove_content` | `{ "businessId": "biz_fuoco", "contentId": "cnt_fuoco_01" }` | Retira una ficha de la vista. |
| `set_job` | `{ ...job, businessId: "biz_fuoco", status: "failed" }` | Actualiza estado, progreso y mensaje de un trabajo. |
| `set_rules` | `{ "businessId": "biz_fuoco", "rules": [{ "id": "rul_fuoco_01", "text": "Abrir con una acción en cocina.", "source": "manual", "active": false }] }` | Sustituye las reglas mostradas. |
| `set_calendar` | `{ "businessId": "biz_fuoco", "entries": [] }` | Sustituye las entradas del calendario. |
| `focus_content` | `{ "businessId": "biz_fuoco", "contentId": "cnt_fuoco_01", "autoplay": false }` | Abre la ficha y, si se solicita, intenta reproducir el vídeo. |
| `get_panel_state` | `{}` | Devuelve `counts`, `contents` y, si existen, `businessId`, `focusedContent` y `unassignedDecisions`. Las fichas se referencian con `{ contentId, revision }`. |
| `get_pending_decisions` | `{}` o `{ "businessId": "biz_fuoco", "afterDecisionId": 4 }` | Devuelve hasta cuatro decisiones, el negocio y `hasMore`. |
| `ack_decisions` | `{ "businessId": "biz_fuoco", "decisions": [{ "contentId": "cnt_fuoco_01", "revision": 2, "decisionId": 5, "outcome": "applied" }] }` | Confirma resultados definitivos de la cola. |
| `get_website_request` | `{}` | Devuelve `{ request: { businessId, requestedAt } }` si hay solicitud. |
| `set_website` | `setWebsite` de `get_panel_snapshot`, o `website` de [tools/deska-panel-dev/fixtures.js](../../tools/deska-panel-dev/fixtures.js) | Actualiza el trabajo web y muestra su resultado o su error. |
| `set_intake_preview` | `{ "businessId": "biz_fuoco", "requestId": "req_1", "manifest": "…", "total": 4, "files": [] }` | Devuelve la vista previa de una carpeta local solicitada desde **Subir contenido**. |
| `set_intake_batch` | `{ "businessId": "biz_fuoco", "requestId": "req_1", "status": "completed", "total": 4 }` | Actualiza el estado y los IDs importados tras confirmar la carpeta. |
| `set_intake_catalog` | `setIntakeCatalog` de `get_panel_snapshot` | Actualiza campañas y equipos disponibles en el diálogo **Subir contenido**. |

Una escritura responde `{ ok: true, revision }` o `{ ok: false, error }`. Su `revision` es la revisión del almacenamiento del panel. La revisión de una ficha es un número distinto. Las lecturas mantienen su forma de respuesta cuando devuelven un error. El panel muestra los errores de acción en español.

### Tramitar decisiones

1. Lee `get_pending_decisions` con `{}`. Usa el `businessId` del lote y consulta `get_content` para resolver el número de revisión al ID del núcleo. Comprueba si la decisión sigue vigente o si ya se aplicó.
2. En una solicitud de cambios, transmite el texto y `learnRule`. Si el campo falta en una decisión antigua, usa `false`. Marcar **Guardar como regla** acompaña la misma decisión de cambios.
3. Envía `ack_decisions` con `businessId`, `contentId`, `revision`, `decisionId` y un resultado por decisión. Usa `applied` si la operación consta en el núcleo, `stale` si cambió o cerró la revisión, `not_found` si el núcleo confirma que el contenido ya no existe y `rejected` para un rechazo definitivo que permita otro intento. Reenviar el mismo ACK conserva el resultado. Se admite el ACK antiguo sin IDs de intento para primeros intentos inequívocos del negocio activo.
4. Deja los fallos transitorios en cola. Cuando `hasMore` sea verdadero, sigue con `{ businessId, afterDecisionId }` usando el ID de la última decisión **leída**. Para reintentar lo pendiente, comienza otra pasada sin cursor. Si la lectura devuelve `conflict`, vuelve a consultar con el negocio correspondiente activo.
5. Proyecta el resultado con `upsert_content` o retira la ficha con `remove_content` si el núcleo confirma su ausencia.

La cola persiste al recargar o cambiar de negocio. Una revisión admite una decisión pendiente con un ID estable. Si el panel recibe una revisión superior o el cierre de la actual, retira la decisión obsoleta. Una decisión rechazada admite un nuevo intento con un ID nuevo. Las decisiones heredadas que carecen de un negocio identificable se conservan y se contabilizan en `unassignedDecisions`.

### Sitio web y demo del núcleo

En **Sitio web**, pulsa **Generar sitio web**. El agente lee `get_website_request`, llama a `generate_website` para ese negocio y devuelve `setWebsite` de `get_panel_snapshot`. El panel puede mostrar la compilación, el fallo o el resultado con una captura y la ruta local plegada.

### Añadir material y crear piezas

En **Subir contenido**, elige **Usar carpeta del dispositivo** y pega la ruta absoluta. Cada solicitud real se envía al agente con **Send to task** en la barra del panel. Tras recibir la vista previa, pulsa **Confirmar importación** y vuelve a enviarla. La transferencia firmada de archivos desde el navegador se realiza en Estudio de contenido de la Web App. El panel con acceso de agente funciona dentro del sandbox de Deska. En **Ejemplo** se simulan las dos vías.

El agente procesa las solicitudes del panel así:

1. Para `preview_source_folder`, llama a la herramienta MCP del mismo nombre con `path`, `recursive` y `limit: 30`. Envía `set_intake_preview` con `businessId`, `requestId`, `manifest`, `total` y `files`, o con `error` si falla. Acorta los nombres para el panel a 255 caracteres. Para otro equipo vinculado, usa las rutas de ingesta de la API con su ID y añade `previewJobId` a la respuesta.
2. Para `import_media`, comprueba que la solicitud incluye la confirmación y la huella. En el equipo de Deska usa `add_source_folder` e `import_media` con la ruta indicada. Para otro equipo, confirma la vista previa correspondiente mediante la API. Envía `set_intake_batch` con el mismo `requestId` y el estado del trabajo. Al acabar, envía los IDs del inventario y el total, y actualiza `set_snapshot` y `set_intake_catalog`. Usa `prepare_media` si se solicitaron derivados locales.
3. Para `create_piece`, usa el título, objetivo, red, campaña y los IDs seleccionados. En un espacio local usa `create_content` y `render_preview` para la primera propuesta de vídeo. Envía el trabajo y la ficha al panel con `set_job` y `upsert_content`. En modo conectado puedes usar la ruta de creación de piezas de la API.

El Panel web se actualiza con Realtime o consultas periódicas. El panel de Deska refleja las acciones que recibe del agente.

`pnpm exec tsx scripts/e2e-demo.ts` recorre la corrección, la aprobación y el render final del negocio de ejemplo. Los argumentos `preview`, `correction` y `approve` detienen el recorrido en la etapa indicada. Cada ejecución reutiliza los derivados del inventario y crea un Reel con previsualizaciones nuevas e insumos fijados. Los transportes `demo-panel-*.json` quedan en `workspaces/fuoco-lento/reports/`.

## Banco de pruebas en el navegador

El banco de pruebas y los scripts de validación viven fuera del paquete del panel, en `tools/deska-panel-dev/`, para que `apps/deska-panel/` no contenga archivos de gestor de paquetes ni utilidades de desarrollo rechazadas por Deska.

Desde la raíz, con Node 24, pnpm y FFmpeg. Pasa el `final.mp4` autorizado como origen de solo lectura.

```powershell
pnpm install --frozen-lockfile
node tools/deska-panel-dev/generate-media.mjs '<ruta-absoluta-al-final.mp4>'
node tools/deska-panel-dev/serve.mjs
```

Abre `http://127.0.0.1:4173/dev/harness.html`. El selector cubre los 18 escenarios. Incluye arranque sin snapshot, carga, negocio sin contenidos, inventario con y sin miniaturas, lista de contenido, revisión, aprobado, final, fallo de trabajo, decisión pendiente, cola, decisión no aplicada, reglas activas y desactivadas, error de vídeo, calendario, sitio web y fallo de almacenamiento. Usa `?caso=revision&solo=1` para mostrar solo el panel. **Reiniciar panel de prueba** repone los datos del escenario seleccionado.

El SDK es simulado y guarda el estado de cada escenario en el navegador. El vídeo es un fragmento real de 5 s, en H.264 y AAC a 720 × 1280, con póster y dos fotogramas de las tomas de horno y preparación. **Entrada inválida**, **Leer decisiones** y **Confirmar decisión** permiten recorrer el protocolo desde el navegador. Para probar el aislamiento, encola una decisión, cambia al negocio B y vuelve al negocio A.

### Validar, empaquetar y capturar

```powershell
pnpm -r typecheck
pnpm -r test
pnpm panel:check
pnpm panel:release
node tools/deska-panel-dev/validate-manifest.mjs
pnpm exec tsx --test tools/deska-panel-dev/state.test.mjs

$panelBrowser = 'node_modules/.mos-panel-browser'
New-Item -ItemType Directory -Force $panelBrowser | Out-Null
Copy-Item tools/deska-panel-dev/package.json,tools/deska-panel-dev/pnpm-lock.yaml $panelBrowser
pnpm --dir $panelBrowser --ignore-workspace install --frozen-lockfile
node tools/deska-panel-dev/browser.mjs
```

- `pnpm panel:check` valida el manifiesto (15 acciones), comprueba que existen todos los archivos referenciados por `panel.json`, `index.html`, `panel.css` y los módulos JS, y falla ante archivos no permitidos (`package.json`, lockfiles, `node_modules/`, dotfiles, pruebas, mapas `.map` o extensiones fuera de la lista permitida por Deska).
- `pnpm panel:release` limpia `extension/deska-panel/` (ignorada por Git), copia archivos runtime y `media/` cuando existe (máximo 18 MB), y ejecuta `panel:check` en modo estricto (sin archivos `.md`) sobre la carpeta generada. `panel:check` mantiene el límite de código de Deska de 20 MB.

El ejecutor usa Chrome instalado o el Chromium de Playwright. Si necesitas instalar el segundo, ejecuta `pnpm --dir $panelBrowser --ignore-workspace exec playwright install chromium`. Usa `MOS_PANEL_BROWSER` para indicar otro ejecutable de Chromium. Las 60 capturas a 360, 480 y 1200 px se escriben en `tools/deska-panel-dev/screenshots/new-york/`. Incluyen los 18 escenarios y el formulario de cambios abierto y con error en cada ancho. Las capturas anteriores siguen en `tools/deska-panel-dev/screenshots/`. El ejecutor comprueba desbordes, tamaño del reproductor, alineación de la tira y los botones, foco por teclado y reglas WCAG 2.1 A/AA de axe. También verifica la reproducción, las decisiones, los errores de acciones y almacenamiento y el límite de tiempo.

Para preparar el banco de pruebas como página independiente, ejecuta `node tools/deska-panel-dev/export-harness.mjs`. El paquete queda en `tools/deska-panel-dev/artifact/`, con los medios incluidos y un manifiesto de canvas para revisión, reglas e inventario.

Para regenerar el manifiesto después de un cambio de contrato, ejecuta `pnpm exec tsx tools/deska-panel-dev/manifest.mjs --write`.

## Límites

- El panel usa los permisos `agent` y `notify` y los recursos de su propia carpeta. Los vídeos proceden de `media/` y usan los controles nativos. Las fuentes Fraunces, Plus Jakarta Sans y JetBrains Mono se sirven localmente y sus licencias OFL están en `fonts/`.
- Deska admite solo las extensiones de paquete `.html`, `.js`, `.mjs`, `.css`, `.json`, `.svg`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.woff2`, `.md`, `.txt`, `.mp3`, `.ogg`, `.wav`, `.m4a`, `.mp4` y `.webm` (ignora dotfiles y `__MACOSX`, rechaza enlaces simbólicos, rutas en `__deska/`, archivos como `.yaml`, y limita el código a 20 MB y `panel.json` a 64 KB).
- Deska admite hasta 16 acciones, 30 s por acción y 64 KiB de respuesta. El panel declara 15 y prepara una respuesta de fallo a los 27 s si el almacenamiento tarda. El manifiesto respeta la profundidad máxima de cuatro niveles y la paginación limita las respuestas de decisiones.
- Marketing OS reserva hasta 18 MB de medios dentro de su presupuesto de paquete de 20 MB. Prioriza la ficha enfocada y conserva hasta tres juegos de vídeo, póster y fotogramas en la configuración predeterminada. El núcleo puede copiar una entrega reducida para el panel sin modificar el máster. Los archivos generados en `media/` quedan fuera de Git.
- El núcleo envía los recuentos del inventario y sus reglas activas. La proyección del panel admite hasta seis `inventory.thumbnailFiles` locales y reglas con `active: false` cuando el agente dispone de esos datos.
- Se guardan hasta 100 decisiones por negocio. Las escrituras se serializan dentro de un marco. Si dos marcos escriben simultáneamente, el SDK conserva la última escritura. Inicio muestra los trabajos terminales durante cinco minutos. [Manifiesto y límites](https://www.deska.dev/docs/panel-manifest) · [Almacenamiento del SDK](https://www.deska.dev/docs/panel-sdk#deskastorage)
