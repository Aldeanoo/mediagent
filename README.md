# Marketing OS

Marketing OS convierte material grabado en campañas, reels revisados, fotos, calendarios, sitios Astro e informes. El equipo revisa cada vista previa, puede convertir una corrección en una regla editorial y aprueba una revisión concreta antes del máster. También puede subir un vídeo ya editado como versión nueva de una pieza. Puedes usarlo con tu agente por MCP y la CLI, desde la Web App o desde un Community Panel de Deska.

| Interfaz | Para qué sirve |
| --- | --- |
| Repo, agente y CLI | El servidor MCP trabaja por stdio sobre el espacio local. La CLI enlaza el equipo con la API, reporta sus capacidades de hardware, sincroniza y ejecuta la cola remota. |
| [Web App](apps/web/README.md) | Landings por vertical (`/para/<vertical>`), acceso configurable, onboarding, subida e indexación de contenido, revisión, asistente lateral (`Ctrl+J`), reglas, calendario interactivo, estudio web, analítica y temas claro/oscuro/personalizado. Admite fixtures sin cuenta. |
| [Extensión de navegador](docs/browser-extension.md) | Extensión MV3 para Chrome/Edge que recoge estadísticas de Instagram, TikTok, YouTube y Facebook desde la sesión del navegador y las envía a la API local. |
| [Community Panel de Deska](apps/deska-panel/README.md) | Reproduce las vistas previas empaquetadas, admite tema oscuro y alta de contenido, y guarda decisiones para que el agente las tramite. |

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

## Puesta en marcha

1. Instala Node.js 24 y pnpm 12.8.1. Para medios, instala FFmpeg 9 con FFprobe, zscale y libass. Una GPU compatible acelera la codificación y la transcripción. Instala Python con las dependencias del trabajador para Whisper y los controles de voz.
2. Desde la raíz, instala las dependencias y copia la plantilla de entorno.

   ```powershell
   pnpm install --frozen-lockfile
   if (!(Test-Path .env)) { Copy-Item .env.example .env }
   ```

3. Para la **Web App conectada**, aplica las migraciones `001`–`009` en Supabase, crea el bucket privado con límite de 500 MiB por archivo y rellena las variables de Auth (`NEXT_PUBLIC_AUTH_PROVIDERS` si activas OAuth social) y del servidor. Arranca estos comandos en dos terminales y abre `http://localhost:3000`. [Configuración de Supabase y enlace del worker](docs/setup.md) · [Proveedores de acceso](docs/auth-providers.md).

   ```bash
   pnpm --filter @mos/api start
   pnpm --filter @mos/web dev
   ```

4. Para la **Web App de demostración**, define `NEXT_PUBLIC_API_MOCK=1` en el entorno de la terminal o en el `.env` raíz y arranca solo la Web App. El aviso «Datos de demostración» identifica los fixtures. Reinicia Next tras cambiar de modo.
5. Para **MCP**, registra el servidor de [.mcp.json](.mcp.json) con la raíz del repo como directorio de trabajo. Verifica la conexión llamando a `list_businesses`. [Configuración y herramientas](docs/mcp-tools.md).
6. Para la **Extensión del navegador (Chrome/Edge)** (ID fijo `boaceooedcmicgcmfklgcomgafdhddbc`):
   1. Ejecuta `pnpm extension:release` en la raíz del repositorio.
   2. Abre `chrome://extensions` o `edge://extensions`.
   3. Activa **Modo de desarrollador**.
   4. Pulsa **Cargar descomprimida** y elige `<repo>/extension/marketing-os`.

   Para actualizarla tras cambios, vuelve a ejecutar `pnpm extension:release` y pulsa **Recargar** en la ficha de la extensión. [Guía completa de la extensión](docs/browser-extension.md).
7. Para **Deska**, abre **Marketplace → Yours → My panels → Create a panel → Load a folder** y elige `apps/deska-panel`. Usa un agente con acceso a las Panel Actions para cargar el snapshot y tramitar decisiones. [Protocolo del panel](apps/deska-panel/README.md).

## Demo de Pizzeria Fuoco Lento

El negocio es ficticio, la interfaz está en español y las tomas de cocina y los subtítulos están en italiano. El E2E real requiere el lote 0112 autorizado, que se indica con `MOS_DEMO_FOOTAGE`. Crea inventario y derivados, monta una vista previa, registra una corrección del gancho, conserva una regla aprendida y elige la segunda versión, que pasa a estar en uso cuando su máster en alta calidad supera la QA.

```bash
pnpm exec tsx scripts/e2e-demo.ts final
```

En un espacio nuevo, `pnpm exec tsx scripts/seed-demo.ts "<ruta-absoluta-al-lote-0112>" --use-preview` prepara el negocio y llega hasta elegir la segunda versión, que queda preparando su alta calidad. El [guion de cinco minutos](docs/demo-runbook.md) indica qué preparar antes y qué enseñar en cada interfaz.

## Paquetes

| Paquete | Responsabilidad |
| --- | --- |
| [`@mos/schemas`](packages/schemas/README.md) | Contratos Zod, IDs, estados, rutas y mensajes compartidos. |
| [`@mos/workspace`](packages/workspace/README.md) | Persistencia local, rutas, versiones y bloqueos. |
| [`@mos/core`](packages/core/README.md) | Inventario, revisiones, reglas, cola local y proyecciones para Deska. |
| [`@mos/mcp`](packages/mcp/README.md) | Herramientas para agentes por stdio. |
| [`@mos/media-engine`](packages/media-engine/README.md) | Proxies, transcripción, render, fotografía y verificación. |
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

Las instrucciones cubren API y Web App en localhost, un panel cargado como carpeta local y sitios Astro exportables. El ZIP de Website Studio se puede desplegar por separado en un alojamiento estático. Colab carece de ejecutor y Modal requiere un proveedor compatible desplegado antes de declararse disponible. El acceso a Epidemic Sound está pendiente tras un HTTP 401. El recorrido admite una opción sin música. El chat conectado requiere MiniMax y las publicaciones preparadas se confirman fuera del producto. [Auditoría](docs/audit-hardening.md) · [Diagnóstico](docs/troubleshooting.md).

El repositorio carece de un archivo de licencia general. Consulta con sus responsables antes de reutilizar o redistribuir el código o los medios.

[Índice de documentación](docs/README.md) · [Contribuir](docs/contributing.md)
