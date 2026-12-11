# Integration contract

Single source of truth for how the pieces fit. Types live in `packages/schemas` (`@mos/schemas`).

## 1. Ownership (who may edit what)

| Area | Folders | Owner |
|---|---|---|
| Contracts, core, workspace store, MCP server, skills, templates, docs | `packages/schemas`, `packages/core`, `packages/workspace`, `packages/mcp`, `skills/`, `templates/`, `docs/`, root files | Orchestrator (Claude) |
| Media engine + local worker + Python adapters | `packages/media-engine`, `workers/local` | Media agent |
| Backend: Supabase, API, sync, storage, CLI | `supabase/`, `apps/api`, `apps/cli`, `packages/sync`, `packages/storage` | Data agent |
| Web App | `apps/web` | Web agent |
| Deska Community Panel | `apps/deska-panel` | Panel agent |

Change requests to someone else's area: `docs/requests/<your-area>.md`.

## 2. IDs and versions

`<prefix>_<26 crockford chars>` from `newId(kind)`: `biz_ ast_ cmp_ cnt_ rev_ job_ dlv_ rul_ pub_ rpt_ ntf_ dev_ org_ web_`.
The SAME id is used in the workspace JSON, Supabase rows and the panel. Versioned entities carry `version`; writes send `expectedVersion`, and a mismatch means conflict (HTTP 409). Never silently overwrite.

## 3. Local workspace layout (source of truth when no account)

```
workspaces/<slug>/
  business.json  brand.json  preferences.json  strategy.md  sources.json  calendar.json
  brand/            logo.png, closing-card.mov, fonts
  music/            licensed tracks (local source)
  inventory/
    assets.json     MediaAsset[]  (originals referenced by absolute path, never copied)
    proxies/        <assetId>.mp4 + <assetId>.jpg (poster)
    contact-sheets/ <assetId>.jpg
    transcripts/    <assetId>.json (Transcript)
  campaigns/<campaignId>/
    campaign.json
    contents/<contentId>/
      content.json
      revisions/<n>/  plan.json  preview.mp4  poster.jpg  storyboard/01..10.jpg  qa.json  final.mp4  render.json
  jobs/<jobId>.json
  reports/<reportId>.md
  website/
```

`packages/workspace` is the only code that reads or writes these files (atomic writes plus version checks). The MCP, CLI and local worker all use it.

## 4. Job lifecycle

`queued → analyzing|processing → review → approved → completed`, plus `failed` (retryable) and `cancelled`. Transitions are in `JOB_TRANSITIONS`. Long operations ALWAYS return `{ jobId, status }` immediately; callers poll `get_job_status` or subscribe through Realtime. Workers claim with a lease (`leaseUntil`) and heartbeat progress. Idempotency key = `type:businessId:<hash of input>`.

## 5. Content review loop (with learned rules)

1. The agent builds an `EditPlan` (it must respect active `preferences.rules`) → `render_preview` job → revision n with `preview.mp4` (720p) + storyboard + QA.
2. The user approves or requests changes from the web, the panel or chat.
3. Changes requested: `feedback` is stored on revision n. If `learnRule`, a `StyleRule` with `source.kind="correction"` is appended to preferences. The agent makes revision n+1. Old revisions are never overwritten.
4. Approve: `approvedRevisionId` is set, then `render_final` renders from ORIGINALS (up to 2160p if the source allows) → verify with ffprobe + guards → `final_ready`.

## 6. Media engine contract

`MediaEngine` interface in `packages/schemas/src/engine.ts`. The engine is a library: it receives absolute paths and returns files and structured results. It never touches Supabase or R2 and never makes creative choices. Agents send only `EditPlan` JSON; the engine builds controlled FFmpeg argv (no shell strings, no arbitrary commands).
Source footage is iPhone HEVC 4K HDR **HLG** (often 60 fps) and HEIC photos, so it must tone-map to SDR BT.709. Encoder order: verified NVENC → QSV/AMF → libx264 (always works).

## 7. Deska panel

The panel uses the `agent` permission, so it has **no network**. The agent pushes a `PanelSnapshot` through Panel Actions. Videos: the agent copies the preview MP4 into `apps/deska-panel/media/` (gitignored), and the panel plays `media/<file>.mp4` from its own package. The panel is loaded locally with "Load a folder". User decisions made in the panel (approve / request changes) are queued in `deska.storage`. The agent reads them with the `get_pending_decisions` action and executes them through the core MCP tools.

## 8. API

Route table `API_ROUTES` in `packages/schemas/src/api.ts`. Hono on port 8787. Auth is a Supabase JWT (web) or a revocable device token (CLI/worker). Files go to a private Supabase Storage bucket (`marketing-os`, 50 MB/file, 1 GB free) through short-lived signed URLs, behind the provider-agnostic `@mos/storage` interface. Files that only exist locally return `{ location: "local" }`, and the UI shows "solo local".

## 9. Demo business

Fictional **Pizzeria Fuoco Lento** (`workspaces/fuoco-lento`, `isExample: true`). Content language: Italian (the footage is spoken in Italian). UI language: Spanish. The footage is real kitchen footage from a source folder authorized by the user.
