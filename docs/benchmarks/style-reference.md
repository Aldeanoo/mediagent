# Prueba con material real de referencias de estilo

Medición del 12 de diciembre de 2026 en Windows, con Node 24, FFmpeg 9.0, Python 3.14 y Faster-Whisper `large-v3` en CPU. El equipo tenía un Intel Core i5-14400F de 10 núcleos y 16 hilos y 15,8 GiB de RAM. La primera fase se tomó con carga concurrente en el equipo. La segunda fase se repitió después de corregir la conversión de color de los fotogramas SDR decodificados por CUDA.

## Preparación

- Se copiaron en una carpeta temporal tres tomas de `0112` y se extrajeron los intervalos 3–5 s de `IMG_1807`, 4–5,5 s de `IMG_1812` y 8–10 s de `IMG_1897`. Las tres partes se convirtieron de HLG a SDR BT.709, a 960×540 y 30 fps, y se concatenaron. Se añadió un pulso generado de 120 BPM para conocer el valor esperado. El MP4 final duró 5,5 s, tuvo 165 fotogramas y pesó 2,94 MiB.
- La pieza usó una copia distinta, de `IMG_1909`. El espacio de trabajo, las mediciones y el vídeo generado quedaron en la carpeta temporal.
- La prueba opcional [style-reference-real.test.ts](../../packages/mcp/test/style-reference-real.test.ts) se ejecuta con `MOS_STYLE_REAL_FIXTURE` apuntando a una carpeta temporal que contenga `reference.mp4` e `IMG_1909.mp4`. Ejecuta `pnpm --filter @mos/mcp exec vitest run test/style-reference-real.test.ts` con `MOS_STYLE_REAL_PHASE=analyse`. Abre los JPG y la hoja que aparecen en `measurement.json`, guarda las observaciones en `visual.json` con el esquema [StyleVisualAnalysis](../../packages/schemas/src/style-reference.ts) y vuelve a ejecutar con `MOS_STYLE_REAL_PHASE=render`. El espacio se crea bajo la carpeta indicada.

## Comparación visual y medida

| Dimensión | Resultado |
| --- | --- |
| Ritmo y estructura | Tres planos de 2,0, 1,5 y 2,0 s. Los cortes medidos en 2,00 y 3,50 s coincidieron con los empalmes de la preparación. El inicio muestra una mano cerca del objetivo, el centro muestra el horno y el cierre las manos sobre la encimera. |
| Color | Calidez +0,080, brillo 0,672, contraste 0,599 y saturación 0,068. Los ocho JPG y la hoja muestran blancos crema, ladrillo dorado, tonos de piel y zonas oscuras. Paleta `#f4efec`, `#d0bcac`, `#a78574`, `#6e4e45` y `#2f1e1e`. |
| Encuadre, movimiento y transiciones | Cámara en mano en la apertura, barrido lateral hacia el horno y detalle cercano en el cierre. El detector marcó el segundo empalme como `whip` por el movimiento anterior. La inspección y la lista de concatenación confirmaron dos cortes directos. |
| Música y subtítulos | 120,0 BPM, 11 pulsos, ambos cortes a ±80 ms del pulso y −25,2 LUFS. Whisper completó el análisis con 0 palabras por minuto en este audio sintético sin voz. No se vieron subtítulos, rótulos ni efectos añadidos en la referencia. |

El agente registró su inspección, guardó el perfil «Ritmo de cocina», asoció primero la referencia directa y luego el estilo reutilizable, y generó una previsualización vertical. La vista previa superó los controles bloqueantes de QA. Marcó un solo plano visual de 2,23 s frente al rango de 1,6–2,0 s, ausencia de pulso medible en la pieza y diferencias de duración, transiciones y estructura. La calidez de la previsualización fue +0,10 frente a +0,08 y pasó el control. La pieza de prueba usa dos fragmentos consecutivos de una misma toma y un rótulo de apertura. Los fragmentos producen un único plano para el detector visual. Al comparar el MP4 y la toma de prueba, el primer render mostró una dominante azul en la ruta CUDA. La normalización a un formato planar antes de escalar recuperó los tonos cálidos, conservó la codificación NVENC y pasó la comprobación visual y numérica.

## Tiempo y recursos

| Medición | Resultado |
| --- | ---: |
| Alta y análisis, tiempo de pared | 125,75 s |
| Análisis local con Whisper, tiempo del trabajo | 125,03 s |
| Alta de una copia idéntica, recuperación por SHA-256 y comprobación de disponibilidad | 0,75 s |
| Trabajo con caché | 0,20 s |
| Render y QA, tiempo del trabajo | 3,29 s |
| Render sin el resto de verificaciones del trabajo | 1,84 s |
| Render y QA desde MCP hasta obtener la pieza | 3,64 s |
| Pico RSS del proceso de prueba Node, análisis / render | 136,4 / 150,5 MiB |
| Espacio de la referencia con sus derivados | 3,13 MiB |
| Previsualización, 720×1280 a 30 fps | 2,23 s y 1,75 MiB |

El RSS corresponde al proceso Node de prueba. FFmpeg y Whisper se ejecutan como procesos hijos y su memoria no está incluida. La caché mantuvo rutas distintas para los JPG de ambas referencias y el borrado de la copia dejó utilizables los fotogramas de la primera.

[Guía de referencias](../guia-de-uso/15-referencias-de-estilo.md)
