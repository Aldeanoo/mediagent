<div align="center">

<h1>Marketing OS</h1>

<p><strong>Your business's real footage, turned into reviewed reels, a content calendar, a website and analytics.</strong></p>

<p>
  <a href="https://github.com/Aldeanoo/mediagent/actions/workflows/ci.yml"><img src="https://github.com/Aldeanoo/mediagent/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="docs/images/readme/badge-node.svg" alt="Node.js 24">
  <img src="docs/images/readme/badge-mcp.svg" alt="MCP over stdio">
  <a href="LICENSE"><img src="docs/images/readme/badge-license-en.svg" alt="Proprietary license"></a>
</p>

<p>
  <a href="README.md"><img src="docs/images/readme/lang-es-off.svg" height="34" alt="Leer en español"></a>
  &nbsp;
  <a href="README.en.md"><img src="docs/images/readme/lang-en-on.svg" height="34" alt="English (current language)"></a>
</p>

<p>
  <a href="#what-you-get">What you get</a> ·
  <a href="#the-flow-in-5-steps">The flow in 5 steps</a> ·
  <a href="#getting-started-real-mode">Getting started</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#user-guide">User guide</a>
</p>

<img src="docs/images/mvp/reel-demo.gif" width="270" alt="Excerpts from the sample reel: the pizza going into the oven, the dough being stretched, the baked pizza and the closing card">

<p><sub>Excerpts from the sample reel: oven, dough and pizza, with no faces or tattoos, although the worker's hands and part of their body are visible (one shot is cropped). This is not the full edit.</sub></p>

</div>

Marketing OS works with what you have already filmed. Every piece has versions: you review each preview, choose the one in use, and that one is rendered in high quality from the originals. Your corrections become reusable business rules.

> [!IMPORTANT]
> Your original files always stay **read-only**.

## What you get

<table>
  <tr>
    <td width="50%" valign="top"><strong>Reviewed vertical reels</strong><br>720p preview, storyboard and quality control before anything is signed off.</td>
    <td width="50%" valign="top"><strong>Photos</strong><br>The batch's photos go into the same inventory as the videos.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Content calendar</strong><br>A confirmed date requires a version in use.</td>
    <td valign="top"><strong>Astro website</strong><br>Static site downloadable as a ZIP, with pieces in use only.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Analytics and reports</strong><br>CSV/XLSX, browser extension, public fallback and Umami.</td>
    <td valign="top"><strong>Rules that learn</strong><br>A saved correction is respected in later edits.</td>
  </tr>
</table>

The same core is used from three places:

| From | What it is |
| --- | --- |
| **Web&nbsp;App** | Interface for the business owner, on mobile and desktop. |
| **Your agent (MCP + CLI)** | You operate the local repo; the CLI links your computer to do the Web App's heavy work. |
| **Deska&nbsp;panel** | You review and decide; the agent carries it out. |

## The flow in 5 steps

[1. Inventory](#1-inventory-with-read-only-originals) → [2. Preview and QA](#2-edit-plan-720p-preview-and-quality-control) → [3. Rules](#3-a-correction-becomes-a-business-rule) → [4. Version in use](#4-use-this-version-and-high-quality-from-the-originals) → [5. Publishing](#5-calendar-astro-website-and-analytics)

The walkthrough uses the sample business **Pizzeria Fuoco Lento**: the pizzeria is fictional and the shots are real, authorised footage.

> [!NOTE]
> The screenshots show the Spanish UI of the Web App in **demo mode** (`NEXT_PUBLIC_API_MOCK=1`): the data is sample data, jobs are simulated and nothing is rendered. For privacy, some thumbnails and the video were replaced with shots without faces or tattoos when they were captured.

### 1. Inventory with read-only originals

You authorise a local folder and Marketing OS inventories videos and photos without modifying them. Derived files (proxies, contact sheets, transcripts) are written to `workspaces/<slug>/`.

| From | How |
| --- | --- |
| **Agent&nbsp;(MCP)** | `add_source_folder`, `import_media`, `prepare_media` and `record_media_analysis`. |
| **Web&nbsp;App** | **Subir contenido** (upload content), from the browser (up to 50 MB per file) or with a path on the linked computer, indexed by the CLI worker. |
| **Deska&nbsp;panel** | You ask to import a folder and the agent handles it. |

![Fuoco Lento inventory: 12 takes, 10 usable and 2 discarded, with the originals marked as local only](docs/images/mvp/01-inventario.webp)

### 2. Edit plan, 720p preview and quality control

An `EditPlan` describes cuts, audio, subtitles and closing card. The engine renders a `720 × 1280` preview, up to 10 storyboard frames and a QA report tied to the file's SHA-256.

| From | How |
| --- | --- |
| **Agent&nbsp;(MCP)** | The agent writes the plan; `create_campaign`, `create_content` and `render_preview`. |
| **Web&nbsp;App** | **Crear campaña** (create campaign) and **Crear pieza** (create piece), which generates a first plan; the linked worker renders it. |
| **Deska&nbsp;panel** | Shows the preview and storyboard the agent sends to it. |

![Storyboard of version v2, in use, and the quality control report of its high-quality file](docs/images/mvp/02-storyboard-qa.webp)

<sub>The v2 in the screenshot is already in use: its QA report belongs to the high-quality file (`1080 × 1920`), not to the `720 × 1280` preview.</sub>

### 3. A correction becomes a business rule

In the example, the correction *«El gancho es lento, empieza con la pizza entrando al horno»* ("The hook is slow, start with the pizza going into the oven") produced v2 and a rule that later edits respect. Saving the rule is optional and checked by default. The screenshot shows a second correction on v2 and, on the right, the two learned rules.

| From | How |
| --- | --- |
| **Agent&nbsp;(MCP)** | `request_changes` saves the correction and the rule; then `render_preview` creates the new version. |
| **Web&nbsp;App** | **Crear otra versión** (create another version). In connected mode, the API prepares the new plan with MiniMax; without MiniMax you can paste a manual plan. |
| **Deska&nbsp;panel** | Saves the request and the agent handles it. |

![Dialog to create another version with the save-as-rule checkbox, and the learned rules](docs/images/mvp/03-correccion-regla.webp)

### 4. "Use this version" and high quality from the originals

You choose any version with a preview and no blocking QA failures. If it has no high-quality file yet, it is rendered at `1080 × 1920` from the originals (`2160 × 3840` if you configure it and the takes allow it); the previous version in use does not change until the render finishes and passes QA. You can also upload an already edited video as a new version.

| From | How |
| --- | --- |
| **Agent&nbsp;(MCP)** | `use_revision` (and `upload_version` for your own video). |
| **Web&nbsp;App** | **Usar esta versión** (use this version); `marketing-os worker` runs the render on your computer. |
| **Deska&nbsp;panel** | Saves your choice and the agent applies it. |

![Version v3 preparing its high-quality file and, once finished, marked as in use](docs/images/mvp/04-usar-version.webp)

### 5. Calendar, Astro website and analytics

A confirmed calendar date requires a version in use, and the website only publishes pieces with a version in use. The Astro site is downloaded as a ZIP so you can host it wherever you like; social media posts are published and confirmed outside the product.

| From | How |
| --- | --- |
| **Agent&nbsp;(MCP)** | `set_calendar`, `generate_website`, `preview_website` and `write_report`. |
| **Web&nbsp;App** | **Calendario** (calendar), **Estudio web** (web studio, built by the linked worker) and **Analíticas** (analytics: CSV/XLSX, browser extension, public fallback and Umami). |
| **Deska&nbsp;panel** | Shows the calendar and the website status. |

![Calendar, web studio and analytics of Fuoco Lento in demo mode](docs/images/mvp/05-calendario-web-analiticas.webp)

## Available interfaces

| Interface | What it is for |
| --- | --- |
| Repo, agent and CLI | MCP server over stdio on the local workspace (41 tools and 7 skills). The `marketing-os` CLI links the computer to the API and runs the remote queue. |
| [Web App](apps/web/README.md) (Spanish) | Onboarding, content, campaigns, review, rules, calendar, web studio and analytics. |
| [Browser extension](docs/browser-extension.md) (Spanish) | Collects social media statistics from your session, with no cookies or OAuth keys. |
| [Deska Community Panel](apps/deska-panel/README.md) (Spanish) | Previews and decisions the agent handles through 15 Panel Actions. |

<details>
<summary><strong>Details of each interface</strong></summary>

- **CLI:** besides linking the computer, it reports its hardware capabilities and syncs the local workspace.
- **Web App:** landing pages per vertical (`/para/<vertical>`), configurable sign-in, 5-step onboarding, content upload and indexing without double upload, side assistant (`Ctrl+J`), search (`Ctrl+K`), rules with images, style references, interactive calendar, and light, dark and custom themes. The public website also has an English version (`/en`).
- **Extension:** MV3 for Chrome/Edge (fixed ID `boaceooedcmicgcmfklgcomgafdhddbc`); collects data from Instagram, TikTok, YouTube and Facebook.
- **Deska panel:** plays packaged previews, accepts content intake by local path and stores decisions.

</details>

## Getting started (real mode)

<details>
<summary><strong>1. Requirements, installation and starting API and Web</strong></summary>

1. Install Node.js 24 and pnpm 12.8.1. To process media, install FFmpeg 9 with FFprobe (`zscale` and `libass`) and Python with `workers/local/python/requirements.txt`. A compatible GPU speeds up encoding and Whisper.
2. From the root, install dependencies and copy the environment template:

   ```powershell
   pnpm install --frozen-lockfile
   if (!(Test-Path .env)) { Copy-Item .env.example .env }
   ```

3. In Supabase, apply the **14 migrations** (`001_schema.sql` to `014_style_references.sql`, including `008_analytics_ingest.sql` and `009_content_intake.sql`), create the private `marketing-os` bucket (50 MB per object on the free plan) and fill in `.env`.
4. Start API and Web in two terminals (`http://localhost:3000` and `http://127.0.0.1:8787`):

   ```bash
   pnpm --filter @mos/api start
   pnpm --filter @mos/web dev
   ```

[Detailed installation guide](docs/guia-de-uso/02-instalacion.md) (Spanish) · [Technical configuration](docs/setup.md) (Spanish) · [Sign-in providers](docs/auth-providers.md) (Spanish) · [Free deployment (Vercel + Worker)](docs/despliegue.md) (Spanish)

</details>

<details>
<summary><strong>2. MCP for your agent</strong></summary>

Register [`.mcp.json`](.mcp.json) with the repo root as the working directory and check it with `list_businesses`. [MCP tools](docs/mcp-tools.md) (Spanish).

</details>

<details>
<summary><strong>3. Browser extension (Chrome/Edge)</strong></summary>

Fixed ID: `boaceooedcmicgcmfklgcomgafdhddbc`.

1. Run `pnpm extension:release` at the repository root.
2. Open `chrome://extensions` or `edge://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose `<repo>/extension/marketing-os`.

To update it after changes, run `pnpm extension:release` again and click **Reload** on the extension's card. [Extension guide](docs/browser-extension.md) (Spanish).

</details>

<details>
<summary><strong>4. Deska panel</strong></summary>

For development, load `apps/deska-panel` directly (**Marketplace → Yours → My panels → Create a panel → Load a folder**), add it to the canvas and allow its MCP. That way each new reel shows up without copying anything.

To share a closed package, run `pnpm panel:release` and load `extension/deska-panel`. Use an agent with access to Panel Actions to load the snapshot and handle decisions. [Panel protocol](apps/deska-panel/README.md) (Spanish).

</details>

## Architecture

The Web App uses the API and Supabase; your agent uses MCP on the local workspace; the CLI joins both sides. [Flows, revisions and synchronisation](docs/architecture.md) (Spanish).

<details>
<summary><strong>Show the diagram</strong></summary>

```mermaid
flowchart LR
  Panel["Deska panel"] <-->|"Panel Actions"| Agent["Agent"]
  Agent <-->|"stdio"| MCP["@mos/mcp"]
  MCP --> Core["@mos/core"]
  Core --> Workspace["@mos/workspace · local JSON"]
  Web["Web App"] --> API["Hono API"]
  Web <-->|"Sessions and changes"| Supabase["Supabase · Auth / Postgres / Realtime"]
  CLI["CLI · @mos/sync"] <-->|"Sync and queue"| API
  CLI --> Worker["@mos/worker-local"]
  CLI --> Workspace
  API --> Supabase
  API --> Storage["@mos/storage · private Supabase Storage"]
  Core --> Media["@mos/media-engine"]
  Worker --> Media
  Media --> FFmpeg["FFmpeg / FFprobe · NVENC or CPU"]
  Media --> Python["Python · faster-whisper and voice QA"]
  Core --> Astro["@mos/website · Astro"]
  Worker --> Astro
  Schema["@mos/schemas · contracts"] -.-> Core
  Schema -.-> API
  Schema -.-> Web
```

</details>

<details>
<summary><strong>Monorepo packages</strong></summary>

| Package | Responsibility |
| --- | --- |
| [`@mos/schemas`](packages/schemas/README.md) (Spanish) | Zod contracts, IDs, states, paths and shared messages. |
| [`@mos/workspace`](packages/workspace/README.md) (Spanish) | Local persistence, paths, versions and locks. |
| [`@mos/core`](packages/core/README.md) (Spanish) | Inventory, revisions, rules, local queue and projections for Deska. |
| [`@mos/mcp`](packages/mcp/README.md) (Spanish) | Tools for agents over stdio. |
| [`@mos/media-engine`](packages/media-engine/README.md) (Spanish) | Proxies, transcription, rendering, photography and QA checks. |
| [`@mos/storage`](packages/storage/README.md) (Spanish) | Keys and signed URLs for private objects. |
| [`@mos/sync`](packages/sync/README.md) (Spanish) | HTTP client, synchronisation and conflict resolution. |
| [`@mos/website`](packages/website/README.md) (Spanish) | Generation and preview of Astro sites. |
| `@mos/analytics` | CSV/XLSX reading, ingestion, metric aggregation and connection with Umami and YouTube. |
| [`@mos/web`](apps/web/README.md) (Spanish) | Next.js interface for onboarding, review and business management. |
| [`@mos/api`](apps/api/README.md) (Spanish) | HTTP, authentication, persistence, MiniMax assistant, analytics ingestion and device queue. |
| [`@mos/cli`](apps/cli/README.md) (Spanish) | Device linking with hardware detection, synchronisation and job execution. |
| [`@mos/browser-extension`](docs/browser-extension.md) (Spanish) | MV3 extension for Chrome/Edge that shares contracts with `@mos/schemas`. |
| [`@mos/worker-local`](workers/local/README.md) (Spanish) | Local execution and Python adapter. |
| [`@mos/scripts`](scripts/README.md) (Spanish) | Seeds and E2E walkthroughs. |

</details>

## User guide

Start with the **[user guide index](docs/guia-de-uso/00-indice.md)** (Spanish) or jump to the topic you need.

| Topic | Guides (Spanish) |
| --- | --- |
| **Start** | [01. What Marketing OS is](docs/guia-de-uso/01-que-es.md) · [02. Installation, `.env` and Supabase](docs/guia-de-uso/02-instalacion.md) · [03. Your first business](docs/guia-de-uso/03-primer-negocio.md) |
| **Production** | [04. Footage and source folders](docs/guia-de-uso/04-material.md) · [05. Reels, revisions and QA](docs/guia-de-uso/05-reels.md) · [06. Business rules](docs/guia-de-uso/06-reglas-de-negocio.md) · [07. Calendar](docs/guia-de-uso/07-calendario.md) · [15. Style references](docs/guia-de-uso/15-referencias-de-estilo.md) |
| **Web and metrics** | [08. Web studio (Astro and Umami)](docs/guia-de-uso/08-estudio-web.md) · [09. Analytics and Chrome/Edge extension](docs/guia-de-uso/09-analiticas.md) |
| **Agents and settings** | [10. Assistant (`Ctrl+J`)](docs/guia-de-uso/10-asistente.md) · [11. Deska, MCP and skills](docs/guia-de-uso/11-deska.md) · [12. Settings and themes](docs/guia-de-uso/12-configuracion-y-temas.md) |
| **Help** | [13. Troubleshooting](docs/guia-de-uso/13-solucion-de-problemas.md) · [14. Security and privacy](docs/guia-de-uso/14-seguridad-y-privacidad.md) |

## Status and license

**What the instructions cover:** API and Web App on localhost and their [free deployment on Vercel](docs/despliegue.md) (Spanish) with the worker on your PC, the Deska panel loaded as a local folder, and Astro sites exportable as ZIP to host separately.

**Current limits:**

- As an API compute target, Colab has no executor and Modal requires a compatible deployed provider before being reported as available. Separately, there is a [Colab notebook](deploy/colab/marketing-os-worker.ipynb) (Spanish) that runs the CLI worker as a fallback.
- Epidemic Sound access is pending after an HTTP 401; the flow accepts local tracks or no music.
- The connected chat requires MiniMax.
- Posts are confirmed outside the product.

[Audit](docs/audit-hardening.md) (Spanish) · [Troubleshooting](docs/guia-de-uso/13-solucion-de-problemas.md) (Spanish)

**Proprietary — All rights reserved.** This code, its documentation and its media are not open source. Only a limited evaluation permission is granted to the judges, mentors and organisers of Deskathon 2026; any other use, copy, modification or redistribution requires prior written authorisation. See [LICENSE](LICENSE).

---

<div align="center">

[User guide](docs/guia-de-uso/00-indice.md) (Spanish) · [Documentation index](docs/README.md) (Spanish) · [Contributing](docs/contributing.md) (Spanish) · [Español](README.md)

</div>
