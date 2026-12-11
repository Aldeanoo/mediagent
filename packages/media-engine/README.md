# Motor multimedia local

`@mos/media-engine` exporta la instancia `mediaEngine` del contrato `MediaEngine` de `@mos/schemas` y sus nueve métodos como funciones independientes.

| Método | Resultado |
| --- | --- |
| `detectHardware({ force })` | Encoders H.264 probados con una codificación de un segundo y disponibilidad de CUDA para Whisper. La caché del equipo caduca en 24 horas. |
| `probe(path)` | SHA-256, tamaño, tipo, datos técnicos y metadatos de captura. Las dimensiones reflejan la rotación de pantalla. |
| `makeProxy(asset, outDir, onProgress)` | MP4 H.264 SDR y póster JPG. El lado corto se limita a 540 px. |
| `makeContactSheet(asset, outPath, { frames })` | JPG con tiempos impresos. Usa 12 fotogramas por defecto. |
| `transcribe(asset, { language, model }, onProgress)` | Palabras y segmentos con tiempos en el original. `large-v3` utiliza CUDA si funciona y reintenta en CPU int8. |
| `validatePlan(plan, ctx)` | Duración estimada o lista de errores. Comprueba los medios originales con FFprobe. |
| `render(plan, kind, ctx)` | MP4 H.264/AAC, póster, storyboard y argumentos de las llamadas a FFmpeg. |
| `verify(path, plan, ctx)` | `QaReport` vinculado al hash del MP4. Comprueba metadatos, decodificación completa y, cuando se exige, continuidad y audibilidad de las palabras del original. |
| `enhancePhoto(asset, outPath, { aspect })` | JPG sRGB con recorte centrado y ajuste leve de niveles. Si Sharp no puede decodificar HEIC, FFmpeg ensambla la cuadrícula original. |

`render` lanza `EnginePlanError` con `errors` si la validación falla. La previsualización 9:16 es 720×1280. El final 9:16 es 1080×1920, o 2160×3840 si se solicita 2160p y los recortes de todos los originales tienen resolución suficiente. Los renders finales crean `final-poster.jpg` y `final-storyboard/`.

`auto` se resuelve como recorte centrado. Las pistas de Epidemic se usan mediante `RenderContext.musicPath`, que apunta al archivo ya seleccionado. Una pista local puede usar una ruta relativa al espacio de trabajo. La tarjeta de cierre se añade al final y conserva sus proporciones. Si su vídeo es corto, se congela el último fotograma. Los subtítulos terminan antes de la tarjeta y se dibujan con libass.

Las rutas de medios deben ser absolutas. FFmpeg 9 con zscale y libass y FFprobe deben estar en PATH. `MOS_FFMPEG`, `MOS_FFPROBE` y `MOS_PYTHON` permiten indicar otros ejecutables. Usar rutas absolutas para estos ajustes evita diferencias de directorio al invocar Python. Los tiempos y la prueba con material real están en [BENCHMARKS.md](BENCHMARKS.md).
