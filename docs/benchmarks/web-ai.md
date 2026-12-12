# Auditoría de rendimiento: IA y Web

Fecha: 2026-12-12  
Rama: `perf/web-ai`, base `8b7aff6`.
Negocio de prueba: Pizzeria Fuoco Lento (datos públicos de demo).
Modelo: `MiniMax-M4`, el mismo modelo predeterminado de la API.
Entorno web: Next.js 16.5.1, Chromium/Playwright, build de producción con `NEXT_PUBLIC_API_MOCK=1`.

## IA: contexto selectivo

### Diagnóstico y medición

La API serializaba todos los resúmenes de negocio y ofrecía todos los esquemas de herramienta en cada turno. El historial ya estaba limitado a 24 mensajes y al presupuesto de caracteres de la API; este cambio no modifica ese límite.

Se compararon ocho prompts fijos con el proveedor real. Cada caso usa el mismo contenido e historial en ambas variantes; el prompt y completion se obtuvieron de `usage.prompt_tokens` y `usage.completion_tokens`. Hubo 16 llamadas emparejadas en esta medición (26 incluyendo una primera tanda exploratoria). La clasificación se hace sobre el mensaje actual; el seguimiento ambiguo cae en `general` y conserva el contexto completo.

| Caso | Entrada antes | Entrada después | Resultado de calidad |
| --- | ---: | ---: | --- |
| Inventario de vídeo | 6.477 | 3.512 | Mismos cuatro vídeos y clips breves; conserva advertencias de tomas tapadas/sobreexpuestas. |
| Reglas de vídeo | 6.477 | 2.862 | Conserva las seis reglas y sus detalles editoriales. |
| Propuesta de calendario | 13.245 | 5.874 | Usa viernes 18/12/2026, Instagram, la pieza aprobada y deja la propuesta pendiente de confirmación. |
| Analítica web | 6.474 | 2.341 | Aclara que no hay métricas configuradas ni datos disponibles. |
| Sitio web | 6.480 | 2.347 | No inventa URL ni estado; aclara que solo consta el canal y faltan datos del sitio. |
| Charla casual | 6.477 | 6.477 | Sin ahorro; mantiene el mismo contexto amplio y la respuesta espontánea observada. |
| Corrección de subtítulos | 6.484 | 2.869 | Reconoce la regla existente; cualquier cambio sigue siendo una propuesta para confirmar. |
| Seguimiento con historial | 6.551 | 6.551 | Sin ahorro; conserva historial y colores de marca correctos. |
| **Media** | **7.333** | **4.104** | **−44,0%** de tokens de entrada. |

Respuestas reales emparejadas (antes / después):

1. **Inventario** — Antes: «Hay 4 vídeos disponibles para un reel: `IMG_1810.MOV` (4:03), `IMG_1811.MOV` (1:10), `IMG_1812.MOV` (24 s, con un tramo con el objetivo tapado) y `IMG_1813.MOV` (47 s). También hay 8 Live Photos; dos tienen el objetivo tapado o sobreexposición.» Después: «Hay 4 vídeos disponibles: `IMG_1810.MOV` (4:03; proceso completo), `IMG_1811.MOV` (1:10; horneado), `IMG_1812.MOV` (24 s; usar solo el tramo final por el dedo en cámara) y `IMG_1813.MOV` (47 s; producto). Además hay 8 clips cortos tipo live photo; dos están tapados o sobreexpuestos.»
2. **Reglas** — Antes: enumeró las seis reglas: pizzaiolo visible hablando, subtítulos italianos bajos con palabra activa roja, gancho de acción en 3 s, ritmo y sonido naturales, no cortar frases, y abrir reels de proceso con la pizza entrando al horno si existe ese plano. Después: devolvió las mismas seis reglas con los mismos requisitos y exclusiones.
3. **Calendario** — Antes: «Propuesta pendiente de confirmación: viernes 18/12/2026, 19:30 UTC; TikTok · Reel 9:16; pieza “Dal banco al forno” v2; final aprobado y listo para publicar, aún no publicado.» Después: «Propuesta lista, pendiente de tu confirmación: viernes 18 de diciembre de 2026, 19:30 UTC; pieza “Dal banco al forno” (`cnt_01M9HVSFDJ713KNY193AW061VN`), final aprobado y listo; Instagram, Reel 9:16; falta confirmar la zona horaria local del negocio.» El candidato corrige la plataforma errónea del baseline y conserva el gate de confirmación.
4. **Analítica** — Antes: indicó que Analíticas y Analíticas web están vacías y que hay que configurar una conexión. Después: indicó que `webAnalytics` está vacío y que no hay visitas, fuentes, conversiones ni rendimiento que mostrar.
5. **Sitio web** — Antes: «website» es un canal; no constan URL, páginas, diseño, contenido, publicación ni rendimiento, y no hay analítica web. Después: dice lo mismo y aclara que Marketing OS permite preparar sitios Astro; no atribuye una web publicada al negocio.
6. **Charla casual** — Antes: «¡Hola! Todo en orden por aquí. El reel “Dal banco al forno” está terminado y confirmado para Instagram el 14 de diciembre a las 19:30 UTC. ¿En qué quieres trabajar?» Después: «¡Hola! Todo bien. La pieza “Dal banco al forno” está terminada y programada para Instagram el 14 de diciembre a las 19:30 UTC. ¿En qué quieres trabajar hoy?» Sin cambio relevante de contexto ni de calidad.
7. **Corrección** — Antes: reconoce que la regla ya cumple la indicación de subtítulos en italiano y abajo, y que no hace falta añadir otra. Después: cita la regla existente y ofrece una versión más breve explícitamente «pendiente de tu confirmación»; no afirma que la haya aplicado.
8. **Seguimiento** — Ambos turnos responden con rojo `#B3261E`, crema `#F4E9D8` y marrón oscuro `#2E2A24`; ambos conservan el historial de la pregunta previa sobre tono.

### Implementación, impacto y riesgos

`classifyChatIntent`, `selectChatContext` y `selectChatTools` seleccionan los resúmenes y herramientas adecuados en [chat-context-selector.ts](../../apps/api/src/chat-context-selector.ts). La ruta conserva siempre `propose_change`; `approve` solo se ofrece para revisiones. El contexto continúa construyéndose a partir del `businessId` y del actor autenticado/demo existentes.

Se conservan los cambios: el ahorro medio es superior al 40% y la inspección de respuestas no encontró pérdida de datos necesarios ni ruptura de aprobación/confirmación. El historial ambiguo y la charla general mantienen contexto completo, por lo que no ahorran tokens. El principal riesgo es la clasificación por expresiones: una consulta poco común puede caer en `general` (más tokens) o en una categoría específica (menos contexto). La salida de esa clasificación se cubre con pruebas unitarias; los ocho ejemplos no sustituyen observación de conversaciones reales.

La salida media se mantuvo estable: 1.387 completion tokens en baseline y 1.389 en candidato (≈173 y 174 por turno). La latencia media observada fue 4.292 ms y 4.047 ms, respectivamente; por la variación del proveedor y el tamaño de muestra no se presenta como mejora de latencia. Impacto de recursos: menos tokens enviados; sin servicio o dependencia adicional.

## Web: JavaScript inicial por ruta

### Diagnóstico y medición

Se construyó la app de producción y se midieron las seis rutas solicitadas en Chromium con contextos limpios. `encodedBodySize` refleja los bytes de cuerpo JavaScript comprimidos transferidos; `decodedBodySize` es el tamaño JavaScript descomprimido. Las cifras de `transferSize` son algo mayores por cabeceras. Los manifests `server/app/<ruta>/build-manifest.json` enumeran el suelo compartido inicial: 545,9 KB sin comprimir (polyfills + root main files) para cada ruta; la tabla de transferencia del navegador incluye además los chunks de la ruta que los manifests de build de App Router no enumeran en ese grupo común.

| Ruta | Manifest compartido sin comprimir | Gzip antes | Gzip final | JS descomprimido antes |
| --- | ---: | ---: | ---: | ---: |
| `/` | 545,9 KB | 196,7 KB | 196,7 KB | 628,8 KB |
| `/auth/login` | 545,9 KB | 305,2 KB | 305,2 KB | 1.025,8 KB |
| `/app` | 545,9 KB | 410,3 KB | 410,3 KB | 1.377,5 KB |
| `/app/studio` | 545,9 KB | 425,8 KB | 425,8 KB | 1.429,7 KB |
| `/app/analytics` | 545,9 KB | 540,6 KB | 540,6 KB | 1.845,6 KB |
| `/app/settings` | 545,9 KB | 434,1 KB | 434,1 KB | 1.479,8 KB |

### Ensayo y decisión

`/app/analytics` fue la ruta más pesada: 546,2 KB transferidos frente a 415,6 KB para `/app`. Se probó cargar las pestañas de redes y web de forma dinámica. La ruta analítica bajó a 518,8 KB gzip (−4,0%); las otras rutas se mantuvieron dentro de ±0,5 KB. Se descartó el cambio porque no alcanzó el umbral mínimo del 5%. El estado final queda en la línea base de la tabla y no hay commit `perf(web)`.

No se retiene impacto ni riesgo de producto web. El resultado depende del build y navegador registrados; los bytes comprimidos son recursos JS del primer render medido, no una puntuación Lighthouse ni una medición de caché repetida.

## Harness y validaciones

`pnpm bench:ai baseline|candidate` recoge tokens y respuestas reales de MiniMax-M4. `pnpm bench:web` construye en `.next-bench`, mide manifest y transferencia por ruta en Playwright y usa un puerto efímero. Los benchmarks comparten `C:/Users/Aldea/AppData/Local/Temp/mos-bench.lock`; el propietario se registra en `owner.txt` y el bloqueo se elimina al completar o fallar el proceso.

Las únicas llamadas a MiniMax de la comparación emparejada fueron 16 (más 10 exploratorias); el secreto se lee en tiempo de ejecución de `.env` del checkout principal y no forma parte del informe ni del código.

Validación final: `pnpm -r typecheck` pasó; `pnpm --filter @mos/web lint` terminó con 0 errores (17 warnings existentes); API 52/52, core 10/10 y web 78/78 tests; E2E del asistente 2/2; build de producción completado.
