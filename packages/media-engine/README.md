# Motor multimedia local

`@mos/media-engine` exporta `createMediaEngine()`, la instancia `mediaEngine` del contrato `MediaEngine` de `@mos/schemas` y sus nueve métodos como funciones independientes.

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

`render` lanza `EnginePlanError` con `errors` si la validación falla. La previsualización 9:16 es 720×1280. El final 9:16 es 1080×1920, o 2160×3840 si se solicita 2160p y los recortes de todos los originales tienen resolución suficiente. Los archivos se guardan en `outDir`, con `poster.jpg` y `storyboard/01.jpg` como rutas estándar. Si un render final comparte directorio con una previsualización existente, usa `final-poster.jpg` y `final-storyboard/` para conservar las imágenes revisadas.

`auto` se resuelve como recorte centrado. `RenderContext.musicPath` acepta la ruta absoluta de la pista ya seleccionada, incluidas las pistas descargadas de Epidemic. Una pista local también puede usar una ruta relativa al espacio de trabajo. La tarjeta de cierre conserva sus proporciones durante `closingCard.durationSec`. Los PNG y los vídeos con alfa se alinean abajo sobre el último fotograma del montaje. Si el vídeo de la tarjeta es corto, se congela su último fotograma. Los subtítulos se dibujan con libass y dejan de aparecer desde el primer fotograma de cierre.

Las rutas de medios deben ser absolutas. FFmpeg 9 con zscale y libass y FFprobe deben estar en PATH. `MOS_FFMPEG`, `MOS_FFPROBE` y `MOS_PYTHON` permiten indicar otros ejecutables. `MOS_PROBE_TIMEOUT_MS` (60 000 por defecto) y `MOS_DECODE_TIMEOUT_MS` (1 200 000) limitan ffprobe y la decodificación completa de un vídeo; al superarlos la operación falla con `media_timeout`, sin dar el archivo por dañado. Usar rutas absolutas para estos ajustes evita diferencias de directorio al invocar Python. Los tiempos y la prueba con material real están en [BENCHMARKS.md](BENCHMARKS.md).

## Ejemplo y comprobaciones

El punto de entrada público también exporta `makePanelVideo` para generar la copia de revisión, `hashFile` para verificar bytes y `assertRenderFile`, `bindRenderInputs` y `digestRenderData` para fijar insumos.

```ts
import { resolve } from "node:path";
import { probe } from "@mos/media-engine";

const asset = await probe(resolve("toma-autorizada.mov"));
console.log(asset.sha256);
```

Ejecuta `pnpm --filter @mos/media-engine typecheck` y `pnpm --filter @mos/media-engine test` con FFmpeg y FFprobe disponibles. Las pruebas generan sus propios fixtures. La prueba con metraje real requiere activación explícita.
