# Guion de cinco minutos · Pizzeria Fuoco Lento

La pizzería es ficticia. El E2E local utiliza las tomas reales autorizadas del lote 0112. La Web App en modo mock muestra una variante de la historia con fixtures incluidos. El panel puede mostrar archivos reales del trabajo local o una muestra sintética identificada como tal.

## Antes de presentar

1. Arranca la [Web App de demostración](setup.md#web-app-con-fixtures) o prepara la cuenta, el negocio y la CLI enlazada si vas a demostrar el modo conectado. Conecta el MCP.
2. Para la demo real, indica la ruta absoluta de la carpeta que contiene `IMG_1810.MOV` a `IMG_1821.MOV`. El script valida los hashes de las observaciones del lote. Los archivos renombrados de otro rodaje no sirven. Prepara los derivados antes de la sesión. La primera pasada en CPU puede tardar varios minutos solo en los clips largos. El E2E espera hasta 30 minutos por lote de trabajos. Si no está autorizado el catálogo musical o devuelve 401, desactiva la búsqueda musical.
3. Para enseñar el máster, ejecuta el seed sin opciones y después el E2E completo desde la raíz. El seed prepara el negocio y autoriza la fuente.

```powershell
$env:MOS_DEMO_FOOTAGE = '<ruta-absoluta-al-lote-0112>'
$env:MOS_DEMO_NO_MUSIC = '1'
pnpm exec tsx scripts/seed-demo.ts "$env:MOS_DEMO_FOOTAGE"
pnpm exec tsx scripts/e2e-demo.ts final
```

Para terminar el ensayo eligiendo la segunda versión, ejecuta solo `pnpm exec tsx scripts/seed-demo.ts "$env:MOS_DEMO_FOOTAGE" --use-preview` con las mismas variables. Esta variante prepara los medios, guarda la corrección y elige la versión corregida del negocio ficticio. Esa versión queda en `pendingUseRevisionId` («Preparando alta calidad») con su render en alta calidad en la cola local, y pasa a estar en uso cuando ese render supera la QA.

Para ensayar por etapas, `e2e-demo.ts` admite `prepare`, `preview`, `correction`, `use` y `final`. Cada ejecución editorial crea su propia pieza. Los modos editoriales generan snapshots en `reports/demo-panel-*.json` y copias de reproducción en `apps/deska-panel/media/` por defecto. El seed modifica el espacio de ejemplo. Para conservarlo, configura `MOS_WORKSPACES_DIR` con una raíz alternativa absoluta y deja allí los resultados.

4. Carga o recarga el panel después de que existan sus medios. Para recuperar un estado anterior de las versiones, planifica qué etapa mostrar y conserva su paquete de medios. El publicador del panel puede rotar archivos. Sigue el [protocolo de Deska](../apps/deska-panel/README.md#acciones). Sin el lote, puedes cargar el vídeo sintético de prueba descrito en la [guía del panel](../apps/deska-panel/README.md) y usar la Web App mock para enseñar la secuencia editorial.

## Durante la presentación

| Tiempo | Interfaz | Qué enseñar |
| --- | --- | --- |
| 0:00–0:45 | Agente MCP | Abre `get_business` y `list_media` para `fuoco-lento`. Explica qué se grabó y muestra una hoja de contacto con `get_contact_sheet`. |
| 0:45–1:45 | Deska | Envía `set_snapshot` y los `upsert_content` correspondientes. Reproduce una vista previa y muestra su storyboard. Para tramitar una decisión en vivo, prepara una pieza con una versión lista que aún no esté en uso. Las piezas con una versión en uso sirven para mostrar el resultado. |
| 1:45–2:45 | Agente o Web App | Muestra «El gancho es lento, empieza con la pizza entrando al horno», la regla aprendida y la versión 2. En MCP usa `get_content` y `get_business`. En la Web App abre Estudio y Reglas e identifica si está en mock. |
| 2:45–3:45 | Agente y Deska | Enseña la elección explícita con «Usar esta versión», el ID de la versión en uso (`inUseRevisionId`), su máster en alta calidad y la QA. En el recorrido real la vista previa es 720 × 1280 y el máster 1080 × 1920. |
| 3:45–5:00 | Web App y Astro | Enseña calendario, analítica y Website Studio. En modo conectado, muestra el estado del build y, si ya terminó, descarga el ZIP privado. Con MCP puedes preparar un build con `generate_website` y abrir el resultado con `preview_website`. |

Si sobra tiempo en el bloque de versiones, enseña **Subir vídeo**. En la Web App de demostración, elige cualquier MP4 o MOV de hasta 500 MiB: la subida se simula y la versión nueva aparece con la marca **Subida** y se puede usar al momento. En el recorrido real con MCP o Deska, prepara un MP4 vertical de al menos 720 × 1280 en una carpeta autorizada con `add_source_folder` y pasa su ruta a `upload_version`.

La presentación cabe en cinco minutos con resultados ya generados. El recorrido local escribe archivos y ejerce la cola MCP real. El modo mock y el banco de pruebas del panel usan fixtures. La prueba de Supabase requiere un proyecto independiente y credenciales, según [Website Studio](website-studio.md#prueba-remota).
