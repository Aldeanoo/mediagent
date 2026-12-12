# Verificación de reel v4 — «Dal banco al forno» (Pizzeria Fuoco Lento)

Informe técnico y de control de calidad (`quality-control`) sobre las dos correcciones solicitadas para la **v4** del reel «Dal banco al forno» (Pizzeria Fuoco Lento, negocio demo, subtítulos en italiano) y su soporte nativo en `@mos/schemas` y `@mos/media-engine`.

---

## 1. Versión base elegida como v3 y justificación

En el workspace de prueba previo (`.tmp/trial/workspaces/fuoco-lento/campaigns/cmp_01M9HVSFDE64YKHKN7J2MGEPYS/`) coexistían dos contenidos bajo la misma campaña:

| Contenido | Revisión | Fecha | Duración / clips | QA | Estado |
| --- | --- | --- | --- | --- | --- |
| `cnt_01M9HVSFDJ713KNY193AW061VN` | `#1` y `#2` (v2 aprobada) | 2026-12-11 07:14–07:16 | `34,133 s` · 4 clips · cierre `4 s` | `20/21` (fallo `warning`: `narration_pauses = 2,43 s`) | Anterior |
| `cnt_01M9K55SVHJZ9CESMG58HR7MGT` | `#1` (`rev_01M9K55SY3QG22ATX1MK16ESTY`, **«Dal banco al forno (v3)»**) | 2026-12-11 19:17–19:20 | `29,100 s` · 8 clips · cierre `2 s` | `29/29` (0 fallos, 0 warnings) | **Seleccionada como base v3** |

Se tomó **`cnt_01M9K55SVHJZ9CESMG58HR7MGT` revisión `#1`** como base **v3** porque:
1. Es cronológicamente posterior (~12 horas después de v2) y está documentada explícitamente como la **v3** en [el informe del trial de vídeo](../skill-trials/video.md).
2. Resuelve los problemas editoriales de v2: gancho en fotograma 0 con rótulo superior `"Due pizze, un solo impasto"`, 8 clips dinámicos con `narration_pauses = 1,44 s ≤ 1,60 s`, cierre ágil de `2,00 s` y `QA 29/29`.
3. Conserva el mismo cierre (`brand/closing-card.png`, `2 s`) y la ausencia de cama musical local (`music` no definida), manteniendo exactamente las condiciones previas pedidas para v4.

---

## 2. Implementación en el motor y contratos

### 2.1 Zona segura de subtítulos (por defecto 320 px inferior en 1080×1920)

- **Esquemas ([`edit-plan.ts`](../../packages/schemas/src/edit-plan.ts), [`business.ts`](../../packages/schemas/src/business.ts)):**
  - Se añadió `SubtitleSafeZone` con constantes por defecto `DEFAULT_SUBTITLE_SAFE_ZONE = { bottomPx: 320, topPx: 180, leftPx: 90, rightPx: 120 }` referidas a un lienzo vertical `1080×1920` (escalado proporcionalmente a la resolución real de render: `720×1280`, `1080×1920`, `2160×3840`, etc.).
  - Configurable a nivel de negocio en `EditingPreferences.subtitles.safeZone` y anulable por reel en `EditPlan.subtitles.safeZone`.
- **Generación ASS ([`subtitles.ts`](../../packages/media-engine/src/subtitles.ts)):**
  - `resolveSubtitleSafeZone()` y `subtitleSafeMargins()` calculan `MarginV`, `MarginL` y `MarginR` asegurando holgura extra para el contorno y la sombra (`outline + shadow + clearance`), de modo que ningún píxel de subtítulo ni de descendentes invada los `320 px` inferiores ni los `180 px` superiores.
  - En `1080×1920`: `MarginV = 339 px` (≥ `320 px`), `MarginL = 90 px`, `MarginR = 120 px`.
  - En `720×1280`: `MarginV = 227 px` (≥ `214 px`, equivalente exacto a `320 × 1280 / 1920`), `MarginL = 60 px`, `MarginR = 80 px`.
  - También protege `overlays` en `top` y `bottom` (usando `MarginV` por evento cuando `position === "bottom"`).
- **Control automático QA ([`verify.ts`](../../packages/media-engine/src/verify.ts)):**
  - Nuevo control `blocker` **`subtitle_safe_zone`** que parsea el archivo `.ass` generado y comprueba `PlayRes`, `MarginV`, `MarginL` y `MarginR` frente a la zona segura efectiva.
- **Regla de negocio registrada en el workspace de prueba:**
  - Archivo: `.tmp/trial/workspaces/fuoco-lento/preferences.json` (`version: 8`).
  - Regla `rul_01M9KRXMW1D4FKJ9BFP9ZD3JR5` (`scope: "video"`, `source.kind: "correction"`, `check: "subtitle_safe_zone"`), añadida a `rulesApplied` en el `EditPlan` v4 junto con `editing.subtitles.safeZone`.

### 2.2 Máscaras de difuminado por región y tiempo (logo de camiseta)

- **Localización del logo en v3:**
  - Se escaneó el montaje completo de `29,10 s` a `5 fps` (`146` fotogramas) combinando detección de píxeles magenta sobre polo negro e inspección visual de hojas de contacto.
  - Se detectó el logo textil circular magenta (**«Portioli»**) en **tres momentos** (no solo en el plano frontal):
    1. **Clip 2 (`00:04.80–00:05.38`)**: aparece en el margen izquierdo (`x = 0.00..0.11`, `y = 0.28..0.47`) mientras estira masa.
    2. **Clip 4 (`00:13.23–00:14.05`)**: asoma un borde del logo en el margen izquierdo (`x = 0.00..0.06`, `y = 0.32..0.44`) al repartir la salsa de tomate.
    3. **Clip 7 (`00:18.30–00:22.3333`)**: aparición principal frontal durante `4,03 s` mientras camina junto al horno (`cx` recorre de `0.865` → `0.617` → `0.464` → `0.605`, `cy` entre `0.547` y `0.623`).
- **Esquemas ([`edit-plan.ts`](../../packages/schemas/src/edit-plan.ts)):**
  - Se añadieron `BlurMaskKeyframe` y `BlurMask` (`start`, `end`, `mode: "gaussian" | "pixelate"`, `strength: 1..100`, caja estática `x,y,w,h` o array `keyframes` ordenado en tiempo, `note`) en `EditPlan.blurMasks`.
- **Validación y render ([`blur-masks.ts`](../../packages/media-engine/src/blur-masks.ts), [`validate.ts`](../../packages/media-engine/src/validate.ts), [`render.ts`](../../packages/media-engine/src/render.ts)):**
  - `validateBlurMasks()` valida rangos temporales dentro del contenido y límites `[0, 1]` de cada keyframe.
  - `buildBlurMaskFilters()` genera etapas FFmpeg sobre el lienzo `[cut]` **antes** de subtítulos y tarjeta de cierre (para no difuminar nunca texto ni marca): recorte dinámico `crop` con expresiones `piecewiseLinearExpr` en `t`, difuminado `gblur` escalado a la resolución con borde alfa suavizado (`geq` feather, activado solo en `[start, end]`) o pixelado mosaico (`scale` area + neighbor), y `overlay` con el mismo seguimiento `x(t), y(t)`.
  - En v4 se configuraron 3 máscaras `gaussian` (`strength: 55`): 3 keyframes en Clip 2, máscara fija en Clip 4 y **21 keyframes** a intervalos de `0,2 s` en Clip 7 (`w: 0.17, h: 0.125`).

---

## 3. Resultados del render y control de calidad (`quality-control`)

| Entregable | Resolución | Duración | Códec / Encoder | Tamaño | Tiempo render | QA motor | `blackdetect` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Preview v4 (`.tmp/reel-v4/preview.mp4`) | `720×1280` | `29,100 s` | `h264` (`h264_nvenc`) + `aac` | `22,64 MiB` | `55,0 s` | **PASS `30/30`** (0 fallos, 0 warnings) | `0` tramos negros |
| Final v4 (`.tmp/reel-v4/final.mp4`) | `1080×1920` | `29,100 s` | `h264` (`h264_nvenc`) + `aac` | `52,86 MiB` | `61,1 s` | **PASS `30/30`** (0 fallos, 0 warnings) | `0` tramos negros |

### Tabla de revisión (`quality-control`)

| Control | Fuente | Resultado | Detalle con evidencia |
| --- | --- | --- | --- |
| Duración y pistas MP4 | Motor (`qa.json`) | **PASS** | `29,100 s` exactos en contenedor, vídeo y audio (`h264` + `aac`, 30 fps) en preview y final. |
| Color SDR BT.709 y decodificación completa | Motor (`qa.json`) | **PASS** | `bt709 / bt709 / bt709 / tv`; `full_decode` sin errores en ambos MP4; `render_provenance` SHA-256 verificado. |
| Audio, continuidad y pausas | Motor (`qa.json`) | **PASS** | `45/45` palabras completas sin cortes (`narration_source_cuts` = 0 en los 8 clips), pausa máxima `1,44 s ≤ 1,60 s`, `-13,8 LUFS`, True Peak `-1,4 dBTP`. |
| Frames negros (`blackdetect`) | FFmpeg (`qa.json`) | **PASS** | `0` tramos detectados (`blackdetect=d=0.05:pix_th=0.10`) en preview y final. |
| Subtítulos en zona segura 9:16 | Motor + Storyboard | **PASS** | `subtitle_safe_zone` PASS (`MarginV=339 px` en `1080×1920`, `227 px` en `720×1280`; `MarginL=90 px`, `MarginR=120 px`). Verificado visualmente en `compare-subtitles-t04.5.jpg` y `v4-storyboard-safezone.jpg`: todos los subtítulos quedan por encima de la línea roja de `320 px` (`y < 1600 px`). |
| Gancho en fotograma 0 y rótulo superior | Storyboard | **PASS** | Pizza entrando al horno en `0,00 s` con rótulo `"Due pizze, un solo impasto"` en zona segura superior (`y ≥ 180 px`). |
| Difuminado del logo en camiseta | Storyboard + píxeles | **PASS** | Verificado visualmente en los 21 fotogramas de `v4-clip7-tracking-5fps.jpg` (`18,30–22,33 s`), `compare-logo-clip7.jpg`, `logo-clip2-t05.0-v4-after.jpg` y `logo-clip4-t13.5-v4-after.jpg`: seguimiento centrado sin escapes ni recortes bruscos; píxeles nítidos del logo magenta reducidos a **0** en los 5 puntos de control (`343→0`, `698→0`, `394→0`, `192→0`, `228→0`). |
| Tarjeta de cierre (`brand/closing-card.png`) | Storyboard | **Observación heredada** | Sin subtítulos encima y duración contenida (`2,00 s`) igual que v3. El activo estático `brand/closing-card.png` de marca mantiene su banda inferior dentro de los `320 px`; corregirlo requiere reemplazar el activo de marca (p. ej. con tarjeta alfa en zona segura, fuera del alcance de v4 donde se pidió conservar el cierre de v3). |
| Reglas activas del negocio (7/7) | Motor + Storyboard | **PASS** | Las 6 reglas previas + nueva regla `rul_01M9KRXMW1D4FKJ9BFP9ZD3JR5` (zona segura `320 px`) figuran en `rulesApplied` y se verifican con evidencia. |
| Naturalidad de entonación / escucha subjetiva | Revisión humana | **Requiere revisión humana** | Las métricas objetivas (`45/45` palabras, `-13,8 LUFS`, `-1,4 dBTP`) pasan; la escucha final subjetiva queda para revisión humana. |

---

## 4. Evidencias locales (`.tmp/reel-v4/`, ignorado por git)

- Vídeo preview 720p: `.tmp/reel-v4/preview.mp4`
- Vídeo final 1080×1920: `.tmp/reel-v4/final.mp4`
- Plan v4 y QA completo: `.tmp/reel-v4/plan.json`, `.tmp/reel-v4/qa.json`
- Fotogramas antes/después y hojas de control: `.tmp/reel-v4/frames/`
  - Subtítulos: `compare-subtitles-t04.5.jpg`, `v4-storyboard-safezone.jpg`, `subtitles-t04.5-v3-before.jpg` / `subtitles-t04.5-v4-after.jpg`, `subtitles-t10.5-*`, `subtitles-t24.7-*`
  - Logo de camiseta: `compare-logo-clip7.jpg`, `v4-clip7-tracking-5fps.jpg`, `logo-clip2-t05.0-*`, `logo-clip4-t13.5-*`, `logo-clip7-start-t18.4-*`, `logo-clip7-mid-t19.6-*`, `logo-clip7-late-t21.2-*`, `logo-clip7-end-t22.25-*`

---

## 5. Verificaciones de código ejecutadas

- `pnpm -r typecheck` — PASS (los 17 paquetes del workspace sin errores).
- `pnpm --filter @mos/schemas test` — PASS (`11/11` tests, incluidos `SubtitleSafeZone` y `BlurMask`).
- `pnpm --filter @mos/media-engine test` — PASS (`13/13` tests en 4 suites, incluida `safe-zone-and-blur.test.ts` con verificación real de píxeles en `1080×1920` y seguimiento de máscara en movimiento).
- `pnpm --filter @mos/core test` y `pnpm --filter @mos/workspace test` — PASS (`10/10` y `10/10`).
- `pnpm -r --if-present lint` — PASS (`0` errores).
- `node docs/check-links.mjs` — PASS (todos los enlaces relativos válidos).
