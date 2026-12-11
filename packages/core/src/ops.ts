import { readdir, stat } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import {
  EditPlan,
  MediaAnalysis,
  newId,
  type Business,
  type ContentItem,
  type Job,
  type MediaAsset,
  type Revision,
  type StyleRule,
} from "@mos/schemas";
import { Workspace, WorkspaceError, nowIso } from "@mos/workspace";
import { getEngine } from "./engine.ts";

export const MEDIA_EXTENSIONS = new Set([".mov", ".mp4", ".m4v", ".heic", ".heif", ".jpg", ".jpeg", ".png", ".webp"]);

/** Lists importable files in an authorized folder (no reading of contents). */
export async function scanFolder(folder: string, opts: { recursive?: boolean; include?: string[] } = {}): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (opts.recursive) await walk(p);
      } else if (MEDIA_EXTENSIONS.has(extname(e.name).toLowerCase())) {
        if (!opts.include || opts.include.some((n) => n.toLowerCase() === e.name.toLowerCase())) out.push(p);
      }
    }
  };
  await walk(resolve(folder));
  return out.sort();
}

/** Registers files from an authorized folder: hash + probe only, originals untouched. */
export async function importFiles(ws: Workspace, files: string[], onProgress?: (p: number, label?: string) => void): Promise<{ imported: MediaAsset[]; skipped: { path: string; reason: string }[] }> {
  const engine = await getEngine();
  const business = await ws.business();
  const imported: MediaAsset[] = [];
  const skipped: { path: string; reason: string }[] = [];
  const existing = new Map((await ws.assets()).map((a) => [a.sha256, a]));
  for (const [i, path] of files.entries()) {
    onProgress?.(i / files.length, `Analizando ${path.split(/[\\/]/).pop()}`);
    if (!(await ws.isAuthorizedSourcePath(path))) {
      skipped.push({ path, reason: "not inside an authorized source folder" });
      continue;
    }
    const st = await stat(path);
    if (st.size < 1024) {
      skipped.push({ path, reason: "file too small / unreadable" });
      continue;
    }
    try {
      const pr = await engine.probe(path);
      const prev = existing.get(pr.sha256);
      const asset: MediaAsset = {
        id: prev?.id ?? newId("asset"),
        businessId: business.id,
        sha256: pr.sha256,
        kind: pr.kind,
        fileName: path.split(/[\\/]/).pop()!,
        sizeBytes: pr.sizeBytes,
        originalPath: path,
        location: "local",
        probe: pr.probe,
        derived: prev?.derived ?? {},
        analysis: prev?.analysis,
        importedAt: prev?.importedAt ?? nowIso(),
      };
      imported.push(asset);
    } catch (e) {
      skipped.push({ path, reason: (e as Error).message });
    }
  }
  // pair Live Photos (HEIC ↔ MOV) by Apple content identifier
  const byContentId = new Map<string, MediaAsset[]>();
  for (const a of [...existing.values(), ...imported]) {
    const cid = a.probe.appleContentId;
    if (cid) byContentId.set(cid, [...(byContentId.get(cid) ?? []), a]);
  }
  for (const a of imported) {
    const group = a.probe.appleContentId ? byContentId.get(a.probe.appleContentId) ?? [] : [];
    const partner = group.find((g) => g.id !== a.id && g.kind !== a.kind);
    if (partner) {
      a.pairedAssetId = partner.id;
      if (a.kind === "video") a.kind = "live-photo-motion";
    }
  }
  await ws.upsertAssets(imported);
  onProgress?.(1, "Importación completada");
  return { imported, skipped };
}

export async function recordAnalysis(ws: Workspace, assetId: string, analysis: Omit<MediaAnalysis, "at" | "by"> & { by?: "agent" | "api" }): Promise<MediaAsset> {
  const parsed = MediaAnalysis.parse({ ...analysis, by: analysis.by ?? "agent", at: nowIso() });
  return ws.updateAsset(assetId, (a) => ({ ...a, analysis: parsed }));
}

export interface InventorySummary {
  total: number;
  videos: number;
  photos: number;
  livePhotoMotion: number;
  analyzed: number;
  withProxy: number;
  withContactSheet: number;
  transcribed: number;
  totalVideoMinutes: number;
  hdr: number;
}

export async function inventorySummary(ws: Workspace): Promise<InventorySummary> {
  const assets = await ws.assets();
  const videos = assets.filter((a) => a.kind === "video");
  return {
    total: assets.length,
    videos: videos.length,
    photos: assets.filter((a) => a.kind === "photo").length,
    livePhotoMotion: assets.filter((a) => a.kind === "live-photo-motion").length,
    analyzed: assets.filter((a) => a.analysis).length,
    withProxy: assets.filter((a) => a.derived.proxyPath).length,
    withContactSheet: assets.filter((a) => a.derived.contactSheetPath).length,
    transcribed: assets.filter((a) => a.derived.transcriptPath).length,
    totalVideoMinutes: Math.round((videos.reduce((s, a) => s + (a.probe.durationSec ?? 0), 0) / 60) * 10) / 10,
    hdr: assets.filter((a) => a.probe.hdr).length,
  };
}

/**
 * Validate an edit plan against business rules + real files, create revision n+1
 * and queue its preview render. Returns the revision and job.
 */
export async function proposeRevision(ws: Workspace, contentId: string, planInput: unknown): Promise<{ revision: Revision; job: Job }> {
  const content = await ws.content(contentId);
  if (content.status === "approved" || content.status === "final_ready") {
    throw new WorkspaceError("invalid", `content ${contentId} is already approved; create a new content to change it`);
  }
  const plan = EditPlan.parse(planInput);
  const assets = new Set((await ws.assets()).map((a) => a.id));
  const missing = plan.clips.filter((c) => !assets.has(c.assetId)).map((c) => c.assetId);
  if (missing.length) throw new WorkspaceError("invalid", `unknown assets in plan: ${[...new Set(missing)].join(", ")}`);
  const rules = await ws.activeRules("video");
  const unknownRules = plan.rulesApplied.filter((r) => !rules.some((x) => x.id === r));
  if (unknownRules.length) throw new WorkspaceError("invalid", `rulesApplied references inactive/unknown rules: ${unknownRules.join(", ")}`);
  const { revision } = await ws.createRevision(contentId, { editPlan: plan });
  await ws.setContentStatus(contentId, "rendering");
  const { job } = await ws.createJob({ type: "render_preview", input: { contentId, revisionId: revision.id }, idempotencyKey: `render_preview:${revision.id}` });
  return { revision, job };
}

/** Q21 — feedback on a revision; optionally becomes a persistent business rule. */
export async function requestChanges(
  ws: Workspace,
  input: { contentId: string; revisionId: string; feedback: string; learnRule?: boolean; ruleText?: string; ruleScope?: StyleRule["scope"] },
): Promise<{ content: ContentItem; rule?: StyleRule }> {
  const rev = await ws.revision(input.contentId, input.revisionId);
  let rule: StyleRule | undefined;
  if (input.learnRule !== false) {
    rule = await ws.addRule({
      text: input.ruleText ?? input.feedback,
      scope: input.ruleScope ?? "video",
      source: { kind: "correction", contentId: input.contentId, revisionId: rev.id, feedback: input.feedback },
    });
  }
  await ws.updateRevision(input.contentId, rev.id, (r) => ({ ...r, feedback: input.feedback, learnedRuleIds: rule ? [...r.learnedRuleIds, rule.id] : r.learnedRuleIds }));
  const content = await ws.setContentStatus(input.contentId, "changes_requested");
  return { content, rule };
}

export async function approveRevision(ws: Workspace, contentId: string, revisionId: string): Promise<ContentItem> {
  const rev = await ws.revision(contentId, revisionId);
  if (!rev.preview) throw new WorkspaceError("invalid", `revision ${rev.number} has no rendered preview yet`);
  return ws.updateContent(contentId, (c) => ({ ...c, approvedRevisionId: rev.id, status: "approved" }));
}

export async function queueFinalRender(ws: Workspace, contentId: string): Promise<Job> {
  const c = await ws.content(contentId);
  if (!c.approvedRevisionId) throw new WorkspaceError("invalid", "approve a revision before rendering the final version");
  const { job } = await ws.createJob({ type: "render_final", input: { contentId, revisionId: c.approvedRevisionId }, idempotencyKey: `render_final:${c.approvedRevisionId}` });
  return job;
}

export function businessContextMarkdown(b: Business, rules: StyleRule[]): string {
  const lines = [`# ${b.name}${b.isExample ? " (ejemplo)" : ""}`, b.sector && `Sector: ${b.sector}`, b.offering && `Ofrece: ${b.offering}`, b.audience && `Público: ${b.audience}`, `Idioma del contenido: ${b.languages.content}`, b.goals.length ? `Objetivos: ${b.goals.join("; ")}` : null, b.pending.length ? `Pendiente: ${b.pending.join(", ")}` : null];
  if (rules.length) lines.push("", "## Reglas activas", ...rules.map((r) => `- [${r.id}] (${r.scope}) ${r.text}`));
  return lines.filter(Boolean).join("\n");
}
