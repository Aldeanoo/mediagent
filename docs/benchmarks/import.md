# Rendimiento de importación

## Diagnóstico

Antes de PERF-B, `importFiles` validaba cada archivo y ejecutaba `MediaEngine.probe` en serie. El inventario ya deduplicaba por SHA-256 y retenía análisis y derivados, pero una reimportación repetía ffprobe y el worker de ingesta volvía a generar proxies, posters y hojas de contacto. La vista previa también volvía a consultar duración con ffprobe.

La importación por carpeta ya tenía un manifiesto de nombres, tamaños y fechas. Si la carpeta cambiaba entre vista previa y confirmación, el worker rechazaba el job con «La carpeta cambió». La caché no reemplaza esa valla ni las comprobaciones de identidad del archivo. Un manifiesto nuevo deja fuera los archivos borrados; los registros históricos del inventario se conservan para no romper revisiones existentes.

## Método

- Equipo: Intel Core i5-14400F (16 procesadores lógicos), 15,85 GiB de RAM, NVIDIA RTX 5060 con 8 GiB de VRAM, Windows 11, Node 24.19.0, ffmpeg/ffprobe en PATH.
- Se usaron 17 copias temporales de vídeos reales de `C:/Users/Aldea/Desktop/0112` (aprox. 59 MiB). La carpeta original solo se leyó. Los escenarios añadieron y cambiaron copias dentro de temporales.
- El escenario core importó 14 vídeos de la fixture y una carpeta de cambios; worker importó 12 vídeos y luego una copia añadida o modificada.
- Cada fase se ejecutó en un proceso Node nuevo. Las cifras son medianas de tres repeticiones. La secuencia alternó baseline y rama para la comparación PERF-B.
- Los `bytes escritos` son bytes de archivos del workspace cuya fecha de modificación cae dentro de la fase. `CPU equipo` suma el uso de los procesadores del sistema; puede superar el tiempo de pared por el trabajo concurrente de los núcleos.
- `RSS pico` mide el proceso Node con `process.resourceUsage().maxRSS`; no incluye la memoria de ffmpeg/ffprobe hijos ni VRAM. El benchmark cuenta sus ejecuciones por separado.

Comandos de la comparación inicial PERF-B:

```powershell
$env:MOS_IMPORT_ROOTS=(Join-Path (Get-Location) '.tmp/import-source')
$env:MOS_BENCH_LOCK='C:/Users/Aldea/AppData/Local/Temp/mos-bench.lock'
pnpm bench:import --runs 3 --scenario all --baseline .tmp/perf-audit --label before --source .tmp/import-source --worker-files 12
pnpm bench:import --runs 3 --scenario all --baseline .tmp/perf-audit --label after4 --source .tmp/import-source --worker-files 12
pnpm bench:import --runs 3 --scenario all --label after5 --source .tmp/import-source --worker-files 12
```

El harness esperó el lock global antes de cada serie. `harness-check` fue una prueba funcional de una repetición y no forma parte de las medianas.

## Cambio 4: caché e importación incremental

Se conservó. `inventory/import-metadata.json` indexa los datos técnicos por ruta real, tamaño, modificación y `dev`/`ino` cuando están disponibles. Cada hit vuelve a calcular SHA-256 y comprueba el estado del archivo antes de reutilizar metadatos. Un hash distinto fuerza un probe nuevo. Un caché ausente, inválido o que no se pueda escribir solo pierde rendimiento, no bloquea la importación.

La vista previa del worker puede reutilizar la duración del mismo caché. Los derivados solo se reutilizan si son archivos regulares existentes bajo el workspace y el hash del original sigue coincidiendo. La subida de derivados continúa por job. Los previews con manifiesto viejo siguen fallando y los originales no se modifican.

| Escenario / fase | Antes (s) | Después (s) | ffprobe antes → después | ffmpeg antes → después | Bytes antes → después |
|---|---:|---:|---:|---:|---:|
| core / cold | 1,19 | 1,00 | 15 → 15 | 0 → 0 | 18.740 → 30.054 |
| core / warm | 0,99 | 0,18 | 15 → 0 | 0 → 0 | 16.982 → 16.992 |
| core / add | 1,07 | 0,25 | 16 → 1 | 0 → 0 | 17.992 → 30.001 |
| core / change | 1,08 | 0,25 | 16 → 1 | 0 → 0 | 18.861 → 31.584 |
| worker / cold | 41,95 | 41,75 | 24 → 24 | 180 → 180 | 12.024.215 → 12.032.777 |
| worker / warm | 41,81 | 0,24 | 24 → 0 | 180 → 0 | 12.022.659 → 13.549 |
| worker / add | 46,21 | 3,58 | 26 → 2 | 195 → 15 | 12.621.425 → 621.595 |
| worker / change | 45,60 | 3,75 | 26 → 2 | 196 → 16 | 12.184.955 → 460.406 |

La fase fría no cambia materialmente en worker porque todavía crea los derivados. Una reimportación intacta redujo el tiempo de worker en 99,4%; al añadir o cambiar un clip se generaron derivados solo para ese clip. La caché añade unos 8–12 KiB en una importación fría.

## Cambio 5: concurrencia acotada

Se conservó para las fases de hash/probe del núcleo. `MOS_IMPORT_CONCURRENCY` permite configurar el límite (1–16); el default usa núcleos y RAM libre, con máximo 4. Los resultados y errores se vuelven a ordenar por la entrada original antes de actualizar el inventario. La cancelación impide persistir una importación parcial. La generación de derivados GPU continúa en serie.

| Escenario / fase | Antes (s) | Después (s) | CPU equipo antes → después (s) | RSS Node antes → después (MiB) |
|---|---:|---:|---:|---:|
| core / cold | 1,00 | 0,66 | 8,7 → 7,2 | 156 → 154 |
| core / warm | 0,18 | 0,16 | 1,6 → 1,5 | 155 → 163 |
| core / add | 0,25 | 0,23 | 1,9 → 2,0 | 153 → 153 |
| core / change | 0,25 | 0,22 | 1,8 → 1,8 | 153 → 152 |
| worker / cold | 41,75 | 41,74 | 372,1 → 371,1 | 157 → 155 |
| worker / warm | 0,24 | 0,21 | 1,9 → 1,3 | 157 → 162 |
| worker / add | 3,58 | 3,48 | 31,7 → 28,4 | 164 → 163 |
| worker / change | 3,75 | 3,67 | 34,0 → 32,6 | 162 → 159 |

El default calculado para estas mediciones fue 2 (16 procesadores lógicos y 2,74 GiB libres al inicio). La mejora de probing es más visible en importación fría de core; worker queda dominado por la codificación GPU serial. La memoria RSS de Node subió hasta 8 MiB en la fase core warm, sin aumentar la memoria del worker en estas mediciones.

## Scheduler de recursos locales

No se implementó un scheduler para jobs. El runner ya serializa los jobs locales por workspace con un lock entre procesos. La ingesta fría de 12 archivos tardó unos 42 s, lanzó 180 procesos ffmpeg y consumió cerca de 371 s agregados de CPU de equipo; el worker Node midió 155 MiB de RSS. No se midió VRAM pico ni se demostró que ejecutar jobs GPU simultáneos mejore el tiempo total. Con 8 GiB de VRAM y límites de sesión NVENC por equipo, la recomendación es conservar la cola serial hasta medir un lote real de jobs concurrentes con RSS de procesos hijos, VRAM y sesiones del encoder.

## Riesgos y verificación

- El hash completo sigue leyéndose en cada hit: mantiene la integridad del original, pero las carpetas en discos lentos pueden seguir limitadas por E/S.
- La caché puede crecer con rutas antiguas; no se eliminan automáticamente registros de inventario ni caché porque un mismo negocio puede importar varias carpetas y conservar revisiones aprobadas.
- Las cifras RSS no representan el máximo del árbol de procesos ni VRAM; compárese el conteo de procesos por separado.
- Verificados: `pnpm -r typecheck`, `pnpm --filter @mos/web lint` (0 errores; 17 advertencias existentes) y tests de core, workspace, worker-local, MCP y CLI.
