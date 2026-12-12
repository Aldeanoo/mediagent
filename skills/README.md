# Skills de Marketing OS

El catálogo contiene instrucciones para agentes con MCP. Lee la skill del flujo que vas a ejecutar y usa [`.mcp.json`](../.mcp.json) para registrar el servidor. Por ejemplo, empieza con [Alta de un negocio](business-onboarding/SKILL.md) y consulta el perfil guardado con `get_business`.

| Skill | Flujo |
| --- | --- |
| [business-onboarding](business-onboarding/SKILL.md) | Perfil, marca, idiomas y preferencias. |
| [media-inventory](media-inventory/SKILL.md) | Autorización, importación y análisis de material. |
| [ugc-video-editing](ugc-video-editing/SKILL.md) | Plan, revisión, correcciones por panel, máster y subida de un vídeo ya editado como versión. |
| [quality-control](quality-control/SKILL.md) | Verificación de entregables. |
| [content-calendar](content-calendar/SKILL.md) | Calendario y confirmación de publicación. |
| [website-studio](website-studio/SKILL.md) | Generación y previsualización de sitios. |

Ejecuta `pnpm skills` si necesitas copiar el catálogo a `.claude/skills` y `.agents/skills`. Las herramientas que invocan estas instrucciones se comprueban con `pnpm --filter @mos/mcp test`.
