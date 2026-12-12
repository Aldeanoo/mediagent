# Documentación de Marketing OS

## Guía de uso paso a paso

Si buscas aprender a instalar y usar bien Marketing OS en el día a día, empieza por el **[Índice de la guía de uso](guia-de-uso/00-indice.md)**:

| # | Guía | Resumen |
| --- | --- | --- |
| 00 | [Índice](guia-de-uso/00-indice.md) | Rutas rápidas e índice completo de la guía de uso. |
| 01 | [Qué es Marketing OS](guia-de-uso/01-que-es.md) | Concepto, flujo completo de grabaciones a máster y reglas que aprenden. |
| 02 | [Instalación y puesta en marcha](guia-de-uso/02-instalacion.md) | Requisitos, `.env`, migraciones `001`–`014`, bucket privado y modo demo vs. real. |
| 03 | [Tu primer negocio](guia-de-uso/03-primer-negocio.md) | Asistente de alta con **Rellenar con IA**, marca, idiomas y acceso con passkey, enlace mágico e invitado. |
| 04 | [Material y carpetas fuente](guia-de-uso/04-material.md) | Subir desde navegador (PUT/TUS) frente a carpeta del equipo vinculado (`marketing-os link`). |
| 05 | [Reels, revisiones y QA](guia-de-uso/05-reels.md) | Plan → preview 720p → correcciones y versiones → versión en uso en alta calidad, vídeos subidos, QA y zonas seguras 9:16. |
| 06 | [Reglas del negocio](guia-de-uso/06-reglas-de-negocio.md) | Reglas manuales/aprendidas, imágenes de referencia y activación. |
| 07 | [Calendario editorial](guia-de-uso/07-calendario.md) | Vistas de mes/semana, reprogramación y confirmación de publicaciones. |
| 08 | [Estudio web (Astro y Umami)](guia-de-uso/08-estudio-web.md) | Generación de sitios Astro, Umami Cloud/autoalojado y ZIP privado. |
| 09 | [Analíticas de redes y web](guia-de-uso/09-analiticas.md) | CSV/XLSX por red en **Redes sociales**, extensión Chrome/Edge, respaldo `yt-dlp`/Instaloader y competencia. |
| 10 | [Asistente lateral y chat](guia-de-uso/10-asistente.md) | `Ctrl+J`, `Ctrl+K`, MiniMax, cuotas y propuestas con confirmación. |
| 11 | [Deska, MCP y skills](guia-de-uso/11-deska.md) | Panel comunitario (`apps/deska-panel`), `pnpm panel:release`, `.mcp.json`, herramientas MCP y `skills/`. |
| 12 | [Configuración y temas](guia-de-uso/12-configuracion-y-temas.md) | Estado de dispositivos, extensión y trabajadores, plan Hackathon, temas y 9 secciones de Configuración. |
| 13 | [Solución de problemas](guia-de-uso/13-solucion-de-problemas.md) | Errores frecuentes: puertos, extensión, MiniMax, `PGRST202`, Storage 50 MB y OAuth. |
| 14 | [Seguridad y privacidad](guia-de-uso/14-seguridad-y-privacidad.md) | Claves en servidor, originales de solo lectura y privacidad sin cookies. |
| 15 | [Referencias de estilo](guia-de-uso/15-referencias-de-estilo.md) | Analiza un vídeo y aplica o guarda su perfil de edición. |

## Referencia técnica

| Guía | Contenido |
| --- | --- |
| [Configuración](setup.md) | Requisitos, modos de ejecución, Supabase, MCP y Deska. |
| [Despliegue gratuito (Vercel + Worker)](despliegue.md) | Despliegue en Vercel Hobby (Web y API), Supabase Auth/Passkeys, worker remoto en PC, respaldo en Colab y Cloudflare Tunnel. |
| [Demo de cinco minutos](demo-runbook.md) | Preparación y guion de Fuoco Lento. |
| [Arquitectura](architecture.md) | Versiones de cada pieza, trabajos y sincronización entre equipos. |
| [Herramientas MCP](mcp-tools.md) | Entradas y salidas de las 41 herramientas locales. |
| [API HTTP](api.md) | Métodos, rutas, autenticación y operaciones. |
| [Modelo de datos](data-model.md) | Archivos locales, tablas, migraciones `001`–`014` y Storage. |
| [Seguridad](security.md) | Límites de acceso, credenciales y medios privados. |
| [Diagnóstico](troubleshooting.md) | Windows, FFmpeg, HDR, NVENC y servicios externos. |
| [Contribuir](contributing.md) | Ámbito, ramas, convenciones y pruebas. |
| [Website Studio](website-studio.md) | Generación, ZIP reproducible y prueba remota. |
| [Onboarding asistido por IA](onboarding.md) | Camino rápido con MiniMax M4, extracción JSON-LD/OG, búsqueda web y verificación antes de guardar. |
| [Proveedores de acceso y OAuth](auth-providers.md) | Passkey, código o enlace mágico, invitado, OAuth configurable, callbacks PKCE de Supabase y páginas legales. |
| [Proveedores de analíticas y Umami](analytics-providers.md) | Importación CSV/XLSX, extensión de navegador, respaldo público y configuración de Umami. |
| [Extensión para Chrome y Edge](browser-extension.md) | Instalación (`pnpm extension:release`), emparejamiento, métricas, permisos y registro de lecturas. |
| [Contrato de integración](integration.md) | Propiedad de carpetas y contratos entre componentes. |
| [Integración v5](integration-v5.md) | Registro de merges, resolución de conflictos, cambios de integración y verificación v5. |
| [Auditoría](audit-hardening.md) | Correcciones AUD-01 a AUD-08 y validaciones. |
| [Solicitudes de integración](requests/README.md) | Historial de propuestas y pendientes. |

## Pruebas de skills

Son informes fechados. Describen el flujo de aprobación que existía entonces (revisión aprobada, `approveRevision`, `final_ready`). Hoy una pieza tiene versiones y como mucho una en uso, según la [arquitectura](architecture.md#del-inventario-al-máster).

| Informe | Contenido |
| --- | --- |
| [Vídeo y control de calidad](skill-trials/video.md) | Ensayo de `ugc-video-editing` y `quality-control` sobre el reel real de Fuoco Lento. |
| [Web y SEO](skill-trials/web-seo.md) | Generador Astro, SEO técnico, JSON-LD, sitemap y robots sobre Fuoco Lento. |
| [Marketing de producto](skill-trials/marketing.md) | Posicionamiento, ICP, copy y mensajes en `.agents/product-marketing.md`. |
| [Contenido social](skill-trials/social.md) | Guiones, calendario editorial y piezas orgánicas para Fuoco Lento. |
| [Ingeniería (Supabase, React, Playwright y a11y)](skill-trials/engineering.md) | Migración `005` de RLS/índices, auditoría React/WCAG 2.2 y suite E2E. |

[Inicio del repositorio](../README.md).
