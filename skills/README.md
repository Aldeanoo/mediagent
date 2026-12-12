# Skills de Marketing OS

El catálogo contiene instrucciones para agentes con MCP. Lee la skill del flujo que vas a ejecutar y usa [`.mcp.json`](../.mcp.json) para registrar el servidor. Por ejemplo, empieza con [Alta de un negocio](business-onboarding/SKILL.md) y consulta el perfil guardado con `get_business`.

| Skill | Flujo |
| --- | --- |
| [business-onboarding](business-onboarding/SKILL.md) | Perfil, marca, idiomas y preferencias. |
| [media-inventory](media-inventory/SKILL.md) | Autorización, importación y análisis de material. |
| [style-reference](style-reference/SKILL.md) | Análisis de vídeos de referencia y perfiles reutilizables para edición. |
| [ugc-video-editing](ugc-video-editing/SKILL.md) | Plan, revisión, correcciones por panel, máster y subida de un vídeo ya editado como versión. |
| [quality-control](quality-control/SKILL.md) | Verificación de entregables. |
| [content-calendar](content-calendar/SKILL.md) | Calendario y confirmación de publicación. |
| [website-studio](website-studio/SKILL.md) | Generación y previsualización de sitios. |

## Fuente única de verdad

Esta carpeta es la **única copia versionada** de las skills. Las carpetas que descubren los agentes (`.claude/skills` para Claude Code y `.agents/skills` para Codex y Antigravity) se generan a partir de aquí, están en `.gitignore` y se regeneran solas en cada `pnpm install`. Para regenerarlas a mano, ejecuta `pnpm skills`.

Para cambiar una skill, edita `skills/<nombre>/SKILL.md` y ejecuta `pnpm skills`. No edites las copias generadas, porque se sobrescriben.

Las herramientas que invocan estas instrucciones se comprueban con `pnpm --filter @mos/mcp test`.
