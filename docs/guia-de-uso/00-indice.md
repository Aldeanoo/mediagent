# Guía de uso de Marketing OS

Esta guía práctica explica paso a paso cómo instalar, configurar y usar **Marketing OS** en el día a día. Cada instrucción, comando, nombre de botón y límite está contrastado con el código real del repositorio (`master`).

Las funciones que aún no existen en esta rama aparecen marcadas explícitamente como *(próximamente)*.

## Rutas rápidas según lo que necesites

- **Probar sin cuenta ni Supabase:** consulta [Modo demo vs. modo real](02-instalacion.md#modo-demo-vs-modo-real).
- **Usar la Web App con tu negocio real:** sigue en orden [02. Instalación](02-instalacion.md) → [03. Tu primer negocio](03-primer-negocio.md) → [04. Subir e indexar material](04-material.md) → [05. Crear reels y elegir la versión en uso](05-reels.md).
- **Trabajar con un agente (MCP) y Deska:** empieza por [02. Instalación](02-instalacion.md#requisitos-previos) y ve a [11. Deska, MCP y skills](11-deska.md).
- **Recoger métricas de redes y tráfico web:** consulta [08. Estudio web (Astro y Umami)](08-estudio-web.md) y [09. Analíticas](09-analiticas.md).

## Índice de la guía

| # | Guía | Qué aprenderás |
| --- | --- | --- |
| 01 | [Qué es Marketing OS](01-que-es.md) | Concepto, flujo completo de las grabaciones al reel final, aprendizaje de reglas e interfaces disponibles. |
| 02 | [Instalación y puesta en marcha](02-instalacion.md) | Requisitos, todas las variables de `.env`, migraciones `001`–`014` y bucket en Supabase, arranque y modo demo vs. real. |
| 03 | [Tu primer negocio](03-primer-negocio.md) | Asistente de alta en 5 pasos y **Rellenar con IA**; acceso con passkey, enlace mágico e invitado, más alta desde MCP. |
| 04 | [Material y carpetas fuente](04-material.md) | Subida desde el navegador (PUT/TUS) frente a ruta del equipo vinculado sin doble subida, `marketing-os link` y carpetas de solo lectura. |
| 05 | [Reels, revisiones y QA](05-reels.md) | Plan → vista previa 720p → correcciones y versiones → reglas → versión en uso en alta calidad, vídeos subidos, controles QA y zonas seguras 9:16. |
| 06 | [Reglas del negocio](06-reglas-de-negocio.md) | Orígenes, ámbitos, adjuntar imágenes de referencia («Así sí» / «Así no»), activar/pausar y trazabilidad. |
| 07 | [Calendario editorial](07-calendario.md) | Vistas de mes y semana, arrastrar fechas, piezas vinculadas frente a notas locales y flujo de confirmación. |
| 08 | [Estudio web (Astro y Umami)](08-estudio-web.md) | Generación de sitios estáticos Astro con las versiones en uso, configuración de Umami Cloud/autoalojado y despliegue del ZIP. |
| 09 | [Analíticas de redes y web](09-analiticas.md) | Importación CSV/XLSX con guía por red, extensión Chrome/Edge, respaldo público (`yt-dlp`/Instaloader) y competencia. |
| 10 | [Asistente lateral y chat](10-asistente.md) | Atajo `Ctrl+J`, búsqueda global `Ctrl+K`, configuración de MiniMax, cuotas y propuestas con confirmación obligatoria. |
| 11 | [Deska, MCP y skills](11-deska.md) | Carga de desarrollo desde `apps/deska-panel`, paquete `pnpm panel:release`, sus 15 acciones y `.mcp.json`, herramientas MCP y catálogo `skills/`. |
| 12 | [Configuración y temas](12-configuracion-y-temas.md) | Estado en vivo de dispositivos, extensión y trabajadores, plan Hackathon, 9 secciones de Configuración y temas. |
| 13 | [Solución de problemas](13-solucion-de-problemas.md) | Errores frecuentes con diagnóstico y comandos exactos: puertos, extensión, MiniMax, `PGRST202`, Storage 50 MB y OAuth. |
| 14 | [Seguridad y privacidad](14-seguridad-y-privacidad.md) | Claves solo en servidor, originales de solo lectura, privacidad de la extensión sin cookies y control de acceso RLS. |
| 15 | [Referencias de estilo](15-referencias-de-estilo.md) | Analiza un vídeo y aplica o guarda su perfil de edición. |

## Convenciones de esta guía

- **Comandos de terminal:** cuando un comando cambia entre Windows y macOS/Linux, verás bloques separados para **PowerShell** y **bash**. Todos se ejecutan desde la **raíz del repositorio** salvo que se indique otra carpeta.
- **Nombres de botones y pantallas:** aparecen en **negrita** exactamente como se muestran en la interfaz (por ejemplo, **Subir contenido** o **Usar esta versión**).
- **Capturas de referencia:** las imágenes enlazadas corresponden a capturas reales incluidas en el repositorio.

---

[Inicio del repositorio](../../README.md) · [Índice técnico de `docs/`](../README.md) · Siguiente: [01. Qué es Marketing OS →](01-que-es.md)
