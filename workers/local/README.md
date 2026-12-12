# Trabajador local

`runJob(job, deps)` ejecuta un trabajo de `@mos/schemas`. Las dependencias aportan `workspaceDir` y `getAsset`. Los trabajos de render requieren `getRenderContext(job)`. Opcionalmente se pueden pasar `onProgress`, `signal` y una implementación de `MediaEngine`.

| Trabajo | Campos en `input` | Resultado |
| --- | --- | --- |
| `proxy` | `assetId` | Rutas del MP4 y póster en `inventory/proxies/`. |
| `contact_sheet` | `assetId`, `frames?` | Ruta en `inventory/contact-sheets/` y tiempos. |
| `transcribe` | `assetId`, `language?`, `model?` | `{ transcript }` con fecha de creación. |
| `render_preview` (vista previa), `render_final` (alta calidad de la versión elegida) | `plan` | `RenderResult` con QA en `deliverable.qa`. El orquestador decide el estado con ese informe. |
| `photo_enhance` | `assetId`, `aspect?` | Ruta y dimensiones del JPG en `inventory/enhanced/`. |
| `build_website` | Ajustes del sitio | Proyecto Astro, compilación y metadatos de salida. |

El orquestador gestiona almacenamiento, estados y concesiones de trabajos. La CLI acepta un JSON con `job`, `workspaceDir`, `assets` y `transcripts`. Para un render, añadir `render` con `outDir`, `editing` y, si procede, `closingCardPath` y `musicPath`. La CLI escribe el resultado en stdout y el progreso en stderr.

```powershell
pnpm --filter @mos/worker-local start C:/ruta/solicitud.json
```

## Adaptador de Python

Desde la raíz del repositorio en PowerShell:

```powershell
python -m pip install -r workers/local/python/requirements.txt
$env:PYTHONPATH = (Resolve-Path workers/local/python).Path
python -m mos_worker transcribe --input C:/ruta/original.mov --language it --out C:/ruta/espacio/transcript.json
python -m mos_worker guard --manifest C:/ruta/espacio/manifest.json
```

Con `--asset-id` se conserva el identificador de un recurso existente. Sin este parámetro la CLI genera un ID. `--out -` escribe el JSON en stdout. `MOS_WHISPER_DEVICE=cpu` fuerza CPU int8.

El manifiesto de QA contiene `outputPath`, `durationSec`, `contentDurationSec` y `clips`. Cada clip tiene `inputPath`, `sourceStart`, `sourceEnd`, `timelineStart`, `timelineEnd`, `speed`, `hasAudio`, `keepAudio` y `words` del recurso o `null`. `subtitlePath` es opcional. Se usan segundos y rutas absolutas. `guard` devuelve un `QaReport` en stdout. Hay que consultar `passed` para decidir si el vídeo puede entregarse.

Ejecuta `pnpm --filter @mos/worker-local typecheck` y `pnpm --filter @mos/worker-local test` para comprobar los tipos, el despacho de trabajos y el ZIP de Astro.

## Analíticas públicas

El trabajo `analytics_public_sync` usa yt-dlp e Instaloader desde el mismo intérprete fijado en `MOS_PYTHON`. Consulta la [instalación y el horario](../../docs/analytics-providers.md#respaldo-automático-público). Las pruebas Python de normalización se ejecutan sin red con `python -B -m unittest discover -s tests` desde `workers/local/python`, con las dependencias instaladas.
