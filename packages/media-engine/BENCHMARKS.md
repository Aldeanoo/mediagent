# Mediciones con metraje real

Mediciones del 11 de diciembre de 2026 en Windows 11, NVIDIA RTX 5060 de 8 GB, Node 24.19.0, FFmpeg 9.0 full build y Python 3.14.7 con Faster-Whisper 1.2.1 y CTranslate2 4.8.1. Cada cifra es tiempo de pared de una ejecución. Los resultados están en `workspaces/media-engine-bench/exports/`.

| Operación | Entrada | Tiempo | Resultado |
| --- | --- | ---: | --- |
| Proxy y póster | `IMG_1811.MOV` completo, 69,86 s, HEVC 2160×3840 HLG ≈60 fps | 44,81 s | 540×960, 30 fps, SDR BT.709, H.264 NVENC y AAC |
| Transcripción | Audio de `IMG_1810.MOV`, 20–32 s, italiano | 11,04 s | `large-v3` CUDA, 4 palabras, 1 segmento |
| Previsualización, póster y storyboard | `IMG_1810.MOV` original, 20–32 s | 11,27 s | 720×1280, 30 fps, H.264 NVENC y AAC, karaoke y 6 fotogramas de storyboard |
| QA de la previsualización | MP4 completo de 12 s | 1,30 s | Decodificación completa, 4 palabras conservadas, −14,7 LUFS, −1,2 dBTP |

El tiempo de proxy empieza después de calcular el hash y sondear el original. El tiempo de transcripción incluye iniciar Python y cargar el modelo desde la caché local, después de extraer el WAV. El tiempo de render incluye validar las fuentes, mezclar y medir audio, codificar y extraer las imágenes. QA se mide por separado.

NVENC y libx264 superaron sus codificaciones de prueba. QSV y AMF estaban listados por FFmpeg y fallaron en la prueba de codificación. Revisé visualmente el póster del proxy y un fotograma del karaoke. Sharp pudo leer los metadatos del HEIC `IMG_1793.HEIC` y emparejarlo con su MOV. FFmpeg ensambló los mosaicos para que Sharp generara el JPG de 3024×3780.

## Resultados locales

- `proxy/ast_00000000000000000000000001.mp4`, `proxy/ast_00000000000000000000000001.jpg` y `proxy/timings.json`.
- `real-footage/preview.mp4`, `real-footage/poster.jpg`, `real-footage/storyboard/01.jpg` a `06.jpg`, `real-footage/qa.json`, `real-footage/render.json` y `real-footage/timings.json`.
- `oven-contact.jpg` con seis fotogramas de `IMG_1811.MOV` y `real-footage/heic-4x5.jpg`.
- `final-4k/final.mp4`. La CLI procesó un segundo de `IMG_1810.MOV` a 2160×3840 y 60 fps con NVENC. Pasó QA.
- `real-footage/cpu-small-transcript.json`. La CLI de Python produjo una transcripción italiana de cinco palabras con `small` en CPU int8.

## Verificación

```powershell
pnpm -r typecheck
pnpm -r test
$env:MOS_REAL_FOOTAGE = '1'
$env:MOS_REAL_FOOTAGE_DIR = 'ruta-absoluta-al-lote-autorizado'
pnpm --filter @mos/media-engine exec vitest run test/real-footage.test.ts
```

La prueba con originales usa el directorio autorizado indicado por `MOS_REAL_FOOTAGE_DIR`. Los argumentos exactos de las llamadas a FFmpeg del render se registran en `real-footage/render.json`.
