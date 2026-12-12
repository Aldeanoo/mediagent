# Prueba experimental de skills de vídeo sobre el caso real «Dal banco al forno»

Evaluación empírica de cuatro skills externas de vídeo (`short-form-video`, `video-editing`, `ffmpeg` y `remotion-best-practices`) aplicadas sobre el reel real aprobado de la demo **Pizzeria Fuoco Lento** (`cnt_01M9HVSFDJ713KNY193AW061VN`, «Dal banco al forno», v2 aprobada, 34,13 s, 1080×1920) en un entorno aislado dentro de `.tmp/trial/`.

- **Workspace de prueba (copia aislada):** `.tmp/trial/workspaces/fuoco-lento` (originales de solo lectura en `C:/Users/Aldea/Desktop/0112`; el workspace real en `C:/Users/Aldea/Desktop/Deskathon` no se ha tocado).
- **Preview v3 generada con `@mos/mcp`:** `.tmp/trial/workspaces/fuoco-lento/campaigns/cmp_01M9HVSFDE64YKHKN7J2MGEPYS/contents/cnt_01M9K55SVHJZ9CESMG58HR7MGT/revisions/1/preview.mp4` (`cnt_01M9K55SVHJZ9CESMG58HR7MGT`, revisión `#1`, `720×1280`, `29,100 s`, QA `29/29`).
- **Maqueta aislada Remotion:** `.tmp/trial/remotion` (sin añadir Remotion al `package.json` ni a `pnpm-lock.yaml` del monorepo).
- **Storyboards y evidencias visuales (WebP ≤ 120 KB):**
  - `docs/skill-trials/assets/storyboard-v2.webp` (108,0 KB)
  - `docs/skill-trials/assets/storyboard-v3.webp` (110,7 KB)
  - `docs/skill-trials/assets/remotion-mockup.webp` (47,3 KB)

> **Privacidad:** en los dos storyboards se han difuminado caras y tatuajes después de la prueba y se han vuelto a comprimir. Los vídeos evaluados no llevaban ese difuminado.

---

## Veredicto por skill

| Skill evaluada | Veredicto | Motivo principal con evidencia |
|---|---|---|
| `short-form-video` | **aporta** | Aportó los hallazgos editoriales y visuales más impactantes: texto de gancho desde el fotograma 0, ruptura de la zona media plana (de 14,27 s + 10,87 s sin cortes a 8 clips con ritmo 1,3–6,4 s), reducción del cierre mudo de 4 s a 2 s y auditoría objetiva de zonas seguras 9:16 (detectó que subtítulos `MarginV=230` y `closing-card.png` caen en los 320 px inferiores tapados por Reels/TikTok). Requiere filtrar técnicas que chocan con reglas del negocio (p. ej. `PunchIn` zoom vs Regla 4). |
| `video-editing` | **aporta** | Aportó el principio de compresión sobre metraje real y la auditoría de aire muerto con `silencedetect` + cortes en acción: bajó el silencio total de **11,72 s (34,3 %)** a **5,59 s (19,2 %)**, resolvió el aviso fallido `narration_pauses` (**2,43 s → 1,44 s**), eliminó un barrido de cámara descuadrado al inicio del clip 3 y reemplazó la pizza estática en caja por la salida en acción del horno. Las secciones de DaVinci/Fusion, MIDI/DAW, ElevenLabs y CapCut manual no aplican a Marketing OS. |
| `ffmpeg` | **aporta** | No aporta como skill para agentes editoriales (que escriben `EditPlan`, nunca comandos FFmpeg), pero **sí aporta como checklist técnica de auditoría para `packages/media-engine`**. Su contraste con `ffprobe`/`ffmpeg` reveló mejoras medibles: GOP de 8,33 s sin keyframes en cortes, bitrates excesivos en preview 720p (6,2–6,5 Mbps) y proxies 540p (4,27 Mbps / 123,6 MB), doble `format=yuv420p`, clipping de altas luces HLG→SDR (`YMAX=251`), 3 pasadas iterativas de loudness y pérdida de decodificación CUDA a partir de 9 entradas (6× más lento). |
| `remotion-best-practices` | **aporta poco** | Para el flujo principal de reels sobre metraje real no conviene sustituir el motor FFmpeg por Remotion: añade peso (Chromium headless 102 MB + bundling) y el bundler de Remotion 4.0.x falla con TypeScript 7.0.2 del monorepo si no se aísla TS 5.8. Sin embargo, demostró un **caso de nicho útil**: generar tarjetas de cierre animadas reutilizables en **VP9 con canal alfa** (`closing-card-alpha.webm`, 80,5 KB, `alpha_mode=1`), directamente compatibles con el soporte `libvpx-vp9` que `packages/media-engine` ya implementa. |

---

## 1. Auditoría de la v2 actual («Dal banco al forno», 34,13 s)

La v2 aprobada (`rev_01M9HVV1XZ5C5E9VS64DR28MPS`) consta de 4 clips (3 cortes) más 4,00 s de tarjeta de cierre (`30,13–34,13 s`), con `QA 20/21` (aprobada porque el único fallo era un `warning`: `narration_pauses = 2,43 s`).

![Storyboard v2 aprobada con línea roja de zona segura inferior 320 px](assets/storyboard-v2.webp)

### Problemas concretos detectados con marcas de tiempo

| Timestamp (v2) | Origen / clip | Criterio (`skill`) | Problema observado y evidencia |
|---|---|---|---|
| `00:00.00–00:02.73` | Clip 1 (`IMG_1810 216.75–219.35`) | Gancho sin audio (`short-form-video`) | `overlays: []`. No aparece texto alguno en pantalla durante los primeros **2,73 s** (85 % del tráfico móvil ve en silencio). |
| `00:00.00–00:00.45` y `00:01.25–00:02.60` | Clip 1 (`IMG_1810 216.75–219.35`) | Fotograma 0 y corte en acción (`short-form-video`, `video-editing`) | El primer fotograma muestra la pizza aún desplazándose antes de embocar el horno; la entrada en la boca roja ocurre en `0,3–1,1 s`, seguida de **1,35 s de cola muerta** con el mango de la pala inmóvil (`silencedetect`: `0,13–0,87 s` y `1,82–2,45 s`). |
| `00:02.60–00:16.87` | Clip 2 (`IMG_1810 32.90–47.15`) | Zona media plana (`short-form-video`) | **14,27 s continuos sin un solo corte** ni plano de apoyo mientras estira masa blanca. Se omiten por completo los planos más visuales del proceso (espiral de tomate, ingredientes, pizzas montadas). |
| `00:09.01–00:11.44` | Clip 2 (`IMG_1810 39.31–41.74`) | Aire muerto / `narration_pauses` (`video-editing`) | **Pausa de 2,43 s entre palabras** (`"bufala e"` → `"l'altra"`), mientras el pizzaiolo se aparta a recoger la segunda bola de masa (`silencedetect`: `08,37–09,83 s` y `10,87–11,49 s`). Genera el único aviso fallido del QA de v2. |
| `00:16.87–00:18.00` | Clip 3 (`IMG_1810 224.20–235.05`) | Entrada de plano sucia (`video-editing`) | El clip abre con un **barrido rápido de cámara** mostrando solo el codo del pizzaiolo y una ventana vacía (`224,2–225,2 s`) mientras Whisper estira `"adesso"` sobre el movimiento. |
| `00:16.87–00:27.73` | Clip 3 (`IMG_1810 224.20–235.05`) | Zona media plana y redundancia (`short-form-video`, `video-editing`) | Otros **10,87 s estáticos** junto al horno sin ningún inserto de cocción real (a pesar de existir `IMG_1811 4.05–5.45`), repitiendo dos veces `"poi li giriamo"` (`20,7–23,5 s` y `25,4–27,5 s`) y con `1,21 s` de silencio interno (`21,27–22,48 s`). |
| `00:27.73–00:30.13` | Clip 4 (`IMG_1811 38.85–41.25`) | Corte en acción / remate (`video-editing`) | Muestra la pizza ya inmóvil en una caja blanca en lugar de la salida dinámica del horno (`IMG_1811 34.38–38.75`). |
| `00:30.13–00:34.13` | Tarjeta de cierre | Cierre / bucle y audio (`short-form-video`, `video-editing`) | **4,00 s de fotograma congelado en silencio digital absoluto** (`silencedetect: 30,133–34,133 s`; `music` no configurada en v2). En short-form dispara el abandono final e impide el re-watch. |
| `00:02.73–00:27.55` | Subtítulos (`final.ass`) | Zonas seguras 9:16 (`short-form-video`) | `MarginV=230` en 1080×1920 coloca el bloque de subtítulos entre `y ≈ 1598` y `1690 px`, **dentro de la banda inferior de 320 px** (`y = 1600–1920 px`) cubierta por la UI de Reels y TikTok. `MarginL/R=86` queda por debajo de los `120 px` del carril derecho. |
| `00:30.13–00:34.13` | `brand/closing-card.png` | Zonas seguras 9:16 (`short-form-video`) | La franja beige ocupa `y = 1440–1919` (25 % inferior). Las líneas secundarias (*«Pizza napoletana · forno a legna»* y *«+39 000 000 0000 · Borgo Lieto»*) quedan en `y ≈ 1635–1760 px`, **tapadas por la UI inferior de 320 px**. |

---

## 2. Prueba práctica: EditPlan v3 y comparación antes/después

### Respeto íntegro de las 6 reglas activas (`get_business`)

Todas las reglas activas se verificaron vía `get_business` y se incluyeron en `rulesApplied`:

1. `rul_01M9HQRENRJ1SNA49MDQ206ZDW` *(rostro del pizzaiolo reconocible y hablando buena parte del vídeo)*: presente y hablando en **6 de los 8 clips** (`23,9 s`, 88 % del contenido antes del cierre).
2. `rul_01M9HQRENW6MP23N3X5HSTG5Y8` *(subtítulos italianos abajo, grandes, palabra activa en rojo, terminan antes del cierre)*: activados (`karaoke`, `it`, `#E53935`, `bottom`); `subtitle_timeline` verificado sin eventos sobre la tarjeta.
3. `rul_01M9HQRENYAA5W1PFRVED72ZTW` *(gancho con acción clara en 0–3 s)*: acción de horneado en fotograma 0 (`0,00–1,50 s`) + rótulo superior `"Due pizze, un solo impasto"` (`0,00–2,40 s`).
4. `rul_01M9HQREP0X16PPGK7EMMRFY9J` *(sin zooms digitales grandes ni cortes sin motivo; ritmo natural y sonido de cocina real)*: se descartó deliberadamente el `PunchIn` zoom de `short-form-video`; todos los cortes están motivados por fases reales del proceso y conservan `keepAudio: true` con sonido de cocina real.
5. `rul_01M9HQREP2508QBS9WAHM4XM70` *(nunca cortar una frase del pizzaiolo a medias)*: `narration_source_cuts` = **0 cortes** en los 8 clips y `audio_encoded_words` = **45/45 palabras verificadas** sin fallos.
6. `rul_01M9HVV1WWDJ16CQW2SEX4CN5S` *(abrir con la pizza entrando al horno en los 3 primeros segundos)*: Clip 1 (`IMG_1810 217.00–218.50`) arranca justo con la pizza en la pala entrando en la boca roja del horno.

### Estructura del EditPlan v3

| # | Tramo salida | Duración | Recurso y tramo origen | Función editorial |
|---|---|---|---|---|
| 1 | `00:00.00–00:01.50` | `1,50 s` | `IMG_1810 217.00–218.50` | Gancho en fotograma 0 (pizza entrando al horno) + overlay superior `"Due pizze, un solo impasto"` (`0,0–2,4 s`). |
| 2 | `00:01.50–00:07.87` | `6,37 s` | `IMG_1810 33.00–39.35` | Estirado de masa y presentación de la primera pizza (`"Adesso ci sono due pizze, una margherita con salsiccia più bufala e"`). |
| 3 | `00:07.87–00:13.23` | `5,37 s` | `IMG_1810 41.68–47.05` | Segunda pizza tras recortar la pausa muerta de `2,33 s` (`"l'altra è una margherita di doppia mozzarella più salsiccia più scamorza."`). |
| 4 | `00:13.23–00:15.57` | `2,33 s` | `IMG_1810 59.70–62.05` | *Pattern interrupt* visual: espiral de salsa de tomate con rostro visible (`"bello abbondante, così,"`). |
| 5 | `00:15.57–00:16.90` | `1,33 s` | `IMG_1810 164.65–166.00` | Plano de las dos pizzas ya montadas en el banco (`"Andiamo in forno,"`). |
| 6 | `00:16.90–00:18.30` | `1,40 s` | `IMG_1811 4.05–5.45` | Apoyo en acción: giro de la pizza en la boca roja del horno con sonido real (`1,40 s` mantiene el hueco entre palabras en `1,44 s ≤ 1,60 s`). |
| 7 | `00:18.30–00:22.33` | `4,03 s` | `IMG_1810 230.90–234.95` | Pizzaiolo mirando directo a cámara junto al horno (`"vediamo la prima cottura, poi li giriamo, ok?"`), eliminando el barrido de `224,2 s` y la repetición. |
| 8 | `00:22.33–00:27.10` | `4,77 s` | `IMG_1811 34.38–39.15` | Remate en acción: la pizza cocida sale del horno en la pala hasta la caja (`"andiamo a girarla fuori adesso ti raccomando"`). |
| — | `00:27.10–00:29.10` | `2,00 s` | `brand/closing-card.png` | Cierre de marca reducido de 4 s a 2 s sobre el último fotograma congelado. |

![Storyboard v3 con mejoras aplicadas y línea roja de zona segura inferior 320 px](assets/storyboard-v3.webp)

### Tabla comparativa v2 vs v3 (medidas reales en preview 720p)

| Métrica | v2 (aprobada) | v3 (prueba skills) | Variación |
|---|---|---|---|
| Duración total | `34,133 s` | `29,100 s` | **−5,03 s (−14,7 %)** |
| Duración contenido / cierre | `30,13 s` / `4,00 s` | `27,10 s` / `2,00 s` | Cierre mudo **−50 %** |
| Nº de clips / cortes | `4` clips (`3` cortes) | `8` clips (`7` cortes) | **+133 % cortes** |
| Duración media / máxima de plano | `7,53 s` / `14,27 s` | `3,39 s` / `6,37 s` | Plano más largo **−55,4 %** |
| Tiempo hasta primer plano de acción | `~0,45 s` (aproximación) | **`0,00 s`** (fotograma 0) | Acción instantánea |
| Texto de gancho en fotograma 0 | No (primer texto a `2,73 s`) | Sí (`0,00–2,40 s`, zona segura `top`) | Cubre consumo mudo |
| Palabras completas verificadas | `41/41` | `45/45` | +4 palabras, 0 cortes |
| Pausa máxima entre palabras (`narration_pauses`) | `2,43 s` (**FAIL warning**) | **`1,44 s` (PASS)** | **−40,7 % (aviso resuelto)** |
| Silencio total (`silencedetect -30 dB, ≥0,5 s`) | `11,72 s` (`34,3 %`, 10 tramos) | **`5,59 s` (`19,2 %`, 6 tramos)** | **−52,3 % de aire muerto** |
| Loudness integrado / True Peak | `-13,8 LUFS` / `-1,4 dBTP` | `-13,8 LUFS` / `-1,4 dBTP` | Estable en objetivo |
| Controles QA superados | `20/21` (1 warning fallido) | **`29/29` (0 fallos, 0 warnings)** | **100 % QA** |
| Tamaño preview 720p (`h264_nvenc`) | `25,37 MiB` (`6,23 Mbps`) | `22,69 MiB` (`6,54 Mbps`) | −10,6 % (ver auditoría FFmpeg) |
| Tiempo de render preview | `28,8 s` (CUDA decode ON) | `173,4 s` (CUDA decode OFF) | Regresión del motor al superar 8 entradas (ver §3) |

### Mejoras no expresables con el `EditPlan` / motor actual

Al intentar aplicar el resto de criterios de `short-form-video` y `video-editing`, se identificaron **cinco límites estructurales** del esquema `EditPlan` (`packages/schemas/src/edit-plan.ts`) y del renderizador (`packages/media-engine/src/render.ts`, `subtitles.ts`):

1. **Zonas seguras 9:16 en subtítulos (`subtitles.ts`):** `MarginV` está fijado a `Math.round(size.height * 0.12)` (`230 px` en 1080×1920) y `MarginL/R` a `8 %` (`86 px`), sin opción en `EditPlan.subtitles` para elevarlos por encima de los `320 px` (`≥ 18–20 %`) ni respetar el carril derecho de `120 px`.
2. **Rótulos animados y estilo de caja en `overlays` (`edit-plan.ts`, `subtitles.ts`):** `TextOverlay` solo admite texto plano estático en ASS (`top`/`middle`/`bottom`), sin caja de fondo, animación de entrada/salida, tipografía diferenciada ni ajuste fino de coordenadas.
3. **B-roll visual sobre audio continuo (pistas V/A separadas):** `EditPlan.clips` es estrictamente secuencial (cada clip corta vídeo y audio a la vez). No permite dejar hablar al pizzaiolo en audio continuo mientras se muestran 2–3 s de tomate, toppings o brasas encima (L-cut / J-cut o pista `broll`), lo que obligó en v3 a limitar el plano de horno a `1,40 s` para no disparar `narration_pauses`.
4. **Micro-reencuadre animado / zoom suave en acción:** `crop` solo admite un rectángulo fijo por clip, no un `zoompan` sutil o seguimiento de sujeto (aunque en Fuoco Lento la Regla 4 limita zooms digitales grandes, otros negocios sí los requieren).
5. **Bucle final (loop) y transiciones de audio:** no existe parámetro para fundir/empalmar audio al final (J-cut hacia fotograma 0) ni opción de `crossfade` corto de audio entre cortes secos para suavizar cambios de ambiente de cocina.

### Prueba aislada de Remotion (`.tmp/trial/remotion`)

Para evaluar `remotion-best-practices` sin añadir dependencias al monorepo, se construyó una maqueta aislada en `.tmp/trial/remotion` con dos composiciones `1080×1920 @ 30 fps`:
- `FuocoClosingCard` / `FuocoClosingCardAlpha` (60 frames = `2,0 s`): tarjeta animada de **Pizzeria Fuoco Lento** ubicada a `bottom: 360 px` (completamente por encima de la banda UI de `320 px`), con regla roja animada y entrada escalonada con `Easing.bezier`.
- `FuocoHookOverlay` (72 frames = `2,4 s`): rótulo de gancho con píldora `"FORNO A LEGNA"` y titular `"Due pizze, un solo impasto"` en zona segura superior (`top: 220 px`, `left: 90 px`, `right: 120 px`).

**Resultados técnicos observados al renderizar:**
- **Salidas reales generadas:**
  - `.tmp/trial/remotion/out/hook-f10.png` (`1080×1920`)
  - `.tmp/trial/remotion/out/closing-mid.png` (`1080×1920`)
  - `.tmp/trial/remotion/out/closing-card.mp4` (`1080×1920`, `H.264`, `2,05 s`, **231,6 KB**)
  - `.tmp/trial/remotion/out/closing-card-alpha.webm` (`1080×1920`, `VP9`, `2,01 s`, **`TAG:alpha_mode=1`**, **80,5 KB**)
- **Hallazgo de compatibilidad positivo:** `packages/media-engine/src/validate.ts` (líneas 16 y 81–84) ya detecta `alpha_mode=1` y fuerza `libvpx-vp9` para superponer tarjetas de cierre WebM transparentes. El archivo `closing-card-alpha.webm` (80,5 KB) **encaja sin modificar una sola línea del motor** en `preferences.editing.closingCard.assetPath` y resuelve el solapamiento de zona segura de `closing-card.png`.
- **Fricciones detectadas:** (1) descarga de Chrome Headless Shell (~102 MB); (2) conflicto con **TypeScript 7.0.2** del monorepo (`@remotion/bundler` llama a `typescript.sys.readFile`, que falló hasta instalar `typescript@5.8.3` localmente en `.tmp/trial/remotion`); (3) divergencia de API de la skill (`remotion-best-practices` v4.0.549 documenta `interpolate()` con cadenas como `["0px 44px", "0px 0px"]`, que arroja `outputRange must contain only numbers` en Remotion `4.0.300`).

![Comparativa tarjeta actual vs Remotion alpha WebM en zona segura y rótulo de gancho](assets/remotion-mockup.webp)

---

## 3. Auditoría `ffmpeg` de `packages/media-engine` (sin modificar código)

Revisión de `packages/media-engine/src/` (`render.ts`, `video.ts`, `loudness.ts`, `hardware.ts`, `proxy.ts`, `panel-video.ts`, `contact-sheet.ts`) frente a la skill `ffmpeg` y evidencia real medida con `ffprobe`/`ffmpeg` sobre los entregables de Fuoco Lento.

### Aspectos ya bien resueltos en el motor
- **`+faststart` y limpieza de contenedor (`video.ts:19`):** verificado mediante inspección de átomos MP4 en `preview.mp4` (`moov` en byte `32`, `mdat` en `39060`) y `final.mp4` (`moov` en byte `32`, `mdat` en `39034`). Incluye `-map_metadata -1 -map_chapters -1`.
- **Compatibilidad de color SDR y pixel format (`video.ts:16–17,50`):** etiqueta explícitamente `bt709 / bt709 / bt709 / tv` y `yuv420p` en el flujo y en el contenedor.
- **Cadena de fallback de hardware (`hardware.ts`, `video.ts:53–76`):** prueba real de codificación `h264_nvenc → h264_qsv → h264_amf → libx264` con caché de 24 h y fallback automático a CPU.

### Mejoras concretas identificadas con evidencia

| Área | Archivo y línea | Evidencia medida (`ffprobe` / ejecución real) | Mejora recomendada |
|---|---|---|---|
| **1. GOP de 8,33 s sin keyframes en cortes** | `video.ts:42–51` | `ffprobe -skip_frame nokey` en `final.mp4` y `preview.mp4` muestra solo 5 keyframes en `0,000 / 8,333 / 16,667 / 25,000 / 33,333 s` (GOP=250 por defecto de `h264_nvenc`; ningún keyframe coincide con los cortes en `2,60`, `16,87`, `27,73 s`). | Fijar `-g <2*fps>` (`-g 60` a 30 fps, o `-g 30` para ingest social como recomienda la skill `ffmpeg`), `-profile:v high -level 4.1`, y en NVENC `-spatial-aq 1` / `-rc-lookahead 20` para alinear keyframes con cambios de escena y acelerar el scrubbing en Web/Deska. |
| **2. Degradación 6× al superar 8 entradas CUDA** | `render.ts:185` | v2 (4 clips + tarjeta = **5 entradas**, `-hwaccel cuda` activo) tardó **`28,8 s`**. v3 (8 clips + tarjeta = **9 entradas**, `videoInputs.length <= 8` desactivó CUDA decode para todos) tardó **`173,4 s` (6,0× más)** pese a durar 5 s menos y usar solo **2 archivos origen** (`IMG_1810` y `IMG_1811`). | Abrir cada archivo único una vez o subir/gestionar el límite de decodificación por archivo único (`assets.size`), o recortar/segmentar secuencialmente en lugar de abrir `IMG_1810.MOV` (2,87 GB HEVC 4K60) 6 veces en paralelo por CPU. |
| **3. Bitrates sobredimensionados en preview y proxies** | `video.ts:44,48`, `proxy.ts:26–30`, `video.ts:18` | `final.mp4` (1080p, `-cq 18 -b:v 0`): **62,36 MB (`14,43 Mbps`)**. `preview.mp4` (720p, `-cq 23 -b:v 0`): **25,37 MiB (`6,23 Mbps`)** en v2 y **22,69 MiB (`6,54 Mbps`)** en v3 — lo que obliga a `panel-video.ts` a recodificar de nuevo para caber en 20 MB. Proxies 540p (`proxy.ts`): **`3,83–4,41 Mbps`** (`123,63 MB` para 4 min de `IMG_1810` en 540p) + AAC `192k`. | Añadir tope VBV (`-maxrate` / `-bufsize`) y separar perfiles: final 1080p `-cq 20 -maxrate 10M -bufsize 20M`; preview 720p `-cq 26 -maxrate 2.5M -bufsize 5M` + AAC `128k`; proxy 540p `-cq 28 -maxrate 1.5M -bufsize 3M` + AAC `96k` (en línea con las tablas de la skill `ffmpeg`: preview CRF 23–25, draft 28+, AAC 96–128k). Reducción estimada: 55–70 % en tamaño de preview y proxies. |
| **4. Tone-mapping HLG→SDR y orden de escalado** | `video.ts:24–40` | En `IMG_1811 t=39s` (pizza cocida) el pipeline actual (`scale` en HLG 10-bit antes de `zscale`, `npl=100`, `tonemap=hable:desat=2`) da `YAVG=189,3`, `YHIGH=241`, **`YMAX=251`** (rebasa el tope legal TV `235`, blanqueando queso y caja). En `IMG_1810 t=38s` (masa) da `YMAX=254`. Con `zscale` lineal `npl=203` + `hable:desat=0.5` + escalado dentro de `zscale` (`f=lanczos`), `IMG_1811` baja a `YAVG=173,6` y **`YHIGH=226`** (dentro de rango legal `16–235`), y `IMG_1810` pasa de `YHIGH=231` a `214`. | Evitar escalar con `swscale` en HLG no lineal antes de `zscale`; calibrar `npl=203` (referencia BT.2408 para HLG iPhone) con `desat=0.5`–`1.0` (en lugar de `desat=2` que lava los rojos/blancos) y validar visualmente contra piel, tomate y mozzarella. |
| **5. Filtro `format=yuv420p` duplicado** | `video.ts:30,38` | Visible literalmente en `preview.ffgraph` y `final.ffgraph`: `...,format=yuv420p,format=yuv420p,setsar=1,...` (porque `toneMap()` ya añade `format=yuv420p` y `videoFilters()` lo repite justo después). | Eliminar el `format=yuv420p` redundante en `toneMap()` dejando uno único en `videoFilters()`. |
| **6. Loudness EBU R128 en 3–5 pasadas con limitador duro** | `loudness.ts:5–46`, `render-final.json:77–117` | Para `final.mp4`, `loudness.ts` ejecutó **3 pasadas completas** de `loudnorm` para iterar `volume=11.54dB,alimiter=limit=0.82` (recorte duro a −1,72 dBFS). El resultado medido en `final.mp4` es `input_i = -13,85 LUFS`, `input_tp = -1,39 dBTP` (por encima del objetivo `-1,5 dBTP`), `LRA = 6,00 LU`. | Usar **EBU R128 estándar en 2 pasadas** (`loudnorm` pasada 1 para medir `measured_I/TP/LRA/thresh/offset` + pasada 2 con `linear=true:I=-14:TP=-1.5:LRA=11`): siempre 2 pasadas deterministas, True Peak exacto `≤ -1,5 dBTP` y menor compresión artificial en transitorios de cocina. |
| **7. Extracción secuencial de storyboards y contact sheets** | `render.ts:198–202`, `contact-sheet.ts:48–62` | `render-final.json` registra **11 procesos `ffmpeg` secuenciales** (1 poster + 10 storyboard) sobre el MP4 recién codificado; `contact-sheet.ts` lanza **12 procesos `ffmpeg`** abriendo el original 4K HEVC de 2,87 GB en cada fotograma. | Extraer los 10 fotogramas del storyboard en una única pasada o en paralelo acotado (2–4 hilos) y valorar extraer `contact-sheet` desde el proxy cuando ya existe. |

---

## 4. Cambios aplicados a las skills del proyecto

Se actualizaron en español, sin copiar texto literal de las skills de terceros y citando las fuentes:
- `skills/ugc-video-editing/SKILL.md`: incorpora estructura de una sola idea, gancho en fotograma 0 con rótulo superior `overlays` para consumo sin audio, compresión de aire muerto con umbral `narration_pauses ≤ 1,6 s`, ruptura de zona media plana respetando las reglas del negocio, zonas seguras 9:16 (`900×1400`, banda inferior `320 px`) y cierre ágil (`2–2,5 s` sin música).
- `skills/quality-control/SKILL.md`: incorpora auditoría del storyboard contra gancho en fotograma 0, detección de bloques planos, verificación explícita de zonas seguras 9:16 (distinguiendo qué depende del plan vs motor/activo de marca), control de avisos `warning` (`narration_pauses`) y formato de tabla con atribución de fuente (`motor / storyboard / revisión humana`).

> Nota de sincronización: en este repositorio `skills/` es la fuente canónica que `scripts/link-skills.mjs` copia a `.agents/skills/` y `.claude/skills/`. En esta prueba solo se modificaron los archivos solicitados en `.agents/skills/`; tras validar la propuesta, pueden promoverse a `skills/` y sincronizarse con `pnpm run skills`.
