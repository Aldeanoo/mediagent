# Marketing OS

[![CI](https://github.com/Aldeanoo/mediagent/actions/workflows/ci.yml/badge.svg)](https://github.com/Aldeanoo/mediagent/actions/workflows/ci.yml)

**ES ·** Marketing OS convierte las grabaciones reales de tu negocio en reels verticales revisados, fotografías, calendarios editoriales, sitios web en Astro e informes de analíticas. Cada vista previa se revisa antes del máster, tus correcciones se convierten en reglas reutilizables y tus archivos originales permanecen siempre en solo lectura. Funciona desde la **Web App**, por **MCP + CLI** con tu agente y desde un **Community Panel de Deska**.

**EN ·** Marketing OS turns real business footage into reviewed vertical reels, photos, content calendars, static Astro websites, and analytics reports. Every preview is reviewed before mastering, corrections become reusable business rules, and source footage always stays read-only. Use it from the **Web App**, via **MCP + CLI** with your agent, or from a **Deska Community Panel**. *(Full usage documentation in Spanish: [docs/guia-de-uso/00-indice.md](docs/guia-de-uso/00-indice.md).)*

---

## Demo en 60 segundos

Prueba el espacio completo de **Pizzeria Fuoco Lento** sin crear cuenta ni configurar Supabase (requiere Node.js 24 y pnpm 12.8.1):

**PowerShell (Windows):**

```powershell
pnpm install --frozen-lockfile
$env:NEXT_PUBLIC_API_MOCK = '1'
pnpm --filter @mos/web dev
```

**Bash (macOS / Linux):**

```bash
pnpm install --frozen-lockfile
NEXT_PUBLIC_API_MOCK=1 pnpm --filter @mos/web dev
```

Abre `http://localhost:3000` y pulsa en entrar al estudio demo (`/app`). Verás la barra **«Modo demostración · Datos locales de Fuoco Lento guardados en este navegador.»** con el estudio de reels, reglas, calendario, estudio web y analíticas precargados. Para volver al modo real, reinicia Next con `NEXT_PUBLIC_API_MOCK=0`.

## Guía de uso completa

Empieza por el **[Índice de la guía de uso](docs/guia-de-uso/00-indice.md)** o salta directamente al tema que necesites:

- **Empezar:** [01. Qué es Marketing OS](docs/guia-de-uso/01-que-es.md) · [02. Instalación, `.env` y Supabase](docs/guia-de-uso/02-instalacion.md) · [03. Tu primer negocio](docs/guia-de-uso/03-primer-negocio.md)
- **Producción:** [04. Material y carpetas fuente](docs/guia-de-uso/04-material.md) · [05. Reels, revisiones y QA](docs/guia-de-uso/05-reels.md) · [06. Reglas del negocio](docs/guia-de-uso/06-reglas-de-negocio.md) · [07. Calendario](docs/guia-de-uso/07-calendario.md)
- **Web y métricas:** [08. Estudio web (Astro y Umami)](docs/guia-de-uso/08-estudio-web.md) · [09. Analíticas y extensión Chrome/Edge](docs/guia-de-uso/09-analiticas.md)
- **Agentes y ajuste:** [10. Asistente (`Ctrl+J`)](docs/guia-de-uso/10-asistente.md) · [11. Deska, MCP y skills](docs/guia-de-uso/11-deska.md) · [12. Configuración y temas](docs/guia-de-uso/12-configuracion-y-temas.md)
- **Ayuda:** [13. Solución de problemas](docs/guia-de-uso/13-solucion-de-problemas.md) · [14. Seguridad y privacidad](docs/guia-de-uso/14-seguridad-y-privacidad.md)

## Interfaces disponibles

| Interfaz | Para qué sirve |
| --- | --- |
| Repo, agente y CLI | El servidor MCP trabaja por stdio sobre el espacio local (34 herramientas y 6 skills). La CLI (`marketing-os`) enlaza el equipo con la API, reporta sus capacidades de hardware, sincroniza y ejecuta la cola remota. |
| [Web App](apps/web/README.md) | Landings por vertical (`/para/<vertical>`), acceso configurable, onboarding en 5 pasos, subida e indexación de contenido sin doble subida, revisión, asistente lateral (`Ctrl+J`), búsqueda (`Ctrl+K`), reglas con imágenes, calendario interactivo, estudio web, analíticas y temas claro/oscuro/personalizado. |
| [Extensión de navegador](docs/browser-extension.md) | Extensión MV3 para Chrome/Edge (ID fijo `boaceooedcmicgcmfklgcomgafdhddbc`) que recoge estadísticas de Instagram, TikTok, YouTube y Facebook desde tu sesión sin cookies ni claves OAuth. |
| [Community Panel de Deska](apps/deska-panel/README.md) | Reproduce vistas previas empaquetadas, admite alta de contenido por ruta local y guarda decisiones para que el agente las tramite mediante 15 Panel Actions. |

## Arquitectura

```mermaid
flowchart LR
  Panel["Panel de Deska"] <-->|"Panel Actions"| Agent["Agente"]
  Agent <-->|"stdio"| MCP["@mos/mcp"]
  MCP --> Core["@mos/core"]
  Core --> Workspace["@mos/workspace · JSON local"]
  Web["Web App"] --> API["API Hono"]
  Web <-->|"Sesiones y cambios"| Supabase["Supabase · Auth / Postgres / Realtime"]
  CLI["CLI · @mos/sync"] <-->|"Sync y cola"| API
  CLI --> Worker["@mos/worker-local"]
  CLI --> Workspace
  API --> Supabase
  API --> Storage["@mos/storage · Supabase Storage privado"]
  Core --> Media["@mos/media-engine"]
  Worker --> Media
  Media --> FFmpeg["FFmpeg / FFprobe · NVENC o CPU"]
  Media --> Python["Python · faster-whisper y QA de voz"]
  Core --> Astro["@mos/website · Astro"]
  Worker --> Astro
  Schema["@mos/schemas · contratos"] -.-> Core
  Schema -.-> API
  Schema -.-> Web
```

[Flujos, revisiones y sincronización](docs/architecture.md).

## Puesta en marcha (modo real)

1. Instala Node.js 24 y pnpm 12.8.1. Para procesar medios, instala FFmpeg 9 con FFprobe (`zscale` y `libass`) y Python con `workers/local/python/requirements.txt`. Una GPU compatible acelera la codificación y Whisper.
2. Desde la raíz, instala dependencias y copia la plantilla de entorno:

   ```powershell
   pnpm install --frozen-lockfile
   if (!(Test-Path .env)) { Copy-Item .env.example .env }
   ```

3. En Supabase, aplica las **11 migraciones** (`001_schema.sql` a `011_device_extension_metadata.sql`, incluidas `008_analytics_ingest.sql` y `009_content_intake.sql`), crea el bucket privado `marketing-os` (límite 50 MiB) y rellena `.env`. Arranca API y Web en dos terminales (`http://localhost:3000` y `http://127.0.0.1:8787`):

   ```bash
   pnpm --filter @mos/api start
   pnpm --filter @mos/web dev
   ```

   [Guía detallada de instalación](docs/guia-de-uso/02-instalacion.md) · [Configuración técnica](docs/setup.md) · [Proveedores de acceso](docs/auth-providers.md).

4. Para **MCP**, registra [`.mcp.json`](.mcp.json) con la raíz del repo como directorio de trabajo y comprueba con `list_businesses`. [Herramientas MCP](docs/mcp-tools.md).
5. Para la **Extensión del navegador (Chrome/Edge)** (ID fijo `boaceooedcmicgcmfklgcomgafdhddbc`):
   1. Ejecuta `pnpm extension:release` en la raíz del repositorio.
   2. Abre `chrome://extensions` o `edge://extensions` y activa **Modo de desarrollador**.
   3. Pulsa **Cargar descomprimida** y elige `<repo>/extension/marketing-os`.

   Para actualizarla tras cambios, vuelve a ejecutar `pnpm extension:release` y pulsa **Recargar** en la ficha de la extensión. [Guía de la extensión](docs/browser-extension.md).
6. Para **Deska**, abre **Marketplace → Yours → My panels → Create a panel → Load a folder** y elige `apps/deska-panel`. [Protocolo del panel](apps/deska-panel/README.md).
   Para actualizarla tras cambios, vuelve a ejecutar `pnpm extension:release` y pulsa **Recargar** en la ficha de la extensión. [Guía completa de la extensión](docs/browser-extension.md).
5. Para **Deska** en desarrollo, carga directamente `apps/deska-panel` (**Marketplace → Yours → My panels → Create a panel → Load a folder**). Para compartir un paquete, ejecuta `pnpm panel:release` y carga `extension/deska-panel`. Añádelo al canvas y permite su MCP. Usa un agente con acceso a las Panel Actions para cargar el snapshot y tramitar decisiones. [Protocolo del panel](apps/deska-panel/README.md).

## Demo de Pizzeria Fuoco Lento

El negocio es ficticio, la interfaz está en español y las tomas de cocina y los subtítulos están en italiano. El E2E real requiere el lote 0112 autorizado en `MOS_DEMO_FOOTAGE`:

```bash
pnpm exec tsx scripts/e2e-demo.ts final
```

En un espacio nuevo, `pnpm exec tsx scripts/seed-demo.ts "<ruta-absoluta-al-lote-0112>" --approve-preview` prepara el negocio y llega hasta la aprobación de la segunda vista previa. Consulta el [guion de cinco minutos](docs/demo-runbook.md).

## Paquetes

| Paquete | Responsabilidad |
| --- | --- |
| [`@mos/schemas`](packages/schemas/README.md) | Contratos Zod, IDs, estados, rutas y mensajes compartidos. |
| [`@mos/workspace`](packages/workspace/README.md) | Persistencia local, rutas, versiones y bloqueos. |
| [`@mos/core`](packages/core/README.md) | Inventario, revisiones, reglas, cola local y proyecciones para Deska. |
| [`@mos/mcp`](packages/mcp/README.md) | Herramientas para agentes por stdio. |
| [`@mos/media-engine`](packages/media-engine/README.md) | Proxies, transcripción, render, fotografía y verificación QA. |
| [`@mos/storage`](packages/storage/README.md) | Claves y URLs firmadas para objetos privados. |
| [`@mos/sync`](packages/sync/README.md) | Cliente HTTP, sincronización y resolución de conflictos. |
| [`@mos/website`](packages/website/README.md) | Generación y previsualización de sitios Astro. |
| [`@mos/web`](apps/web/README.md) | Interfaz Next.js para onboarding, revisión y gestión del negocio. |
| [`@mos/api`](apps/api/README.md) | HTTP, autenticación, persistencia, asistente MiniMax, ingesta analítica y cola de dispositivos. |
| [`@mos/cli`](apps/cli/README.md) | Enlace del dispositivo con detección de hardware, sincronización y ejecución de trabajos. |
| [`@mos/browser-extension`](docs/browser-extension.md) | Extensión MV3 para Chrome/Edge que comparte contratos con `@mos/schemas`. |
| [`@mos/worker-local`](workers/local/README.md) | Adaptador de ejecución local y Python. |
| [`@mos/scripts`](scripts/README.md) | Seeds y recorridos E2E. |

## Estado y licencia

Las instrucciones cubren API y Web App en localhost, el panel de Deska cargado como carpeta local y sitios Astro exportables en ZIP para alojarlos por separado. Colab carece de ejecutor y Modal requiere un proveedor compatible desplegado antes de declararse disponible. El acceso a Epidemic Sound está pendiente tras un HTTP 401 (el recorrido admite pistas locales o sin música). El chat conectado requiere MiniMax y las publicaciones se confirman fuera del producto. [Auditoría](docs/audit-hardening.md) · [Solución de problemas](docs/guia-de-uso/13-solucion-de-problemas.md).

El repositorio carece de un archivo de licencia general. Consulta con sus responsables antes de reutilizar o redistribuir el código o los medios.

[Guía de uso](docs/guia-de-uso/00-indice.md) · [Índice de documentación](docs/README.md) · [Contribuir](docs/contributing.md)
