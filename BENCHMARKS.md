# Auditoría integrada de rendimiento

Este informe reúne las cuatro ramas revisadas en `perf/audit`. Las cifras detalladas, comandos y límites de cada medición están en [datos](docs/benchmarks/data.md), [importación](docs/benchmarks/import.md), [multimedia](docs/benchmarks/media.md) y [Web e IA](docs/benchmarks/web-ai.md).

## Entorno y método

- **Equipo:** Intel Core i5-14400F, NVIDIA RTX 5060 de 8 GB, driver 617.42, 15,8 GB de RAM, Windows 11.
- **Herramientas:** Node 24.19.0, pnpm 12.8.1, Python 3.14.7 y FFmpeg `9.0-full_build-www.gyan.dev` (build 9.0; incluye NVDEC, `scale_cuda`, `zscale` y NVENC).
- **Mediciones:** las medianas se calculan sobre repeticiones emparejadas o alternadas, bajo el lock exclusivo compartido `mos-bench.lock`. Los tamaños de respuesta REST y fixture son JSON de cuerpo, no incluyen cabeceras ni protocolo.
- **Entradas:** las pruebas de importación y multimedia usan copias o lecturas de metraje real; los originales permanecieron en solo lectura. Las mediciones de Postgres y las fixtures de rutas/listas son sintéticas y se etiquetan como tales. La prueba de IA usa solicitudes reales emparejadas al proveedor y datos de demo; el build web usa datos mock y Chromium.
- **Recursos:** CPU/RSS/VRAM y procesos se reportan donde el harness pudo medirlos. Las cifras de RSS Node excluyen procesos hijos; las del Job Object no cubren el Python de Windows iniciado desde `WindowsApps`. Las variaciones de latencia de red y proveedor no se tratan como mejoras sin evidencia suficiente.

## Decisiones por cambio

| # | Cambio evaluado | Estado | Antes → después (mediana) | Recursos / efecto medido |
| ---: | --- | --- | --- | --- |
| 1 | Consulta de última build de website | Mantenido | PGlite sintético: 11,59 → 0,85 ms. Supabase: 121,76 → 132,06 ms. | Supabase: 7 → 1 fila y 24.239 → 1.213 bytes. La muestra real no muestra menor latencia; el índice ya existe. |
| 2 | Omitir `push()` vacío de sync | Mantenido | 1 escritura local + 1 petición → 0 + 0. | No se midió tiempo; elimina trabajo y tráfico cuando no hay cambios. |
| 3 | Paginación keyset de assets, optativa | Mantenido | Fixture sintética: lista completa 124,74 → primera página 5,70 ms. | 5.000 → 100 filas; 9.891.683 → 197.901 bytes por llamada. Sin `limit`, la API conserva la lista completa. |
| 4 | Paginación keyset de jobs, optativa | Mantenido | Fixture sintética: lista completa 27,77 → primera página 4,23 ms. | 2.000 → 100 filas; 3.625.601 → 181.281 bytes por llamada. Sin `limit`, la API conserva la lista completa. |
| 5 | Búsqueda SQL de assets | Descartado tras evaluación | Búsqueda JS 94,38 ms; SQL 358,44 ms. | SQL examinó 5.000 filas y fue 3,8× más lenta; se retuvo la semántica difusa existente. |
| 6 | Caché de metadatos e importación incremental | Mantenido | Core warm: 0,99 → 0,18 s; worker warm: 41,81 → 0,24 s. | En warm, ffprobe 15/24 → 0 y ffmpeg 180 → 0. En worker add/change: 46,21/45,60 → 3,58/3,75 s; deriva solo el archivo nuevo o cambiado. |
| 7 | Concurrencia acotada para hash/probe | Mantenido | Core cold: 1,00 → 0,66 s; core warm: 0,18 → 0,16 s. | CPU del equipo en core cold 8,7 → 7,2 s y RSS Node pico 156 → 154 MiB. Worker cold sigue cerca de 41,75 s porque la generación GPU permanece serial. |
| 8 | Worker Faster-Whisper persistente | Mantenido | Tres clips: transcripción 35,80 → 11,64 s. | Python persistente: RSS estable 683,6 MB, pico de carga 2.521,5 MB y 3.891 MiB de VRAM para `large-v3`; los contadores de Job Object solo reflejan Node en esta ruta. |
| 9 | Proxy HDR NVDEC/`scale_cuda`, fallback CPU `zscale` | Mantenido | Proxy real: 17,15 → 4,83 s. | CPU 61,72 → 12,50 s; RSS del árbol 700,9 → 536,9 MB; spawns FFmpeg 3 → 2. VRAM pico observado 606 → 712 MB. |
| 10 | Menos procesos FFmpeg para hojas/storyboards/render | Mantenido | Hoja de contacto: 18,48 → 15,91 s; render: 26,64 → 21,15 s. | Spawns: contacto 12 → 5; render 17 → 6. Render-pair: 35 → 8 spawns; QA completo pasó 3/3 veces. |
| 11 | Caché por hash de derivados y mezcla de audio | Mantenido | Preview + final + QA: 63,24 → 45,85 s. | Spawns FFmpeg 35 → 8; final 34,47 → 22,59 s. Hash SHA-256 completo valida cada derivado; cache de audio limitada por LRU. |
| 12 | Contexto y herramientas de chat por intención | Mantenido | Tokens de entrada: media de 7.333 → 4.104 por turno (−44,0%). | Completion media 1.387 → 1.389; latencia 4.292 → 4.047 ms, sin atribuir mejora. Se conserva `propose_change` y la confirmación explícita para elegir una versión. |
| 13 | Carga dinámica de pestañas analíticas web | Descartado tras evaluación | Ruta analytics: 546,2 → 518,8 KB transferidos (−4,0%). | No alcanza el umbral de 5%; no se retuvo el cambio. Las otras rutas variaron como máximo ±0,5 KB. |

## Riesgos, límites y controles

- La mejora Supabase se aprecia en filas y bytes; las muestras de latencia de red no mejoraron y tienen p95 variable. El benchmark real hace solo consultas `GET` y no modifica datos.
- Las búsquedas difusas no se trasladaron a SQL porque la prueba degradó p50. La paginación es optativa y usa cursor; las llamadas sin `limit` siguen completas para MCP, CLI, panel y web.
- Los hashes completos protegen la integridad y pueden mantener la importación limitada por lectura en discos lentos. Las cachés no borran registros de versiones anteriores. RSS de Node no es RSS total del árbol y la VRAM no se midió en todos los escenarios.
- El proxy GPU depende de códecs y aceleradores instalados. Si no están disponibles o fallan, se conserva la ruta CPU `zscale`. La calidad y el QA del render permanecen como gates.
- El clasificador de chat puede usar contexto general más amplio ante mensajes ambiguos. Las mediciones de proveedor son muestras pequeñas; la autorización, el aislamiento por negocio y la confirmación humana se mantienen.

Escape hatches disponibles (también documentados en [`.env.example`](.env.example)):

- `MOS_WHISPER_PERSISTENT=0`: vuelve a lanzar Python por transcripción.
- `MOS_WHISPER_IDLE_UNLOAD_SEC`, `MOS_WHISPER_MAX_MODELS`, `MOS_WHISPER_MAX_JOBS`, `MOS_WHISPER_MAX_RSS_MB` y `MOS_WHISPER_MAX_VRAM_MB`: limitan residencia y reciclado del worker.
- `MOS_DISABLE_DERIVATIVE_CACHE=1`: desactiva cachés de proxies, hojas y mezclas de audio.
- `MOS_IMPORT_CONCURRENCY`: limita hash/probe de 1 a 16; el valor por defecto se adapta a CPU y RAM libre, hasta 4.
