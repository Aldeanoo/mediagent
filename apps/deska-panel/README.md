# Marketing OS para Deska

Panel comunitario de revisión, con HTML, CSS y módulos JavaScript. Deska sirve el SDK en `/__deska/sdk.js`, que instala `window.deska`. La revisión funciona sin red y se guarda en el almacenamiento local del SDK. [SDK](https://www.deska.dev/docs/panel-sdk) · [Ejemplo oficial](https://github.com/0xPasho/deska-panels-examples/blob/main/starter/index.html)

## Cargar y probar el vídeo en Deska

1. Desde la raíz del worktree, con Node y FFmpeg en el PATH, ejecuta `node apps/deska-panel/dev/generate-media.mjs`. Esto crea `media/spike.mp4` y dos JPG sintéticos.
2. En la app de Deska, abre **Marketplace → Yours → My panels → Create a panel → Load a folder**. Según la versión, también puedes abrir la biblioteca de paneles con `Ctrl+Shift+E` y entrar por **Community → Build a panel → Load a folder**.
3. Selecciona la carpeta `apps/deska-panel` de este worktree, donde está `panel.json`. Si Deska muestra **What to fix**, revisa ahí el resultado de sus comprobaciones. Añade el panel al canvas y permite el MCP del panel si Deska te lo pide. El permiso de avisos es opcional para usar el flujo de revisión.
4. En **Inicio**, abre **Prueba de vídeo local** y pulsa reproducir. Debes ver el patrón en movimiento durante cinco segundos y oír un tono. El control es el reproductor nativo de vídeo.
5. Para comprobar el flujo normal, desde una tarea de Deska pide al agente que ejecute `panels_connected`, envíe `set_snapshot` con `snapshot` de `dev/fixtures.js`, envíe `upsert_content` con `card` y `storyboardFiles` de ese mismo archivo, y llame a `focus_content` con `{ "contentId": "cnt_fuoco_01", "autoplay": false }`. El vídeo debe reproducirse en la ficha. Para comprobar el respaldo, repite el upsert con `videoFile: "media/ausente.mp4"`. Los fotogramas deben quedar disponibles junto al aviso de error.
6. Para comprobar copias nuevas, copia `media/spike.mp4` como `media/spike-copia.mp4` con la carpeta ya cargada. Repite el upsert apuntando al nombre nuevo y abre la ficha. Si aún no aparece, guarda un cambio en el HTML y comprueba después de la recarga. Conserva la misma carpeta para mantener el estado de desarrollo.

**Try an action** ejecuta las mismas validaciones que una tarea. Para datos anidados como el snapshot usa una tarea, porque el formulario de Deska admite solo campos sencillos. Si las herramientas directas tardan en aparecer, usa `panel_action` con el identificador que devuelva `panels_connected`. En instalaciones de `marketing-os`, los nombres directos tienen el prefijo `marketing_os__`. [Pruebas con carpetas](https://www.deska.dev/docs/panel-debugging) · [Acciones MCP](https://www.deska.dev/docs/panel-mcp)

## Límites y rotación

FFprobe verificó H.264 + AAC, yuv420p, 720 × 1280, 5,00 s y 139 548 bytes. El generador habilita `faststart`. La política del sandbox permite vídeo de la misma procedencia que el paquete. En la documentación vigente, el límite de 20 MB cubre páginas y código, mientras que los MP4 y JPG cuentan para los límites totales del paquete (1 GB comprimido, 2 GB descomprimido en publicación). Deska documenta la recarga de las carpetas al cambiar un archivo. Queda por comprobar en la app que detecta archivos nuevos y sirve el MP4 tras esa recarga. [Manifiesto y límites](https://www.deska.dev/docs/panel-manifest) · [Sandbox](https://www.deska.dev/docs/panel-sandbox) · [Recarga de carpetas](https://www.deska.dev/docs/panel-debugging)

El núcleo aplica el presupuesto de la demo de **20 MB** para el paquete y de **18 MB** como máximo para los medios gestionados. Conserva hasta tres juegos de vídeo, póster y fotogramas, con prioridad para la ficha enfocada. Retira los juegos antiguos que ya no caben. Si el vídeo enfocado excede su presupuesto, crea una copia de reproducción reducida a partir de la entrega verificada y conserva el máster en el workspace. El archivo de panel incluye el número de revisión y el sufijo `-final` para la entrega final. Los archivos generados de `media/` están ignorados por Git.

## Demo con los vídeos del lote 0112

Ejecuta `pnpm exec tsx scripts/e2e-demo.ts` desde la raíz. La demo hace su propia corrección y aprobación de ejemplo en el negocio ficticio. Para mostrar cada etapa en vivo, parte de un workspace recién inicializado y ejecuta el comando con `preview`, luego `correction` y por último `final`. Cada etapa usa los derivados y las revisiones que ya existen. Usa `MOS_PANEL_DIR` si la carpeta cargada en Deska pertenece a otro checkout. Cada etapa deja su transporte `demo-panel-*.json` en `workspaces/fuoco-lento/reports/`. Envía `setSnapshot` a `set_snapshot`, cada elemento de `upsertContents` a `upsert_content` y luego llama a `focus_content` con el ID del reel. Una vez aprobado, el comando reutiliza y vuelve a mostrar el final.

## Contrato de acciones

Los esquemas JSON completos están en [panel.json](panel.json) y se generan a partir de `packages/schemas/src/panel.ts`. Un campo con `?` es opcional. `Ref` equivale a `{ contentId, revision }`, con identificador de hasta 40 caracteres y revisión entera.

| Acción | Entrada | Salida |
| --- | --- | --- |
| `set_snapshot` | `PanelSnapshot` con fichas que omiten `storyboardFiles` | Escritura |
| `upsert_content` | `PanelContentCard` completo. `storyboardFiles?` admite hasta 10 rutas | Escritura |
| `remove_content` | `{ contentId }` | Escritura |
| `set_job` | `PanelJob` | Escritura |
| `set_rules` | `{ rules: PanelSnapshot.rules }` | Escritura |
| `set_calendar` | `{ entries: PanelSnapshot.calendar }` | Escritura |
| `focus_content` | `{ contentId, autoplay: boolean }` | Escritura |
| `get_panel_state` | `{}` | `{ counts, contents: Ref[], focusedContent?: Ref, error?: "failed" }` |
| `get_pending_decisions` | `{}` | `{ decisions: (PanelDecision & { learnRule?: boolean })[], hasMore: boolean, error?: "failed" }` |
| `ack_decisions` | `{ decisions: Ref[] }` (hasta 100 pares) | Escritura |
| `get_website_request` | `{}` | `{ request?: { businessId, requestedAt }, error?: "failed" }` |
| `set_website` | `{ businessId, jobId, createdAt, status, localPath?, sizeBytes?, posterFile?, error? }` | Escritura |

Una escritura responde `{ ok, revision?, error? }`. El valor de `revision` de la respuesta es el del estado del panel, independiente de la revisión de contenido. `counts` contiene enteros para vídeos, fotos, analizados, fichas, trabajos visibles, reglas, calendario y decisiones pendientes.

Deska exige un objeto raíz para las lecturas y un máximo de cuatro niveles en cada esquema. Por eso el snapshot se envía sin `storyboardFiles`. A continuación, se envían las tarjetas con fotogramas mediante `upsert_content`. Las fichas aceptan rutas relativas a `media/`, y el reproductor usa `controls` y `playsinline`. Si Chromium rechaza `autoplay`, sigue disponible el botón nativo de reproducción.

Las decisiones salen por orden de llegada en lotes de hasta cuatro para respetar el tope de 65 536 caracteres de una lectura. Verifica la revisión y aplica cada decisión con el núcleo antes de confirmarla. Envía el par `contentId` + `revision` de cada éxito a `ack_decisions`. Después, usa `upsert_content` con el estado obtenido del núcleo. Al marcar «Guardar como regla», la decisión lleva `learnRule: true`, que el agente debe transmitir al núcleo con el feedback. La cola persiste al cambiar de pestaña, recargar o recibir otro snapshot. Hay una decisión pendiente por ficha y revisión, hasta 100 en total. Los trabajos completados, fallidos y cancelados dejan de aparecer en Inicio después de cinco minutos. El panel intenta avisar una vez tras guardar una decisión, respetando la ventana de diez segundos de `notify`.

En **Sitio web**, pulsa **Generar sitio web** para dejar la solicitud guardada. El agente la lee con `get_website_request` y llama a `generate_website` con ese negocio. A continuación envía la proyección `setWebsite` devuelta por `get_panel_snapshot` a la acción `set_website`. El panel puede mostrar la cola, la compilación, el fallo o el resultado con una captura y la ruta local de `dist/index.html`. La captura ocupa hasta 250 KB del presupuesto de medios y corresponde al último build enviado. Se genera con Chrome o Edge. Si Chromium está en otra ruta, configura `MOS_WEBSITE_BROWSER` con su ejecutable.

## Banco de pruebas local

```powershell
pnpm install --frozen-lockfile
node apps/deska-panel/dev/generate-media.mjs
node apps/deska-panel/dev/serve.mjs
```

Abre `http://127.0.0.1:4173/dev/harness.html`. **Cargar ejemplo** emite un snapshot de la pizzería ficticia **Pizzeria Fuoco Lento** y añade su storyboard. **Abrir vídeo** y **Vídeo ausente** prueban la reproducción y el respaldo. Para probar la cola, pide cambios en la ficha marcando «Guardar como regla», pulsa **Leer decisiones**, recarga, lee otra vez y pulsa **Confirmar decisiones**. Los botones restantes prueban las demás acciones y la desconexión del agente. El SDK de esta página es simulado y su persistencia pertenece al navegador.

`node apps/deska-panel/dev/export-harness.mjs` prepara la entrada del banco de pruebas para Deska Artifacts. Esa entrada incluye la muestra sintética como un blob de vídeo para cumplir el comprobador de publicación de artefactos. La versión que se carga como panel usa el MP4 de `media/`.

```powershell
node apps/deska-panel/dev/validate-manifest.mjs
node --test apps/deska-panel/dev/state.test.mjs
pnpm -r typecheck
pnpm -r test
```

Para regenerar `panel.json` tras un cambio de contrato, ejecuta `node apps/deska-panel/dev/manifest.mjs --write`.
