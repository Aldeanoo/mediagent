# Marketing OS

Repositorio de marketing guiado por agentes: convierte material real en campañas, reels revisados, webs Astro, calendarios e informes. Se usa desde tu propio agente (MCP/CLI), una Web App o un Community Panel de Deska, con el mismo núcleo.

En construcción para la Deskathon. Consulta el [contrato de integración](docs/integration.md), las [reglas para agentes](AGENTS.md) y el [registro de correcciones](docs/audit-hardening.md).

## Puesta en marcha

Usa Node 24, pnpm 12 y FFmpeg con FFprobe para procesar material local. Copia `.env.example` a `.env` si vas a conectar servicios. [Configuración de API y Supabase](apps/api/README.md).

```bash
pnpm install --frozen-lockfile
pnpm -r typecheck
pnpm -r test
node apps/deska-panel/dev/validate-manifest.mjs
node --test apps/deska-panel/dev/state.test.mjs
```

- **Agente local.** Usa `pnpm mcp` como servidor MCP por stdio desde la raíz. El agente puede crear un negocio y preparar material autorizado sin cuenta web.
- **Web App.** Arranca `pnpm --filter @mos/api start` y `pnpm --filter @mos/web dev` en terminales separadas. Accede a `http://localhost:3000`. Las tareas de medios necesitan un equipo vinculado con el worker activo. [Vinculación y worker](apps/api/README.md#enlace-y-trabajo-local).
- **Deska.** Carga `apps/deska-panel` como carpeta de desarrollo. Revisa las acciones y la secuencia para mostrar material local. [Guía del panel](apps/deska-panel/README.md#cargar-y-probar-el-vídeo-en-deska).
- **Website Studio.** El equipo vinculado genera el sitio y empaqueta el proyecto para descargarlo. [Website Studio](docs/website-studio.md).
