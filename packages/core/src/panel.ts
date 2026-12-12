import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";
import {
  PanelSnapshot, PanelSnapshotInput, PanelStyleSummary, PanelWebsiteState, isJobActive, isUploadedVersion, pendingUseState, planBase, uploadNotices, verifiedRender,
  type PanelContentCard, type StyleProfile,
} from "@mos/schemas";
import { Workspace, withLock } from "@mos/workspace";
import { listStyleReferences } from "./style-references.ts";
import { inventorySummary } from "./ops.ts";

/** Root of the Deska panel package that the user loaded with "Load a folder". */
export function panelDir(): string {
  return resolve(process.env.MOS_PANEL_DIR ?? join(process.cwd(), "apps", "deska-panel"));
}

const PACKAGE_LIMIT = 20_000_000;
const MEDIA_LIMIT = 18_000_000;
const RESPONSE_LIMIT = 64_000;
const WEBSITE_POSTER_LIMIT = 250_000;
const RULE_ATTACHMENTS_BUDGET = 2_000_000;
const managedName = /^(cnt_[0-9A-HJKMNP-TV-Z]{26}-r\d+(?:-final)?)(?:\.mp4|-(?:poster|sb\d{2})\.jpg)$/i;
const websitePosterName = /^website-job_[0-9A-HJKMNP-TV-Z]{26}\.jpg$/i;
const ruleAttachmentName = /^rule-att_[0-9A-HJKMNP-TV-Z]{26}\.(?:jpg|jpeg|png|webp)$/i;

export interface PanelRuleAttachment {
  id: string;
  ruleId: string;
  kind: "do" | "dont" | "reference";
  file: string;
  caption?: string;
}

export interface PanelRulesPayload {
  businessId: string;
  rules: Array<{ id: string; text: string; source: string; active?: boolean }>;
  attachments: PanelRuleAttachment[];
}

type PanelFile = { name: string; source: string; bytes: number };
type PanelMedia = { card: PanelContentCard; files: PanelFile[] };

function mediaCountLimit() {
  const count = Number(process.env.MOS_PANEL_MAX_MEDIA ?? 3);
  return Number.isInteger(count) && count > 0 ? Math.min(count, 14) : 3;
}

async function mediaFile(source: string, name: string): Promise<PanelFile[]> {
  const info = await stat(source).catch(() => null);
  return info?.isFile() ? [{ source, name, bytes: info.size }] : [];
}

async function publishPanelMedia(candidates: PanelMedia[]) {
  const root = panelDir();
  await withLock(`panel:${root}`, async () => {
    const dir = join(root, "media");
    await mkdir(dir, { recursive: true });
    const archive = new Map<string, { names: string[]; bytes: number; latest: number }>();
    let unmanagedBytes = 0;
    for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      const info = await stat(path);
      if (relative(root, entry.parentPath) === "media" && (websitePosterName.test(entry.name) || ruleAttachmentName.test(entry.name))) continue;
      const id = relative(root, entry.parentPath) === "media" ? managedName.exec(entry.name)?.[1] : undefined;
      if (!id) {
        unmanagedBytes += info.size;
        continue;
      }
      const group = archive.get(id) ?? { names: [], bytes: 0, latest: 0 };
      group.names.push(entry.name);
      group.bytes += info.size;
      group.latest = Math.max(group.latest, info.mtimeMs);
      archive.set(id, group);
    }

    if (unmanagedBytes > PACKAGE_LIMIT) throw new Error("Los archivos del panel superan los 20 MB antes de publicar medios.");
    const budget = Math.max(0, Math.min(MEDIA_LIMIT, PACKAGE_LIMIT - unmanagedBytes) - WEBSITE_POSTER_LIMIT);
    const limit = mediaCountLimit();
    const keep = new Set<string>();
    const selected: PanelMedia[] = [];
    let used = 0;
    for (const { card, files } of candidates) {
      if (selected.length >= limit) break;
      const video = files.find((f) => f.name.endsWith(".mp4"));
      const maxBytes = budget - files.filter((f) => f !== video).reduce((sum, f) => sum + f.bytes, 0);
      if (video && selected.length === 0 && video.bytes > maxBytes && maxBytes >= 512_000) {
        const path = join(dirname(video.source), `panel-${card.revision}-${video.name.endsWith("-final.mp4") ? "final" : "preview"}.mp4`);
        const existing = (await mediaFile(path, video.name))[0];
        const bytes = existing && existing.bytes <= maxBytes ? existing.bytes : await (await import("@mos/media-engine")).makePanelVideo(video.source, path, maxBytes);
        Object.assign(video, { source: path, bytes });
      }
      const fitted = files.filter(({ bytes }) => {
        if (used + bytes > budget) return false;
        used += bytes;
        return true;
      });
      if (!fitted.length) continue;
      selected.push({ card, files: fitted });
      for (const file of fitted) keep.add(file.name);
    }
    let groups = selected.length;
    for (const group of [...archive.values()].sort((a, b) => b.latest - a.latest)) {
      if (group.names.some((name) => keep.has(name))) continue;
      if (groups >= limit || used + group.bytes > budget || !group.names.some((name) => name.endsWith(".mp4"))) continue;
      for (const name of group.names) keep.add(name);
      groups++;
      used += group.bytes;
    }
    for (const group of archive.values()) {
      for (const name of group.names) if (!keep.has(name)) await rm(join(dir, name), { force: true });
    }
    for (const { card, files } of selected) {
      for (const file of files) {
        const { name } = file;
        await replacePanelFile(file, dir);
        const ref = `media/${name}`;
        if (name.endsWith(".mp4")) card.videoFile = ref;
        else if (name.endsWith("-poster.jpg")) card.posterFile = ref;
        else card.storyboardFiles.push(ref);
      }
    }
  });
}

export async function buildWebsitePanelState(ws: Workspace): Promise<PanelWebsiteState | undefined> {
  const latest = (await ws.jobs()).findLast((job) => job.type === "build_website" && job.compute === "local");
  if (!latest) return undefined;
  const { id: jobId, businessId, status, createdAt, error, result } = latest;
  const screenshot = typeof result?.screenshotPath === "string" ? result.screenshotPath : undefined;
  let posterFile: string | undefined;
  if (screenshot) {
    try {
      const root = panelDir();
      posterFile = await withLock(`panel:${root}`, async () => {
        const name = `website-${jobId}.jpg`;
        const source = (await mediaFile(screenshot, name))[0];
        if (!source || source.bytes > WEBSITE_POSTER_LIMIT) return undefined;
        const dir = join(root, "media");
        await mkdir(dir, { recursive: true });
        const old: string[] = [];
        let packageBytes = source.bytes;
        let mediaBytes = source.bytes;
        for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
          if (!entry.isFile()) continue;
          const path = join(entry.parentPath, entry.name);
          const inMedia = relative(root, entry.parentPath) === "media";
          if (inMedia && websitePosterName.test(entry.name)) {
            if (entry.name !== name) old.push(path);
            continue;
          }
          const { size } = await stat(path);
          packageBytes += size;
          if (inMedia) mediaBytes += size;
        }
        if (packageBytes > PACKAGE_LIMIT || mediaBytes > MEDIA_LIMIT) return undefined;
        await replacePanelFile(source, dir);
        await Promise.all(old.map((path) => rm(path, { force: true })));
        return `media/${name}`;
      });
    } catch {
      // The build and its local path stay available when the panel cannot copy the image.
    }
  }
  return PanelWebsiteState.parse({
    businessId, jobId, status, createdAt,
    ...(typeof result?.previewPath === "string" && { localPath: result.previewPath }),
    ...(typeof result?.sizeBytes === "number" && { sizeBytes: result.sizeBytes }),
    ...(posterFile && { posterFile }),
    ...(error && { error: error.message.slice(0, 400) }),
  });
}

async function replacePanelFile({ name, source, bytes }: PanelFile, dir: string) {
  const target = join(dir, name);
  const [copied, original] = await Promise.all([stat(target).catch(() => null), stat(source)]);
  // A reworked version keeps its name, so the size alone does not prove it is the same file.
  if (copied?.size === bytes && copied.mtimeMs >= original.mtimeMs) return;
  const draft = join(dir, `.${randomUUID()}.part`);
  try {
    await copyFile(source, draft);
    await rename(draft, target);
  } finally {
    await rm(draft, { force: true });
  }
}

const COLOR_PRESET_LABELS: Record<StyleProfile["color"]["preset"], string> = {
  natural: "Natural",
  "warm-natural": "Cálido natural",
  none: "Sin ajuste",
};

const SUBTITLE_STYLE_LABELS: Record<StyleProfile["subtitles"]["style"], string> = {
  karaoke: "Karaoke",
  static: "Estáticos",
  none: "Sin subtítulos",
};

function formatShotNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(".", ",");
}

function summarizeStyleProfile(profile: StyleProfile): string {
  const [minShot, maxShot] = profile.cutRhythm.targetShotSec;
  const parts = [
    `Planos ${formatShotNumber(minShot)}–${formatShotNumber(maxShot)} s`,
    COLOR_PRESET_LABELS[profile.color.preset],
    SUBTITLE_STYLE_LABELS[profile.subtitles.style],
  ];
  if (profile.music.bpmRange) {
    parts.push(`${Math.round(profile.music.bpmRange[0])}–${Math.round(profile.music.bpmRange[1])} BPM`);
  }
  return parts.join(" · ").slice(0, 200);
}

/**
 * Build the compact snapshot the agent sends to the panel (`set_snapshot` action),
 * copying preview videos, posters and storyboards into the panel package.
 */
export async function buildPanelSnapshot(ws: Workspace, opts: { publishMedia?: boolean; focusContentId?: string } = {}): Promise<PanelSnapshot & { styleSummary: PanelStyleSummary }> {
  const [business, prefs, contents, jobs, cal, inv] = await Promise.all([ws.business(), ws.preferences(), ws.contents(), ws.jobs(), ws.calendar(), inventorySummary(ws)]);
  const localReferences = await listStyleReferences(ws);
  const styles = new Map((prefs.styles ?? []).map((style) => [style.id, { name: style.name, profile: style.profile }]));
  const references = new Map(localReferences.map(({ id, profile }) => [id, profile ? { name: profile.name, profile } : undefined]));
  const cards: PanelContentCard[] = [];
  const styledContents: PanelStyleSummary["contents"] = [];
  const candidates: PanelMedia[] = [];
  const recent = contents.sort((a, b) =>
    Number(b.id === opts.focusContentId) - Number(a.id === opts.focusContentId) || b.updatedAt.localeCompare(a.updatedAt)).slice(0, 50);
  for (const c of recent) {
    const revs = await ws.revisions(c.id);
    const rev = revs.find((r) => r.id === c.currentRevisionId) ?? revs.at(-1);
    const uploaded = isUploadedVersion(rev);
    // An uploaded version's published file can weigh hundreds of MB: the panel plays its light copy.
    const deliverable = (uploaded ? verifiedRender(rev, "preview") : undefined) ?? verifiedRender(rev, "final") ?? rev?.preview;
    const notes = uploaded ? uploadNotices(rev?.upload).map(({ message }) => message).join("\n").slice(0, 1000) : "";
    // Another version of an uploaded one starts from the plan of the latest generated version, if there is one.
    const base = uploaded ? planBase(revs, rev?.id).base : undefined;
    const processingUpload = c.status === "rendering" &&
      jobs.some((job) => job.type === "import_version" && job.input.contentId === c.id && isJobActive(job));
    const qa = deliverable?.qa;
    const card: PanelContentCard = {
      contentId: c.id,
      title: c.title.slice(0, 120),
      status: c.status,
      revision: rev?.number ?? 0,
      revisionId: rev?.id,
      inUseRevisionId: c.inUseRevisionId,
      pendingUseRevisionId: c.pendingUseRevisionId,
      highQuality: pendingUseState(c, jobs),
      ...(uploaded && { uploaded: true }),
      ...(notes && { uploadNotes: notes }),
      ...(base && { planBase: base.number }),
      ...(processingUpload && { processingUpload }),
      storyboardFiles: [],
      caption: c.copy.caption ? c.copy.caption.slice(0, 2000) : undefined,
      qaSummary: qa ? `${qa.passed ? "QA superado" : "QA bloqueado"} · ${qa.checks.filter((x) => x.passed).length}/${qa.checks.length} comprobaciones` : undefined,
      updatedAt: c.updatedAt,
    };
    const publish = opts.publishMedia !== false && (opts.focusContentId ? opts.focusContentId === c.id : candidates.length < mediaCountLimit());
    if (publish && rev) {
      const prefix = `${c.id}-r${rev.number}${deliverable?.kind === "final" ? "-final" : ""}`;
      const files = (await Promise.all([
        deliverable?.path && deliverable.qa?.passed !== false ? mediaFile(join(ws.dir, deliverable.path), `${prefix}.mp4`) : [],
        rev.posterPath ? mediaFile(join(ws.dir, rev.posterPath), `${prefix}-poster.jpg`) : [],
        ...rev.storyboardPaths.map((path, i) => mediaFile(join(ws.dir, path), `${prefix}-sb${String(i + 1).padStart(2, "0")}.jpg`)),
      ])).flat();
      if (files.length) candidates.push({ card, files });
    }
    const resolvedStyle = c.styleId ? styles.get(c.styleId) : c.styleReferenceId ? references.get(c.styleReferenceId) : undefined;
    if (resolvedStyle?.name) {
      styledContents.push({
        contentId: c.id,
        styleName: resolvedStyle.name.slice(0, 120),
        styleSummary: summarizeStyleProfile(resolvedStyle.profile),
      });
    }
    cards.push(card);
  }
  if (opts.publishMedia !== false) await publishPanelMedia(candidates);
  const snapshot = PanelSnapshot.parse({
    business: { id: business.id, name: business.name.slice(0, 80), isExample: business.isExample },
    inventory: { videos: inv.videos, photos: inv.photos, analyzed: inv.analyzed, totalMinutes: inv.totalVideoMinutes },
    contents: cards,
    jobs: jobs
      .filter((j) => !["completed", "cancelled"].includes(j.status) || Date.now() - Date.parse(j.updatedAt) < 10 * 60_000)
      .slice(-30).reverse()
      .map((j) => ({ jobId: j.id, type: j.type, status: j.status, progress: j.progress, label: (j.progressLabel ?? j.error?.message)?.slice(0, 200) })),
    rules: prefs.rules.filter((r) => r.active).slice(-50).map((r) => ({ id: r.id, text: r.text.slice(0, 300), source: r.source.kind })),
    calendar: cal.entries.slice(0, 60).map((e) => ({ date: e.date, contentId: e.contentId, platform: e.platform, status: e.status })),
    updatedAt: new Date().toISOString(),
  });
  return { ...snapshot, styleSummary: PanelStyleSummary.parse({ stylesCount: styles.size, contents: styledContents }) };
}

export async function buildRuleAttachmentsPanelState(ws: Workspace): Promise<PanelRulesPayload | undefined> {
  const [business, prefs] = await Promise.all([ws.business(), ws.preferences()]);
  const activeRules = prefs.rules.slice(-50);
  const candidates: Array<{ att: PanelRuleAttachment; source: string; name: string; bytes: number }> = [];
  for (const rule of activeRules) {
    for (const att of rule.attachments ?? []) {
      if (!att.localPath) continue;
      const ext = extname(att.localPath).toLowerCase();
      if (![".jpg", ".jpeg", ".png", ".webp"].includes(ext)) continue;
      const source = ws.p(att.localPath);
      const name = `rule-${att.id}${ext}`;
      const info = (await mediaFile(source, name))[0];
      if (!info) continue;
      candidates.push({
        source: info.source,
        name: info.name,
        bytes: info.bytes,
        att: {
          id: att.id,
          ruleId: rule.id,
          kind: att.kind,
          file: `media/${info.name}`,
          ...(att.caption ? { caption: att.caption.slice(0, 300) } : {}),
        },
      });
    }
  }
  if (!candidates.length) return undefined;

  const published: PanelRuleAttachment[] = [];
  const root = panelDir();
  try {
    await withLock(`panel:${root}`, async () => {
      const dir = join(root, "media");
      await mkdir(dir, { recursive: true });
      const old: string[] = [];
      let packageBytes = 0;
      let mediaBytes = 0;
      for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const path = join(entry.parentPath, entry.name);
        const inMedia = relative(root, entry.parentPath) === "media";
        if (inMedia && ruleAttachmentName.test(entry.name)) {
          old.push(path);
          continue;
        }
        const { size } = await stat(path);
        packageBytes += size;
        if (inMedia) mediaBytes += size;
      }
      const keep = new Set<string>();
      let used = 0;
      for (const item of candidates.slice(0, 50)) {
        if (used + item.bytes > RULE_ATTACHMENTS_BUDGET) continue;
        if (packageBytes + used + item.bytes > PACKAGE_LIMIT || mediaBytes + used + item.bytes > MEDIA_LIMIT) continue;
        await replacePanelFile({ name: item.name, source: item.source, bytes: item.bytes }, dir);
        keep.add(join(dir, item.name));
        used += item.bytes;
        published.push(item.att);
      }
      await Promise.all(old.filter((p) => !keep.has(p)).map((p) => rm(p, { force: true })));
    });
  } catch {
    return undefined;
  }

  if (!published.length) return undefined;
  return {
    businessId: business.id,
    rules: activeRules.map((r) => ({ id: r.id, text: r.text.slice(0, 300), source: r.source.kind, active: r.active })),
    attachments: published,
  };
}

/**
 * Split a snapshot for the Deska actions: `set_snapshot` gets the transport shape, then
 * each card that has storyboard frames is sent again with `upsert_content`.
 * Optional flat style fields (`stylesCount`, `styleName`, `styleSummary`) are forwarded
 * from `styleSummary` while respecting Deska's nesting limit (<= 4).
 */
export function toPanelTransport(
  snapshot: PanelSnapshot & { styleSummary?: PanelStyleSummary },
  setWebsite?: PanelWebsiteState,
  setRules?: PanelRulesPayload,
) {
  const { styleSummary: incomingStyleSummary, ...rawSnapshot } = snapshot;
  const parsedStyleSummary = incomingStyleSummary ? PanelStyleSummary.parse(incomingStyleSummary) : undefined;
  const { contents, rules, jobs, calendar, ...rest } = PanelSnapshot.parse(rawSnapshot);
  const stylesCount = parsedStyleSummary?.stylesCount ?? rest.stylesCount;
  const styleByContent = new Map((parsedStyleSummary?.contents ?? []).map((item) => [item.contentId, item]));
  const setSnapshot: PanelSnapshotInput = {
    ...rest,
    ...(stylesCount !== undefined && { stylesCount }),
    contents: [],
    rules: [],
    jobs: [],
    calendar: [],
  };
  const upsertContents: PanelContentCard[] = [];
  const rulesTransport: PanelRulesPayload | undefined = setRules
    ? { businessId: setRules.businessId, rules: setRules.rules, attachments: [] }
    : undefined;
  const transport = {
    setSnapshot,
    upsertContents,
    ...(setWebsite && { setWebsite }),
    ...(rulesTransport && { setRules: rulesTransport }),
  };
  const fits = () => {
    const envelope = { content: [{ type: "text", text: JSON.stringify(transport) }], structuredContent: transport };
    return Buffer.byteLength(JSON.stringify(envelope)) <= RESPONSE_LIMIT;
  };
  const addCard = (card: PanelContentCard) => {
    const styleMeta = styleByContent.get(card.contentId);
    const styleName = (styleMeta?.styleName ?? card.styleName)?.slice(0, 120);
    const styleSummary = (styleMeta?.styleSummary ?? card.styleSummary)?.slice(0, 200);
    const enrichedCard: PanelContentCard = {
      ...card,
      ...(styleName ? { styleName } : {}),
      ...(styleSummary ? { styleSummary } : {}),
    };
    const { storyboardFiles, ...base } = enrichedCard;
    setSnapshot.contents.push(base);
    const upsert = storyboardFiles.length > 0 && upsertContents.length < 14;
    if (upsert) upsertContents.push(enrichedCard);
    if (!fits()) {
      setSnapshot.contents.pop();
      if (upsert) upsertContents.pop();
    }
  };
  const addEntries = <T>(target: T[], entries: T[]) => {
    for (const entry of entries) {
      target.push(entry);
      if (!fits()) target.pop();
    }
  };
  if (contents[0]) addCard(contents[0]);
  // Show the newest rules in the available space, retaining their display order.
  addEntries(setSnapshot.rules, rules.toReversed());
  setSnapshot.rules.reverse();
  if (rulesTransport && setRules) {
    addEntries(rulesTransport.attachments, setRules.attachments);
    if (!rulesTransport.attachments.length) delete transport.setRules;
  }
  addEntries(setSnapshot.jobs, jobs);
  addEntries(setSnapshot.calendar, calendar);
  for (const card of contents.slice(1)) addCard(card);
  return transport;
}
