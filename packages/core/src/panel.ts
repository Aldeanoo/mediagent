import { copyFile, mkdir, readdir, stat, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { PanelSnapshot, PanelSnapshotInput, type PanelContentCard } from "@mos/schemas";
import { Workspace } from "@mos/workspace";
import { inventorySummary } from "./ops.ts";

/** Root of the Deska panel package that the user loaded with "Load a folder". */
export function panelDir(): string {
  return resolve(process.env.MOS_PANEL_DIR ?? join(process.cwd(), "apps", "deska-panel"));
}

/** Panel package limit is 20 MB incl. media: keep the newest few previews only. */
const MAX_MEDIA_FILES = Number(process.env.MOS_PANEL_MAX_MEDIA ?? 3);

/** Copy a workspace file into the panel's media/ folder; returns the package-relative path. */
async function publishToPanel(ws: Workspace, workspaceRelPath: string, name: string): Promise<string> {
  const dir = join(panelDir(), "media");
  await mkdir(dir, { recursive: true });
  const target = join(dir, name);
  const src = join(ws.dir, workspaceRelPath);
  const [s, t] = await Promise.all([stat(src), stat(target).catch(() => null)]);
  if (!t || t.size !== s.size) await copyFile(src, target);
  return `media/${name}`;
}

/** Keep only the newest videos in media/ so the panel package stays small. */
async function rotatePanelMedia(keep: Set<string>) {
  const dir = join(panelDir(), "media");
  const files = await readdir(dir).catch(() => [] as string[]);
  const vids = await Promise.all(files.filter((f) => f.endsWith(".mp4")).map(async (f) => ({ f, m: (await stat(join(dir, f))).mtimeMs })));
  vids.sort((a, b) => b.m - a.m);
  for (const [i, v] of vids.entries()) if (i >= MAX_MEDIA_FILES && !keep.has(`media/${v.f}`)) await unlink(join(dir, v.f)).catch(() => undefined);
}

/**
 * Build the compact snapshot the agent sends to the panel (`set_snapshot` action),
 * copying preview videos, posters and storyboards into the panel package.
 */
export async function buildPanelSnapshot(ws: Workspace, opts: { publishMedia?: boolean; focusContentId?: string } = {}): Promise<PanelSnapshot> {
  const [business, prefs, contents, jobs, cal, inv] = await Promise.all([ws.business(), ws.preferences(), ws.contents(), ws.jobs(), ws.calendar(), inventorySummary(ws)]);
  const cards: PanelContentCard[] = [];
  const keep = new Set<string>();
  const recent = contents.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 50);
  for (const c of recent) {
    const revs = await ws.revisions(c.id);
    const rev = revs.find((r) => r.id === c.currentRevisionId) ?? revs.at(-1);
    const card: PanelContentCard = {
      contentId: c.id,
      title: c.title.slice(0, 120),
      status: c.status,
      revision: rev?.number ?? 0,
      storyboardFiles: [],
      caption: c.copy.caption ? c.copy.caption.slice(0, 2000) : undefined,
      qaSummary: rev?.preview?.qa ? `${rev.preview.qa.passed ? "QA superado" : "QA con avisos"} · ${rev.preview.qa.checks.filter((x) => x.passed).length}/${rev.preview.qa.checks.length} comprobaciones`.slice(0, 500) : undefined,
      updatedAt: c.updatedAt,
    };
    const publish = opts.publishMedia !== false && rev && (opts.focusContentId ? opts.focusContentId === c.id : cards.length < MAX_MEDIA_FILES);
    if (publish && rev) {
      const video = rev.final?.path ?? rev.preview?.path;
      if (video) card.videoFile = await publishToPanel(ws, video, `${c.id}-r${rev.number}${rev.final ? "-final" : ""}.mp4`);
      if (rev.posterPath) card.posterFile = await publishToPanel(ws, rev.posterPath, `${c.id}-r${rev.number}-poster.jpg`);
      for (const [i, sb] of rev.storyboardPaths.entries()) card.storyboardFiles.push(await publishToPanel(ws, sb, `${c.id}-r${rev.number}-sb${String(i + 1).padStart(2, "0")}.jpg`));
      if (card.videoFile) keep.add(card.videoFile);
    }
    cards.push(card);
  }
  if (opts.publishMedia !== false) await rotatePanelMedia(keep);
  return PanelSnapshot.parse({
    business: { id: business.id, name: business.name.slice(0, 80), isExample: business.isExample },
    inventory: { videos: inv.videos, photos: inv.photos, analyzed: inv.analyzed, totalMinutes: inv.totalVideoMinutes },
    contents: cards,
    jobs: jobs
      .filter((j) => !["completed", "cancelled"].includes(j.status) || Date.now() - Date.parse(j.updatedAt) < 10 * 60_000)
      .slice(-30)
      .map((j) => ({ jobId: j.id, type: j.type, status: j.status, progress: j.progress, label: (j.progressLabel ?? j.error?.message)?.slice(0, 200) })),
    rules: prefs.rules.filter((r) => r.active).slice(-50).map((r) => ({ id: r.id, text: r.text.slice(0, 300), source: r.source.kind })),
    calendar: cal.entries.slice(0, 60).map((e) => ({ date: e.date, contentId: e.contentId, platform: e.platform, status: e.status })),
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Split a snapshot for the Deska actions: `set_snapshot` gets the transport shape, then
 * each card that has storyboard frames is sent again with `upsert_content`.
 */
export function toPanelTransport(snapshot: PanelSnapshot): { setSnapshot: PanelSnapshotInput; upsertContents: PanelContentCard[] } {
  return {
    setSnapshot: PanelSnapshotInput.parse({ ...snapshot, contents: snapshot.contents.map(({ storyboardFiles: _sb, ...c }) => c) }),
    upsertContents: snapshot.contents.filter((c) => c.storyboardFiles.length > 0),
  };
}
