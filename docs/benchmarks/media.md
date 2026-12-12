# Benchmarks de rendimiento — motor multimedia y worker Python (`perf/media`)

Resultados reproducibles sobre metraje real de iPhone HDR HLG (solo lectura en `C:/Users/Aldea/Desktop/0112`, nunca modificado) comparando la línea base (`47563f7`, rama `perf/media` sobre `master` `6b4aea5`) contra las optimizaciones implementadas en `@mos/media-engine` y `workers/local/python`.

## Entorno y hardware

- **SO:** Windows 11
- **GPU:** NVIDIA GeForce RTX 5060 8 GB (driver 617.42, 8 151 MiB VRAM)
- **RAM:** 15,8 GB
- **Runtime:** Node.js 24.19.0, pnpm 12.8.1, TypeScript 7.0.2
- **FFmpeg:** `9.0-full_build-www.gyan.dev` (`h264_nvenc`, `cuda`/NVDEC, `scale_cuda`, `libplacebo`, `tonemap_opencl`, `zscale`)
- **Python:** 3.14.7 (`faster-whisper` 1.2.1, `ctranslate2` 4.8.1, `psutil` 7.2.2)

## Metodología y comandos

Todas las mediciones se ejecutaron bajo el cerrojo exclusivo `%TEMP%/mos-bench.lock` con mediana de **3 ejecuciones** por escenario mediante `tools/bench/media-bench.mjs` y `tools/bench/jobstats.py` (Windows Job Object para CPU/RSS/procesos del árbol completo + muestreo de VRAM con `nvidia-smi -lms 200`).

```powershell
# Línea base (en worktree limpio sobre 47563f7)
pnpm bench:media --label before --runs 3

# Mediciones intermedias por prioridad
pnpm bench:media --label after-p1 --only transcribe --runs 3
pnpm bench:media --label after-p2 --only proxy --runs 3
pnpm bench:media --label after-p3 --only 'contact-sheet,proxy,render' --runs 3

# Medición final acumulada (P1 + P2 + P3 + P6)
pnpm bench:media --label after --runs 3

# Calidad SSIM y PSNR del proxy HDR acelerado frente al proxy CPU zscale
ffmpeg -hide_banner -nostdin -i <proxy-after.mp4> -i <proxy-before.mp4> -lavfi "[0:v][1:v]ssim;[0:v][1:v]psnr" -f null -
```

### Entradas reales utilizadas (solo lectura)

- `proxy`: `IMG_1812.MOV` (24,24 s, HEVC 10-bit HLG, 2160×3840 display, rotación −90°, ~60 fps).
- `contact-sheet`: `IMG_1811.MOV` (69,86 s, HEVC 10-bit HLG, 2160×3840 display, 12 fotogramas).
- `render` y `render-pair`: 3 clips HLG 4K (`IMG_1810.MOV` 20–32 s, `IMG_1812.MOV` 2–8 s, `IMG_1813.MOV` 10–16 s; 24 s totales, `9:16`). `render-pair` ejecuta `preview` (720×1280) + `final` (1080×1920) + `verify` QA completo.
- `transcribe`: 3 clips secuenciales (`IMG_1807.MOV` 9,93 s, `IMG_1812.MOV` 24,24 s, `IMG_1809.MOV` 4,97 s) con Faster-Whisper `large-v3` en italiano.

---

## Resumen global (mediana de 3 ejecuciones: BEFORE → AFTER)

| Escenario | Operación (s) | Δ Op | Pared (s) | CPU (s) | Δ CPU | RSS árbol pico (MB) | VRAM Δ pico (MB) | Spawns FFmpeg | Procesos totales |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `proxy` | 17,15 → **4,83** | **−71,8 %** (3,55×) | 18,28 → **5,63** | 61,72 → **12,50** | **−79,7 %** | 700,9 → **536,9** | 606 → 712 | 3 → **2** | 9 → **7** |
| `contact-sheet` | 18,48 → **15,91** | **−13,9 %** (1,16×) | 19,21 → **16,55** | 49,22 → **35,13** | **−28,6 %** | 469,8 → 805,7 | 172 → **13** | 12 → **5** | 25 → **11** |
| `render` | 26,64 → **21,15** | **−20,6 %** (1,26×) | 27,45 → **21,83** | 81,06 → **67,08** | **−17,2 %** | 1 022,0 → 1 068,3 | 1 676 → **1 511** | 17 → **6** | 45 → **23** |
| `render-pair` | 63,24 → **45,85** | **−27,5 %** (1,38×) | 64,14 → **46,57** | 197,77 → **165,56** | **−16,3 %** | 1 253,3 → 1 323,3 | 1 648 → **1 608** | 35 → **8** | 99 → **43** |
| `transcribe` | 35,80 → **11,64** | **−67,5 %** (3,08×) | 37,25 → **12,85** | 1,09 → 0,78\* | −28,6 %\* | 86,6 → 89,5\* | 4 039 → 4 249 | 0 → 0 (Python 3 → **1**) | 1 → 1\* |

\* *Nota Windows Job Object en `transcribe`:* el alias `WindowsApps\python.exe` lanza el intérprete real `pythoncore-3.14-64\python.exe` fuera del Job Object, por lo que las columnas de CPU/RSS del Job Object reflejan solo el proceso Node. La memoria real del proceso Python persistente fue medida directamente mediante `WhisperWorkerClient.getStats()` (reportada por `psutil` dentro del worker): **RSS estable 683,6 MB**, **RSS pico durante carga 2 521,5 MB**, **VRAM atribuible al modelo `large-v3` 3 891 MiB**, apagado limpio en **481 ms**.

---

## Desglose por prioridad

### Prioridad 1 — Worker persistente de Faster-Whisper (JSONL sobre stdin/stdout)

- **Commit:** `e917adb` (`perf(worker): keep Faster-Whisper resident in persistent JSONL process`)
- **Estado:** **Mantenido**
- **Diagnóstico:** Cada llamada a `transcribe()` lanzaba un nuevo proceso Python, importaba `ctranslate2`/`faster_whisper` y recargaba `large-v3` (~3,9 GB en VRAM) desde disco (~9–10 s por clip). En una tanda de 3 clips, ~30 s de los 35,8 s eran pura recarga repetida.
- **Implementación:**
  - `workers/local/python/mos_worker/whisper_server.py` y `transcription.py`: servidor JSONL sobre stdin/stdout con aislamiento del descriptor de protocolo (`protocol_stream()` redirige salidas espurias a `stderr`), carga perezosa, caché LRU acotada por clave `(model, device, compute_type)` (`MOS_WHISPER_MAX_MODELS`, por defecto 1), descarga por inactividad mediante `threading.Timer` cancelable (`MOS_WHISPER_IDLE_UNLOAD_SEC`, por defecto 300 s), liberación explícita de pesos CTranslate2 (`unload_model()`), y fallback automático CUDA `float16` → CPU `int8`.
  - Lectura de `stdin` en el hilo principal (`readline()`): evita el deadlock detectado en Windows + Python 3.14 al inicializar `numpy`/OpenBLAS mientras un hilo secundario permanece bloqueado en `ReadFile` sobre `stdin`.
  - `packages/media-engine/src/whisper-client.ts`: cliente Node serializado con reciclado automático tras N trabajos (`MOS_WHISPER_MAX_JOBS=25`), umbral de RSS (`MOS_WHISPER_MAX_RSS_MB=4096`) o VRAM del modelo (`MOS_WHISPER_MAX_VRAM_MB=5120`), reinicio automático y reintento único ante caídas inesperadas, `unref()` en reposo para no retener procesos cortos, y cierre limpio mediante `shutdownMediaWorkers()` (también conectado en `workers/local/src/cli.ts`).
- **Resultados (3 clips secuenciales, mediana de 3 ejecuciones):**
  - Tiempo total de operación: **35,80 s → 11,64 s** (**−67,5 %**, **3,08×**).
  - Tiempo de pared total: **37,25 s → 12,85 s** (**−65,5 %**, **2,90×**).
  - Desglose por clip (corrida mediana):
    - `IMG_1807.MOV` (1.er clip, incluye carga única): 10,45 s → **9,61 s** (2 palabras, idéntico).
    - `IMG_1812.MOV` (2.º clip, modelo caliente): 14,31 s → **1,36 s** (**10,5×** más rápido; 18 palabras, idéntico).
    - `IMG_1809.MOV` (3.er clip, modelo caliente): 11,05 s → **0,67 s** (**16,5×** más rápido; 4 palabras, idéntico).
  - Cargas de modelo: **3 → 1**. Spawns Python: **3 → 1**.
- **Tests:** `workers/local/python/tests/test_whisper_server.py` (4 tests) y `packages/media-engine/test/whisper-client.test.ts` (5 tests).
- **Riesgos y mitigaciones:**
  - Un worker residente retiene ~3,9 GB de VRAM entre trabajos consecutivos. Mitigación: descarga automática por inactividad (300 s), reciclado por trabajos/RSS/VRAM, y `MOS_WHISPER_PERSISTENT=0` como válvula de escape a modo one-shot.

---

### Prioridad 2 — Proxies HDR acelerados por GPU con fallback automático a CPU `zscale`

- **Commit:** `f23daa2` (`perf(media-engine): accelerate HDR proxies with NVDEC and scale_cuda`)
- **Estado:** **Mantenido** (`scale_cuda` + `zscale` CPU); **Descartados** `libplacebo` y `tonemap_opencl` por calidad inferior a SSIM 0,97.
- **Diagnóstico:** En la línea base, `-hwaccel cuda` decodificaba en NVDEC pero sin `-hwaccel_output_format cuda`, descargando cada fotograma 4K 10-bit completo a RAM para reescalarlo en CPU con `scale=lanczos` antes de `zscale`/`tonemap=hable` (17,15 s pared, 61,72 s CPU).
- **Comparativa de candidatos evaluados sobre `IMG_1812.MOV` (vs proxy CPU `zscale` de referencia):**

| Pipeline candidato | Tiempo (s) | SSIM All vs CPU | PSNR avg (dB) | Decisión |
| --- | ---: | ---: | ---: | --- |
| Referencia CPU `scale` + `zscale/hable` + NVENC | 17,15 | 1,0000 | ∞ | Referencia / fallback |
| **NVDEC + `scale_cuda` (`p010`, lanczos) + `zscale/hable` + NVENC** | **5,11** (4,83 tras P3) | **0,9889** (Y 0,9867, U 0,9929, V 0,9936) | **42,92** | **Mantenido** (≥ 0,97 y 3,35× más rápido) |
| NVDEC + `scale_cuda` + `libplacebo` (Vulkan `hable`) + NVENC | 4,59–5,02 | 0,9413–0,9429 | 20,32 | Descartado (SSIM < 0,97 por curva HLG OOTF) |
| NVDEC + `scale_cuda` + `tonemap_opencl` (`hable`) + NVENC | 4,55–4,64 | 0,8672–0,9213 | 15,17–17,98 | Descartado (SSIM < 0,97 por desvío de luminancia) |
| NVDEC + `libplacebo` 4K completo + NVENC | 19,78 | 0,9417 | 20,37 | Descartado (más lento y SSIM < 0,97) |

- **Implementación:**
  - `packages/media-engine/src/hardware.ts`: `detectVideoAcceleration()` sondea en tiempo de ejecución `-hwaccels` y `-filters` (`cuda`, `scale_cuda`, `libplacebo`, `tonemap_cuda`, `tonemap_opencl`), verifica `scale_cuda` en `p010` y `yuv420p` con un clip sintético y cachea el resultado 24 h en `tmpdir()` + memoria en proceso.
  - `packages/media-engine/src/proxy.ts`: cuando `h264_nvenc` + `scaleCudaP010` están verificados y el códec es compatible con NVDEC (excluye H.264 10-bit High 10), mantiene decodificación + `fps=30` + escalado 4K→540p en VRAM (`scale_cuda`), descarga fotogramas 16× más pequeños a RAM para rotación explícita (`-display_rotation:v:0 0` + `transpose`/`hflip,vflip`) y aplica el mismo `zscale/tonemap=hable` exacto antes de codificar con NVENC. Ante cualquier error en ejecución (o con `MOS_DISABLE_GPU_PROXY=1`), cae automáticamente a la ruta CPU `zscale` intacta.
- **Resultados aislados de P2 (`after-p2`, mediana de 3 ejecuciones):**
  - Operación: **17,15 s → 5,11 s** (**−70,2 %**, **3,35×**).
  - CPU: **61,72 s → 13,14 s** (**−78,7 %**).
  - RSS pico árbol: **700,9 MB → 585,1 MB** (**−16,5 %**).
  - VRAM Δ pico: **606 MB → 712 MB** (+106 MB).
  - Calidad vs CPU: **SSIM 0,9889**, **PSNR 42,92 dB**.
- **Tests:** `packages/media-engine/test/proxy-hwaccel.test.ts` (4 tests, incluye paridad real HEVC HLG rotado con SSIM ≥ 0,97) y `packages/media-engine/test/proxy-fallback.test.ts` (1 test de fallback automático).
- **Riesgos y mitigaciones:** Rotaciones no múltiplos de 90°, perfiles 4:2:2 o H.264 10-bit se excluyen o caen automáticamente al camino CPU `zscale`.

---

### Prioridad 3 — Reducción de invocaciones FFmpeg para pósters, storyboards y hojas de contacto

- **Commit:** `4b8c595` (`perf(media-engine): extract posters, storyboards and contact sheets in fewer FFmpeg spawns`)
- **Estado:** **Mantenido**
- **Diagnóstico:**
  - `makeContactSheet` lanzaba **12 procesos FFmpeg** secuenciales (1 por fotograma).
  - `makeProxy` lanzaba un 2.º FFmpeg para reabrir el MP4 recién codificado y extraer el póster.
  - `render` lanzaba **11 procesos FFmpeg adicionales** tras codificar el MP4 (1 póster + 10 storyboards), sumando **22 spawns extra** en `render-pair`.
- **Implementación:**
  - `contact-sheet.ts`: agrupa entradas con input-seeking (`-ss` antes de `-i`) en un único grafo compartido `trim=end_frame=1` → `concat` → `settb=1,setpts=N` → `scale` + `toneMap` + `pad`, manteniendo fallback por fotograma para colas VFR incompletas.
    - *Ajuste de memoria medido:* abrir 12 decodificadores HEVC 4K 10-bit simultáneos en un solo FFmpeg redujo spawns a 1 pero elevó el RSS pico a **2 384,9 MB** (por 12 DPBs 4K). Limitar el lote a **3 entradas simultáneas en fuentes ≥ 4 MP (4K)** y **12 en ≤ 1080p** mantuvo el RSS acotado en **774–806 MB** manteniendo 12 → 4 spawns en 4K (12 → 1 en ≤ 1080p) y −27 % de CPU.
  - `proxy.ts`: usa `split=2` + `select='eq(n,posterFrame)'` en el mismo grafo para emitir el MP4 y el póster JPG en **1 sola invocación FFmpeg** (con red de seguridad si el clip es más corto que `posterFrame`).
  - `render.ts`: bifurca `[pictured]` en `[vout]` y `[vstills]` (`select='eq(n,f0)+...'` → `-fps_mode passthrough -f image2`) para generar póster y todos los storyboards en el mismo pase de codificación (**0 spawns extra**; fallback por fotograma si faltara alguno).
- **Resultados (`after-p3`, mediana de 3 ejecuciones):**
  - `contact-sheet`: spawns FFmpeg **12 → 4** (en `after` final: **5** incluyendo 1 `ffmpeg -version` de P6), operación **18,48 s → 16,47 s** (15,91 s en `after`), CPU **49,22 s → 35,78 s** (**−27,3 %**).
  - `proxy`: spawns FFmpeg **3 → 2** (1 `ffmpeg -version` + 1 encode+póster), operación **5,11 s → 4,83 s** (total vs BEFORE **−71,8 %**), RSS árbol **585,1 MB → 532,5 MB**.
  - `render`: spawns FFmpeg **17 → 6** (**−64,7 %**, 11 spawns eliminados), operación **26,64 s → 23,59 s** (21,15 s en `after`), CPU **81,06 s → 75,19 s** (67,08 s en `after`).
- **Tests:** `packages/media-engine/test/still-spawns.test.ts` (3 tests verificando conteo exacto de spawns: 1 para hoja de contacto 12f ≤1080p, 1 para proxy+póster, 0 spawns extra para póster+storyboard de render).
- **Riesgos y mitigaciones:** En `render`, los fotogramas de póster/storyboard provienen de `[pictured]` antes de la compresión H.264 (mismo encuadre, subtítulos, blur masks y tarjeta de cierre; calidad ligeramente más limpia). La verificación QA (`verify`) sigue decodificando de forma independiente el MP4 final.

---

### Prioridad 6 — Reutilización de mezclas de audio y derivados compatibles por hash de contenido

- **Commit:** `691bb4f` (`perf(media-engine): reuse audio mixes and compatible derivatives via content hashes`)
- **Estado:** **Mantenido**
- **Diagnóstico:** En un flujo real `preview` → aprobación → `final` (escenario `render-pair`) o al ajustar subtítulos/overlays/color sin cambiar clips ni audio, `render` rehacía la mezcla PCM `f32le` completa y las 3–4 pasadas de medición `loudnorm` desde cero. Igualmente, reintentos o re-ejecuciones de `makeProxy` y `makeContactSheet` regeneraban derivados idénticos.
- **Implementación:**
  - `packages/media-engine/src/derivative-cache.ts`: caché aislada por negocio dentro de `workspaceDir/.cache/media/audio/` (acotada por LRU a 16 entradas / 256 MiB) y recibos sidecar `.cache.json` para proxies y hojas de contacto.
  - Clave de contenido: SHA-256 canónico (`digestRenderData`) de `{ schemaVersion, op, toolVersion (ffmpeg -version), huellas de entrada (sha256 + size + mtimeMs), parámetros/grafo exacto }`.
  - **Cero confianza en archivos obsoletos:** antes de reutilizar cualquier archivo en caché, se validan `key`, `toolVersion`, tamaño en disco y **SHA-256 completo del archivo derivado/WAV**. Cualquier corrupción, cambio de parámetros, cambio de versión de FFmpeg o edición del original invalida y reconstruye atómicamente.
  - `render.ts` reutiliza `audioInputPath` + filtro `mastering` verificados entre `preview` y `final` (y entre revisiones con cambios solo visuales), y evita re-hashear música/tarjeta al construir `renderReceipt`.
- **Resultados (`render-pair`, mediana de 3 ejecuciones):**
  - Operación total (`preview` + `final` + QA): **63,24 s → 45,85 s** (**−27,5 %**, **1,38×**).
  - Tiempo de `final`: **34,47 s → 22,59 s** (**−34,5 %**).
  - Llamadas FFmpeg en `preview`: **16 → 5**. Llamadas FFmpeg en `final`: **16 → 1** (solo la codificación de vídeo+stills; 0 mezcla de audio, 0 `loudnorm`).
  - Spawns FFmpeg totales de `render-pair` (incluyendo QA `full_decode`): **35 → 8** (**−77,1 %**).
  - CPU total: **197,77 s → 165,56 s** (**−16,3 %**).
  - QA completo (`verify`): **`passed: true`** en 3/3 ejecuciones (`qaFailed: []`).
- **Tests:** `packages/media-engine/test/derivative-cache.test.ts` (2 suites cubriendo acierto `preview→final`, acierto tras cambio visual, invalidación por `volumeDb`, aislamiento entre workspaces, rechazo de WAV/MP4 corrupto, rechazo de `toolVersion` distinta y cambio de `frames`).
- **Riesgos y mitigaciones:** La caché de audio añade ~9 MB por mezcla en `workspaceDir/.cache/media/audio/` (controlado por poda LRU a 16 entradas / 256 MiB y desactivable con `MOS_DISABLE_DERIVATIVE_CACHE=1`). Todos los chequeos de integridad, `renderReceipt` y `verify` permanecen intactos.
