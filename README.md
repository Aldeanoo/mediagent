# Marketing OS

[![CI](https://github.com/Aldeanoo/mediagent/actions/workflows/ci.yml/badge.svg)](https://github.com/Aldeanoo/mediagent/actions/workflows/ci.yml)

**ES ·** Marketing OS convierte las grabaciones reales de tu negocio en reels verticales revisados, fotografías, calendarios editoriales, sitios web en Astro e informes de analíticas. Cada pieza tiene versiones; revisas cada vista previa y eliges cuál está en uso, que se prepara en alta calidad desde los originales. También puedes subir un vídeo ya editado como versión nueva. Tus correcciones se convierten en reglas reutilizables y tus archivos originales permanecen siempre en solo lectura. Funciona desde la **Web App**, por **MCP + CLI** con tu agente y desde un **Community Panel de Deska**.

**EN ·** Marketing OS turns real business footage into reviewed vertical reels, photos, content calendars, static Astro websites, and analytics reports. Each piece has versions; you review every preview and choose the one in use, which is rendered in high quality from the originals. You can also upload an already edited video as a new version. Corrections become reusable business rules, and source footage always stays read-only. Use it from the **Web App**, via **MCP + CLI** with your agent, or from a **Deska Community Panel**. *(Full usage documentation in Spanish: [docs/guia-de-uso/00-indice.md](docs/guia-de-uso/00-indice.md).)*

---

## El flujo principal, paso a paso

El recorrido usa el negocio de ejemplo **Pizzeria Fuoco Lento**: la pizzería es ficticia y las tomas son material real autorizado. El mismo núcleo se maneja desde tu agente (MCP), la Web App y el panel de Deska; la CLI enlaza tu equipo para hacer el trabajo pesado de la Web App.

<p align="center">
  <img src="docs/images/mvp/reel-demo.gif" width="300" alt="Fragmentos del reel de ejemplo: la pizza entra al horno, el estirado de la masa, la pizza horneada y la tarjeta de cierre">
</p>

*Fragmentos del reel de ejemplo: horno, masa y pizza, sin caras ni tatuajes, aunque se ven manos y parte del cuerpo de quien trabaja (un plano está recortado). No es el montaje completo.*

Las capturas son de la Web App en **modo demostración** (`NEXT_PUBLIC_API_MOCK=1`): los datos son de ejemplo, los trabajos se simulan y no se renderiza nada. Por privacidad, algunas miniaturas y el vídeo se sustituyeron por tomas sin caras ni tatuajes al capturarlas.

### 1. Inventario con los originales en solo lectura

Autorizas una carpeta local y Marketing OS inventaría vídeos y fotos sin modificarlos. Los derivados (proxies, hojas de contacto, transcripciones) se escriben en `workspaces/<slug>/`.

- **Agente (MCP):** `add_source_folder`, `import_media`, `prepare_media` y `record_media_analysis`.
- **Web App:** **Subir contenido**, desde el navegador (hasta 50 MB por archivo) o con una ruta del equipo enlazado, que indexa el worker de la CLI.
- **Panel de Deska:** pides importar una carpeta y el agente la tramita.

![Inventario de Fuoco Lento: 12 tomas, 10 usables y 2 descartes, con los originales marcados como solo local](docs/images/mvp/01-inventario.webp)

### 2. Plan de edición, vista previa 720p y control de calidad

Un `EditPlan` describe cortes, audio, subtítulos y cierre. El motor renderiza una vista previa de `720 × 1280`, hasta 10 fotogramas de storyboard y un informe QA ligado al SHA-256 del archivo.

- **Agente (MCP):** el agente escribe el plan; `create_content` y `render_preview`.
- **Web App:** **Crear pieza** genera un primer plan y el worker enlazado lo renderiza.
- **Panel de Deska:** muestra la vista previa y el storyboard que el agente le envía.

![Storyboard de la versión v2, en uso, y el informe de control de calidad de su archivo en alta calidad](docs/images/mvp/02-storyboard-qa.webp)

*La v2 de la captura ya está en uso: su informe QA corresponde al archivo en alta calidad (`1080 × 1920`), no a la vista previa de `720 × 1280`.*

### 3. Una corrección se convierte en regla del negocio

En el ejemplo, la corrección *«El gancho es lento, empieza con la pizza entrando al horno»* produjo la v2 y una regla que las ediciones siguientes respetan. Guardar la regla es opcional y viene marcado. La captura muestra una segunda corrección sobre la v2 y, a la derecha, las dos reglas aprendidas.

- **Agente (MCP):** `request_changes` guarda la corrección y la regla; después `render_preview` crea la versión nueva.
- **Web App:** **Crear otra versión**. En modo conectado, la API prepara el plan nuevo con MiniMax; sin MiniMax puedes pegar un plan manual.
- **Panel de Deska:** guarda la petición y el agente la tramita.

![Diálogo para crear otra versión con la casilla de guardar como regla, y las reglas aprendidas](docs/images/mvp/03-correccion-regla.webp)

### 4. «Usar esta versión» y alta calidad desde los originales

Eliges cualquier versión con vista previa y QA sin fallos bloqueantes. Si aún no tiene alta calidad, se renderiza en `1080 × 1920` desde los originales (`2160 × 3840` si lo configuras y las tomas lo permiten); la versión en uso anterior no cambia hasta que termina y supera la QA. También puedes subir un vídeo ya editado como versión nueva.

- **Agente (MCP):** `use_revision` (y `upload_version` para un vídeo propio).
- **Web App:** **Usar esta versión**; el render lo ejecuta `marketing-os worker` en tu equipo.
- **Panel de Deska:** guarda tu elección y el agente la aplica.

![La versión v3 preparando su alta calidad y, al terminar, marcada como en uso](docs/images/mvp/04-usar-version.webp)

### 5. Calendario, web en Astro y analíticas

Una fecha confirmada del calendario exige una versión en uso, y la web solo publica piezas con versión en uso. El sitio Astro se descarga como ZIP para alojarlo donde quieras; las publicaciones en redes se hacen y confirman fuera del producto.

- **Agente (MCP):** `set_calendar`, `generate_website`, `preview_website` y `write_report`.
- **Web App:** **Calendario**, **Estudio web** (compila el worker enlazado) y **Analíticas** (CSV/XLSX, extensión de navegador, respaldo público y Umami).
- **Panel de Deska:** muestra el calendario y el estado de la web.

![Calendario, Estudio web y Analíticas de Fuoco Lento en modo demostración](docs/images/mvp/05-calendario-web-analiticas.webp)

## Guía de uso completa

Empieza por el **[Índice de la guía de uso](docs/guia-de-uso/00-indice.md)** o salta directamente al tema que necesites:

- **Empezar:** [01. Qué es Marketing OS](docs/guia-de-uso/01-que-es.md) · [02. Instalación, `.env` y Supabase](docs/guia-de-uso/02-instalacion.md) · [03. Tu primer negocio](docs/guia-de-uso/03-primer-negocio.md)
- **Producción:** [04. Material y carpetas fuente](docs/guia-de-uso/04-material.md) · [05. Reels, revisiones y QA](docs/guia-de-uso/05-reels.md) · [06. Reglas del negocio](docs/guia-de-uso/06-reglas-de-negocio.md) · [07. Calendario](docs/guia-de-uso/07-calendario.md) · [15. Referencias de estilo](docs/guia-de-uso/15-referencias-de-estilo.md)
- **Web y métricas:** [08. Estudio web (Astro y Umami)](docs/guia-de-uso/08-estudio-web.md) · [09. Analíticas y extensión Chrome/Edge](docs/guia-de-uso/09-analiticas.md)
- **Agentes y ajuste:** [10. Asistente (`Ctrl+J`)](docs/guia-de-uso/10-asistente.md) · [11. Deska, MCP y skills](docs/guia-de-uso/11-deska.md) · [12. Configuración y temas](docs/guia-de-uso/12-configuracion-y-temas.md)
- **Ayuda:** [13. Solución de problemas](docs/guia-de-uso/13-solucion-de-problemas.md) · [14. Seguridad y privacidad](docs/guia-de-uso/14-seguridad-y-privacidad.md)

## Interfaces disponibles

| Interfaz | Para qué sirve |
| --- | --- |
| Repo, agente y CLI | El servidor MCP trabaja por stdio sobre el espacio local (41 herramientas y 7 skills). La CLI (`marketing-os`) enlaza el equipo con la API, reporta sus capacidades de hardware, sincroniza y ejecuta la cola remota. |
| [Web App](apps/web/README.md) | Landings por vertical (`/para/<vertical>`), acceso configurable, onboarding en 5 pasos, subida e indexación de contenido sin doble subida, revisión, asistente lateral (`Ctrl+J`), búsqueda (`Ctrl+K`), reglas con imágenes, referencias de estilo, calendario interactivo, estudio web, analíticas y temas claro/oscuro/personalizado. La web pública también tiene versión en inglés (`/en`). |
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

3. En Supabase, aplica las **14 migraciones** (`001_schema.sql` a `014_style_references.sql`, incluidas `008_analytics_ingest.sql` y `009_content_intake.sql`), crea el bucket privado `marketing-os` (50 MB por objeto en el plan gratuito) y rellena `.env`. Arranca API y Web en dos terminales (`http://localhost:3000` y `http://127.0.0.1:8787`):

   ```bash
   pnpm --filter @mos/api start
   pnpm --filter @mos/web dev
   ```

   [Guía detallada de instalación](docs/guia-de-uso/02-instalacion.md) · [Configuración técnica](docs/setup.md) · [Proveedores de acceso](docs/auth-providers.md) · [Despliegue gratuito (Vercel + Worker)](docs/despliegue.md).

4. Para **MCP**, registra [`.mcp.json`](.mcp.json) con la raíz del repo como directorio de trabajo y comprueba con `list_businesses`. [Herramientas MCP](docs/mcp-tools.md).
5. Para la **Extensión del navegador (Chrome/Edge)** (ID fijo `boaceooedcmicgcmfklgcomgafdhddbc`):
   1. Ejecuta `pnpm extension:release` en la raíz del repositorio.
   2. Abre `chrome://extensions` o `edge://extensions` y activa **Modo de desarrollador**.
   3. Pulsa **Cargar descomprimida** y elige `<repo>/extension/marketing-os`.

   Para actualizarla tras cambios, vuelve a ejecutar `pnpm extension:release` y pulsa **Recargar** en la ficha de la extensión. [Guía de la extensión](docs/browser-extension.md).
6. Para **Deska** en desarrollo, carga directamente `apps/deska-panel` (**Marketplace → Yours → My panels → Create a panel → Load a folder**), añádelo al canvas y permite su MCP. Así cada reel nuevo aparece sin copiar nada. Para compartir un paquete cerrado, ejecuta `pnpm panel:release` y carga `extension/deska-panel`. Usa un agente con acceso a las Panel Actions para cargar el snapshot y tramitar decisiones. [Protocolo del panel](apps/deska-panel/README.md).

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
| `@mos/analytics` | Lectura de CSV/XLSX, ingesta, agregación de métricas y conexión con Umami y YouTube. |
| [`@mos/web`](apps/web/README.md) | Interfaz Next.js para onboarding, revisión y gestión del negocio. |
| [`@mos/api`](apps/api/README.md) | HTTP, autenticación, persistencia, asistente MiniMax, ingesta analítica y cola de dispositivos. |
| [`@mos/cli`](apps/cli/README.md) | Enlace del dispositivo con detección de hardware, sincronización y ejecución de trabajos. |
| [`@mos/browser-extension`](docs/browser-extension.md) | Extensión MV3 para Chrome/Edge que comparte contratos con `@mos/schemas`. |
| [`@mos/worker-local`](workers/local/README.md) | Adaptador de ejecución local y Python. |
| [`@mos/scripts`](scripts/README.md) | Seeds y recorridos E2E. |

## Estado y licencia

Las instrucciones cubren API y Web App en localhost y su [despliegue gratuito en Vercel](docs/despliegue.md) con el worker en tu PC, el panel de Deska cargado como carpeta local y sitios Astro exportables en ZIP para alojarlos por separado. Como destino de cómputo de la API, Colab no tiene ejecutor y Modal requiere un proveedor compatible desplegado antes de declararse disponible; aparte, hay un [cuaderno de Colab](deploy/colab/marketing-os-worker.ipynb) que ejecuta el worker de la CLI como respaldo. El acceso a Epidemic Sound está pendiente tras un HTTP 401 (el recorrido admite pistas locales o sin música). El chat conectado requiere MiniMax y las publicaciones se confirman fuera del producto. [Auditoría](docs/audit-hardening.md) · [Solución de problemas](docs/guia-de-uso/13-solucion-de-problemas.md).

**Propietario — Todos los derechos reservados.** Este código, su documentación y sus medios no son de código abierto. Se concede únicamente un permiso limitado de evaluación para el jurado y la organización del Deskathon 2026; cualquier otro uso, copia, modificación o redistribución requiere autorización previa por escrito. Consulta [LICENSE](LICENSE).

[Guía de uso](docs/guia-de-uso/00-indice.md) · [Índice de documentación](docs/README.md) · [Contribuir](docs/contributing.md)
