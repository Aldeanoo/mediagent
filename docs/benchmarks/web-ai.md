# Auditoría de rendimiento: IA y Web

Fecha: 2026-12-12  
Hardware informado: RTX 5060 8 GB, 15.8 GB RAM, Windows 11.  
Rama: `perf/web-ai`, base `6b4aea5`.  
Modelo: MiniMax-M4 (configuración de chat); no se enviaron solicitudes facturables.

## IA: estado y resultado

La ruta de chat ya limita el historial a 24 mensajes, hasta 24.000 caracteres por parte, y el texto acumulado a seis veces el límite de entrada. Limita la salida, los reintentos y los pasos; la carga los datos por `businessId`, pagina listados, resume contenidos/revisiones y consulta analítica web solo cuando el texto lo pide. Las acciones siguen siendo propuestas firmadas con confirmación separada. Revise solo incluye el plan, comentario, reglas de vídeo y recursos permitidos. Onboarding limita URLs, extractos y candidatos.

Se descartó reducir más historial o retirar contexto del chat: el historial puede contener referencias necesarias y una detección heurística puede omitir reglas o evidencia relevante para una propuesta. No se midió una variante reducida ni se solicitó uso de MiniMax real; por tanto, no hay una mejora de tokens demostrada y no se tocó el comportamiento.

`pnpm bench:ai` construye el contexto real del negocio demo Fuoco Lento y estima tokens de entrada con caracteres/3.5 para diez solicitudes españolas fijas. Es una estimación determinista, no el tokenizador de MiniMax: excluye serialización exacta de herramientas y variación de tokenizer. En la ejecución de auditoría, la estimación anterior (y sin cambios) fue de **3,894 tokens medios por solicitud**. Prompt/completion/latencia de la API: **no medidos**. Calidad y selección de herramientas: no comparadas con el modelo.

| Medida | Antes | Después | Estado |
| --- | ---: | ---: | --- |
| Entrada media estimada | 3,894 tokens | 3,894 tokens | Sin cambio de producto |
| Entrada real / salida real | No medido | No medido | No se hicieron llamadas pagadas |
| Latencia | No medida | No medida | No se hicieron llamadas pagadas |
| Calidad / propuesta seleccionada | No evaluada en modelo | No evaluada en modelo | Sin regresión observable; código sin cambios |

## Web: bundle

`pnpm bench:web` construye Next 16.5.1 en `.next-bench`, bajo `mos-bench.lock`, y restaura `next-env.d.ts` y `tsconfig.json`. El build base completó en 20.3 s (compilación: 8.4 s). El manifest da **558,987 bytes de JavaScript compartido sin comprimir** (polyfills + root main chunks). Esa cifra es el mismo suelo compartido, no el first-load completo de cada ruta.

| Ruta | JS compartido mínimo antes | Después | First-load total |
| --- | ---: | ---: | --- |
| `/` | 558,987 B | 558,987 B | No atribuido por el manifest usado |
| `/en` | 558,987 B | 558,987 B | No atribuido por el manifest usado |
| `/auth/login` | 558,987 B | 558,987 B | No atribuido por el manifest usado |
| `/app` | 558,987 B | 558,987 B | No atribuido por el manifest usado |
| `/app/studio` | 558,987 B | 558,987 B | No atribuido por el manifest usado |
| `/app/analytics` | 558,987 B | 558,987 B | No atribuido por el manifest usado |
| `/app/settings` | 558,987 B | 558,987 B | No atribuido por el manifest usado |

Ya existe una frontera dinámica para `assistant-chat`; por tanto `react-markdown` y el cliente interactivo de IA no son parte del shell inicial cuando el drawer está cerrado. Los siete paths son dinámicos en Next. El benchmark disponible no calcula chunks por respuesta HTML de App Router; no se atribuye ahorro a una optimización sin ese desglose. Se descartan cambios de bundle por falta de un problema medido. No se ejecutó Lighthouse.

## Cambios, impacto y límites

No se retuvo ninguna optimización de producto. Se añadieron solo los comandos de benchmark `pnpm bench:ai` y `pnpm bench:web`. Impacto runtime: ninguno. Riesgo: el estimador de IA sirve para comparar revisiones con el mismo método, no para facturación ni exactitud del proveedor; el benchmark web reporta el suelo compartido y debe ampliarse con medición de HTML/chunks antes de concluir por ruta.
