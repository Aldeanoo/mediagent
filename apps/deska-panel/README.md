# Marketing OS para Deska

Panel comunitario de revisión, con HTML, CSS y módulos JavaScript. Deska sirve el SDK en `/__deska/sdk.js`, que instala `window.deska`. La revisión funciona sin red y se guarda en el almacenamiento local del SDK. [SDK](https://www.deska.dev/docs/panel-sdk) · [Ejemplo oficial](https://github.com/0xPasho/deska-panels-examples/blob/main/starter/index.html)

## Cargar y probar el vídeo en Deska

1. Desde la raíz del worktree, con Node y FFmpeg en el PATH, ejecuta `node apps/deska-panel/dev/generate-media.mjs`. Esto crea `media/spike.mp4` y dos JPG sintéticos.
2. En la app de Deska, abre **Marketplace → Yours → My panels → Create a panel → Load a folder**. Según la versión, también puedes abrir la biblioteca de paneles con `Ctrl+Shift+E` y entrar por **Community → Build a panel → Load a folder**.
3. Selecciona la carpeta `apps/deska-panel` de este worktree, donde está `panel.json`. Si Deska muestra **What to fix**, revisa ahí el resultado de sus comprobaciones. Añade el panel al canvas y permite el MCP del panel si Deska te lo pide. El permiso de avisos es opcional para usar el flujo de revisión.
4. En **Inicio**, abre **Prueba de vídeo local** y pulsa reproducir. Debes ver el patrón en movimiento durante cinco segundos y oír un tono. El control es el reproductor nativo de vídeo.
5. Para comprobar el flujo normal, desde una tarea de Deska pide al agente que ejecute `panels_connected`, envíe `set_snapshot` con `snapshot` de `dev/fixtures.js`, envíe `upsert_content` con `card` y `storyboardFiles` de ese mismo archivo, y llame a `focus_content` con `{ "contentId": "cnt_fuoco_01", "autoplay": false }`. El vídeo debe reproducirse en la ficha. Para comprobar el respaldo, repite el upsert con `videoFile: "media/ausente.mp4"`. Los fotogramas deben quedar disponibles junto al aviso de error.
6. Para comprobar copias nuevas, copia `media/spike.mp4` como `media/spike-copia.mp4` con la carpeta ya cargada. Repite el upsert apuntando al nombre nuevo y abre la ficha. Si aún no aparece, guarda un cambio en el HTML y comprueba después de la recarga. Conserva la misma carpeta para mantener el estado de desarrollo.

### Recarga y consulta

Despu?s de guardar el manifiesto, abre la misma carpeta en **Build a panel**, revisa **What to fix** y vuelve a consultar con `panels_connected`. Comprueba que `get_pending_decisions` acepte `afterDecisionId` y que `ack_decisions` acepte `businessId` y `outcome`. Si sigue anunciado el contrato anterior, recarga la carpeta desde Deska y vuelve a consultar. Mant?n su ruta y almacenamiento para conservar la cola. El listado conjunto tiene un l?mite de 8 KB y puede omitir acciones (`withheld`). Las lecturas pueden activar una pausa de aprobaci?n.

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
| `get_panel_state` | `{}` | `{ businessId?, counts, contents: Ref[], focusedContent?: Ref, unassignedDecisions?: number, error?: "failed" }` |
| `get_pending_decisions` | `{ businessId?, afterDecisionId? }` | `{ businessId?, decisions: (PanelDecision & { decisionId: number })[], hasMore, error? }` |
| `ack_decisions` | `{ businessId, decisions: (Ref & { decisionId, outcome })[] }` o `{ decisions: Ref[] }` (hasta 100) | Escritura |
| `get_website_request` | `{}` | `{ request?: { businessId, requestedAt }, error?: "failed" }` |
| `set_website` | `{ businessId, jobId, createdAt, status, localPath?, sizeBytes?, posterFile?, error? }` | Escritura |

Una escritura responde `{ ok, revision?, error? }`. El valor de `revision` de la respuesta es el del estado del panel, independiente de la revisión de contenido. `counts` contiene enteros para vídeos, fotos, analizados, fichas, trabajos visibles, reglas, calendario y decisiones pendientes.

Deska exige un objeto raíz para las lecturas y un máximo de cuatro niveles en cada esquema. Por eso el snapshot se envía sin `storyboardFiles`. A continuación, se envían las tarjetas con fotogramas mediante `upsert_content`. Las fichas aceptan rutas relativas a `media/`, y el reproductor usa `controls` y `playsinline`. Si Chromium rechaza `autoplay`, sigue disponible el botón nativo de reproducción.

### Procesar decisiones

1. Lee `get_pending_decisions` con `{}`. Usa su `businessId` en las llamadas al n?cleo y consulta `get_content` para resolver el n?mero de revisi?n al ID de n?cleo. Comprueba si la operaci?n sigue vigente o ya se aplic?. Para solicitar cambios transmite el feedback y `learnRule` (usa `false` si falta en una decisi?n antigua).
2. Confirma los resultados definitivos con `ack_decisions`. Env?a el `businessId` del lote y cada `{ contentId, revision, decisionId, outcome }`. Usa `applied` tras confirmar la operaci?n en el n?cleo, `stale` si la revisi?n cambi? o cerr?, `not_found` si el n?cleo confirma que el contenido ya no existe y `rejected` para un rechazo definitivo que permita enviar otra decisi?n. Reenviar el mismo ACK es idempotente.
3. Deja los fallos transitorios en cola. Si `hasMore` es verdadero, vuelve a leer con `{ businessId, afterDecisionId }` usando el `decisionId` de la ?ltima decisi?n **le?da**, aunque siga pendiente. Inicia otra pasada sin cursor para reintentarlos. Si el negocio activo cambi? y recibes `conflict`, vuelve a leer cuando su negocio est? activo.
4. Actualiza la ficha con `upsert_content` y `businessId`, o ret?rala de la vista si el n?cleo confirm? su ausencia. Los dem?s cambios parciales (trabajos, reglas, calendario y foco) tambi?n aceptan `businessId` para evitar actualizaciones demoradas de otro negocio.

Los lotes contienen hasta cuatro decisiones para respetar el tope de 65 536 caracteres. La cola persiste al recargar o cambiar de negocio y admite 100 decisiones por negocio. Omitir una ficha del snapshot conserva su decisi?n pendiente. Si aparece una revisi?n superior o se cierra la revisi?n, el panel retira su decisi?n pendiente. Una decisi?n ?No aplicada? permite otro intento con un ID nuevo. El ACK anterior con `{ decisions: Ref[] }` confirma primeros intentos del negocio activo.

Las decisiones antiguas cuya revisi?n figura en el ?ltimo estado guardado se asignan a ese negocio. Las ambiguas quedan conservadas en almacenamiento y su recuento aparece en `get_panel_state`. Las escrituras se serializan dentro de cada marco. Para escrituras simult?neas de dos marcos, el SDK conserva la ?ltima. [Almacenamiento del SDK](https://www.deska.dev/docs/panel-sdk#deskastorage)

Los trabajos terminales dejan de aparecer en Inicio despu?s de cinco minutos. Los avisos de decisiones respetan la ventana de diez segundos de `notify`.

En **Sitio web**, pulsa **Generar sitio web** para dejar la solicitud guardada. El agente la lee con `get_website_request` y llama a `generate_website` con ese negocio. A continuación envía la proyección `setWebsite` devuelta por `get_panel_snapshot` a la acción `set_website`. El panel puede mostrar la cola, la compilación, el fallo o el resultado con una captura y la ruta local de `dist/index.html`. La captura ocupa hasta 250 KB del presupuesto de medios y corresponde al último build enviado. Se genera con Chrome o Edge. Si Chromium está en otra ruta, configura `MOS_WEBSITE_BROWSER` con su ejecutable.

## Banco de pruebas local

```powershell
pnpm install --frozen-lockfile
node apps/deska-panel/dev/generate-media.mjs
node apps/deska-panel/dev/serve.mjs
```

Abre `http://127.0.0.1:4173/dev/harness.html`. **Cargar ejemplo** envía el estado de la pizzería ficticia **Pizzeria Fuoco Lento** y añade su storyboard. **Abrir vídeo** y **Vídeo ausente** prueban el reproductor y su respaldo. Para probar la cola, pide cambios marcando «Guardar como regla», pulsa **Leer decisiones**, recarga y abre la ficha. Prueba **Cambiar al negocio B** para consultar una cola independiente. Vuelve con **Cargar ejemplo** y usa **Confirmar decisión**, **Rechazar decisión** o **Marcar decisión desfasada** para comprobar cómo cambia la ficha. El SDK de esta página es simulado y su persistencia pertenece al navegador.

`node apps/deska-panel/dev/export-harness.mjs` prepara la entrada del banco de pruebas para Deska Artifacts. Esa entrada incluye la muestra sintética como un blob de vídeo para cumplir el comprobador de publicación de artefactos. La versión que se carga como panel usa el MP4 de `media/`.

```powershell
node apps/deska-panel/dev/validate-manifest.mjs
node --test apps/deska-panel/dev/state.test.mjs
pnpm -r typecheck
pnpm -r test
```

Para regenerar `panel.json` tras un cambio de contrato, ejecuta `node apps/deska-panel/dev/manifest.mjs --write`.
