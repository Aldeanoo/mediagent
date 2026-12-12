import { createHash } from "node:crypto";
import { copyFile, mkdir, writeFile, readFile, realpath, readdir, rm, stat } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { z } from "zod";
import {
  Brand,
  Business,
  Calendar,
  Campaign,
  ContentItem,
  CreateCampaignInput,
  Job,
  MAX_RULE_ATTACHMENT_BYTES,
  MediaAsset,
  Preferences,
  Report,
  Revision,
  RuleAttachment,
  SourceFolder,
  StyleRule,
  Transcript,
  TranscriptSelection,
  AssetId,
  calendarEntryBlocker,
  canTransition,
  newId,
  settledContentStatus,
  type ContentStatus,
  type JobStatus,
  type JobType,
  type ComputeTarget,
  type RuleAttachmentKind,
} from "@mos/schemas";
import { WorkspaceError, ensureInside, exists, listDirs, nowIso, readJson, readJsonOr, updateJson, withDiskLock, withLock, writeJson, writeText } from "./fs.ts";

export function workspacesRoot(): string {
  return resolve(process.env.MOS_WORKSPACES_DIR ?? join(process.cwd(), "workspaces"));
}

const AssetList = z.array(MediaAsset);
const SourceList = z.array(SourceFolder);

const ATTACHMENT_EXT_MIME: Record<string, RuleAttachment["mime"]> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".heic": "image/heic",
  ".heif": "image/heif",
};

function detectLocalImageDimensions(buf: Buffer, mime: RuleAttachment["mime"]): { width?: number; height?: number } {
  if (mime === "image/png" && buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    return { width: width || undefined, height: height || undefined };
  }
  if (mime === "image/jpeg" && buf.length >= 12 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1]!;
      offset += 2;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (marker === 0xd9 || marker === 0xda) break;
      if (offset + 2 > buf.length) break;
      const len = buf.readUInt16BE(offset);
      if (len < 2 || offset + len > buf.length) break;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 7 <= buf.length) {
          return { height: buf.readUInt16BE(offset + 3) || undefined, width: buf.readUInt16BE(offset + 5) || undefined };
        }
      }
      offset += len;
    }
  }
  if (mime === "image/webp" && buf.length >= 30 && buf.subarray(0, 4).toString("ascii") === "RIFF") {
    const chunk = buf.subarray(12, 16).toString("ascii");
    if (chunk === "VP8X") {
      return {
        width: 1 + (buf[24]! | (buf[25]! << 8) | (buf[26]! << 16)),
        height: 1 + (buf[27]! | (buf[28]! << 8) | (buf[29]! << 16)),
      };
    }
    if (chunk === "VP8 " && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      return { width: (buf.readUInt16LE(26) & 0x3fff) || undefined, height: (buf.readUInt16LE(28) & 0x3fff) || undefined };
    }
    if (chunk === "VP8L" && buf[20] === 0x2f) {
      const bits = buf.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  return {};
}

/** Fields of a new revision; the workspace assigns its id, number and date. */
export type RevisionData = Partial<Omit<Revision, "id" | "contentId" | "number" | "createdAt">>;

export interface BusinessBundle {
  business: Business;
  brand: Brand;
  preferences: Preferences;
}

/** All reads/writes of one business workspace. The only module that touches these files. */
export class Workspace {
  readonly dir: string;
  constructor(
    readonly slug: string,
    root = workspacesRoot(),
  ) {
    this.dir = ensureInside(root, slug);
  }

  p(...parts: string[]): string {
    return ensureInside(this.dir, join(...parts));
  }

  // ---------- business ----------
  static async create(input: { business: Omit<Business, "id" | "createdAt" | "updatedAt" | "version"> & { id?: string }; brand?: Partial<Omit<Brand, "businessId">>; preferences?: Partial<Omit<Preferences, "businessId">>; strategy?: string }, root = workspacesRoot()): Promise<Workspace> {
    const ws = new Workspace(input.business.slug, root);
    if (await exists(ws.p("business.json"))) throw new WorkspaceError("exists", `workspace ${input.business.slug} already exists`);
    const now = nowIso();
    const business = Business.parse({ ...input.business, id: input.business.id ?? newId("business"), createdAt: now, updatedAt: now, version: 1 });
    const brand = Brand.parse({ ...(input.brand ?? {}), businessId: business.id });
    const preferences = Preferences.parse({ ...(input.preferences ?? {}), businessId: business.id });
    for (const d of ["brand", "music", "rules/attachments", "inventory/proxies", "inventory/contact-sheets", "inventory/transcripts", "campaigns", "jobs", "reports", "website"]) await mkdir(ws.p(d), { recursive: true });
    await writeJson(ws.p("business.json"), business);
    await writeJson(ws.p("brand.json"), brand);
    await writeJson(ws.p("preferences.json"), preferences);
    await writeJson(ws.p("sources.json"), []);
    await writeJson(ws.p("inventory", "assets.json"), []);
    await writeJson(ws.p("calendar.json"), Calendar.parse({ businessId: business.id }));
    await writeFile(ws.p("strategy.md"), input.strategy ?? `# Estrategia de ${business.name}\n\n_Pendiente de definir en el onboarding._\n`, "utf8");
    return ws;
  }

  static async list(root = workspacesRoot()): Promise<Business[]> {
    const out: Business[] = [];
    for (const d of await listDirs(root)) {
      const f = join(root, d, "business.json");
      if (await exists(f)) out.push(await readJson(f, Business));
    }
    return out;
  }

  /** Find a workspace by slug or business id. */
  static async open(ref: string, root = workspacesRoot()): Promise<Workspace> {
    if (await exists(join(root, ref, "business.json"))) return new Workspace(ref, root);
    for (const b of await Workspace.list(root)) if (b.id === ref) return new Workspace(b.slug, root);
    throw new WorkspaceError("not_found", `business ${ref} not found in ${root}`);
  }

  business() { return readJson(this.p("business.json"), Business); }
  brand() { return readJson(this.p("brand.json"), Brand); }
  preferences() { return readJson(this.p("preferences.json"), Preferences); }
  async bundle(): Promise<BusinessBundle> {
    const [business, brand, preferences] = await Promise.all([this.business(), this.brand(), this.preferences()]);
    return { business, brand, preferences };
  }
  updateBusiness(mutate: (b: Business) => Business, expectedVersion?: number) {
    return updateJson(this.p("business.json"), Business, mutate, { expectedVersion });
  }
  updateBrand(mutate: (b: Brand) => Brand) { return updateJson(this.p("brand.json"), Brand, mutate); }
  updatePreferences(mutate: (p: Preferences) => Preferences, expectedVersion?: number) {
    return updateJson(this.p("preferences.json"), Preferences, mutate, { expectedVersion });
  }
  strategy() { return readFile(this.p("strategy.md"), "utf8"); }
  writeStrategy(md: string) { return writeFile(this.p("strategy.md"), md, "utf8"); }

  // ---------- rules (Q21: corrections become persistent rules) ----------
  async copyRuleAttachment(input: {
    sourcePath: string;
    kind?: RuleAttachmentKind;
    caption?: string;
  }): Promise<RuleAttachment> {
    const abs = resolve(input.sourcePath);
    const info = await stat(abs).catch(() => null);
    if (!info?.isFile()) throw new WorkspaceError("not_found", `attachment file not found: ${abs}`);
    if (info.size <= 0 || info.size > MAX_RULE_ATTACHMENT_BYTES) {
      throw new WorkspaceError("invalid", "La imagen adjunta debe pesar entre 1 byte y 10 MB.");
    }
    const ext = extname(abs).toLowerCase();
    const mime = ATTACHMENT_EXT_MIME[ext];
    if (!mime) {
      throw new WorkspaceError("invalid", `Formato de imagen no admitido (${ext || "desconocido"}). Usa JPG, PNG, WebP o HEIC.`);
    }
    const id = newId("attachment");
    const relPath = `rules/attachments/${id}${ext}`;
    const dest = this.p(relPath);
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(abs, dest);
    const buf = await readFile(dest);
    const dims = detectLocalImageDimensions(buf, mime);
    return RuleAttachment.parse({
      id,
      kind: input.kind ?? "reference",
      caption: input.caption?.trim() || undefined,
      localPath: relPath,
      width: dims.width,
      height: dims.height,
      mime,
      sizeBytes: info.size,
      createdAt: nowIso(),
    });
  }

  async addRule(
    rule: Omit<StyleRule, "id" | "createdAt" | "active" | "attachments"> & {
      active?: boolean;
      attachments?: RuleAttachment[];
    }
  ): Promise<StyleRule> {
    const full = StyleRule.parse({
      ...rule,
      id: newId("rule"),
      createdAt: nowIso(),
      active: rule.active ?? true,
      attachments: rule.attachments ?? [],
    });
    await this.updatePreferences((p) => ({ ...p, rules: [...p.rules, full] }));
    return full;
  }

  async attachRuleImage(
    ruleId: string,
    input: { sourcePath: string; kind?: RuleAttachmentKind; caption?: string }
  ): Promise<RuleAttachment> {
    const prefs = await this.preferences();
    const existingRule = prefs.rules.find((r) => r.id === ruleId);
    if (!existingRule) throw new WorkspaceError("not_found", `rule ${ruleId}`);
    if (existingRule.attachments.length >= 20) {
      throw new WorkspaceError("invalid", "Cada regla admite como máximo 20 imágenes adjuntas.");
    }
    const attachment = await this.copyRuleAttachment(input);
    await this.updatePreferences((p) => ({
      ...p,
      rules: p.rules.map((r) =>
        r.id === ruleId ? { ...r, attachments: [...r.attachments, attachment] } : r
      ),
    }));
    return attachment;
  }

  async updateRuleAttachment(
    ruleId: string,
    attachmentId: string,
    patch: { kind?: RuleAttachmentKind; caption?: string }
  ): Promise<RuleAttachment> {
    let updated: RuleAttachment | undefined;
    await this.updatePreferences((p) => ({
      ...p,
      rules: p.rules.map((r) => {
        if (r.id !== ruleId) return r;
        return {
          ...r,
          attachments: r.attachments.map((att) => {
            if (att.id !== attachmentId) return att;
            updated = RuleAttachment.parse({
              ...att,
              ...(patch.kind !== undefined && { kind: patch.kind }),
              ...(patch.caption !== undefined && { caption: patch.caption.trim() || undefined }),
            });
            return updated;
          }),
        };
      }),
    }));
    if (!updated) throw new WorkspaceError("not_found", `attachment ${attachmentId}`);
    return updated;
  }

  async removeRuleAttachment(ruleId: string, attachmentId: string): Promise<StyleRule> {
    let foundRule: StyleRule | undefined;
    let localToDelete: string | undefined;
    await this.updatePreferences((p) => ({
      ...p,
      rules: p.rules.map((r) => {
        if (r.id !== ruleId) return r;
        const target = r.attachments.find((a) => a.id === attachmentId);
        if (!target) return r;
        localToDelete = target.localPath;
        foundRule = StyleRule.parse({
          ...r,
          attachments: r.attachments.filter((a) => a.id !== attachmentId),
        });
        return foundRule;
      }),
    }));
    if (!foundRule) throw new WorkspaceError("not_found", `attachment ${attachmentId}`);
    if (localToDelete && localToDelete.startsWith("rules/attachments/")) {
      await rm(this.p(localToDelete), { force: true }).catch(() => undefined);
    }
    return foundRule;
  }

  async setRuleActive(ruleId: string, active: boolean): Promise<StyleRule> {
    let found: StyleRule | undefined;
    await this.updatePreferences((p) => ({ ...p, rules: p.rules.map((r) => (r.id === ruleId ? (found = { ...r, active }) : r)) }));
    if (!found) throw new WorkspaceError("not_found", `rule ${ruleId}`);
    return found;
  }
  async activeRules(scope?: StyleRule["scope"]): Promise<StyleRule[]> {
    const p = await this.preferences();
    return p.rules.filter((r) => r.active && (!scope || r.scope === scope || r.scope === "all"));
  }

  // ---------- sources (authorized read-only folders) ----------
  sources() { return readJsonOr(this.p("sources.json"), SourceList, []); }
  async addSource(path: string, label?: string): Promise<SourceFolder> {
    const abs = resolve(path);
    if (!(await exists(abs))) throw new WorkspaceError("not_found", `folder ${abs} does not exist`);
    const src = SourceFolder.parse({ path: abs, label, addedAt: nowIso() });
    await withLock(this.p("sources.json"), async () => {
      const list = await this.sources();
      if (!list.some((s) => resolve(s.path) === abs)) await writeJson(this.p("sources.json"), [...list, src]);
    });
    return src;
  }
  /** Is this absolute path inside an authorized source folder? */
  async isAuthorizedSourcePath(absPath: string): Promise<boolean> {
    // Missing files can still be checked lexically by callers listing an authorized folder.
    const target = await realpath(absPath).catch(async (err: NodeJS.ErrnoException) => {
      if (err.code !== "ENOENT") throw err;
      return join(await realpath(dirname(absPath)), basename(absPath));
    }).catch(() => undefined);
    if (!target) return false;
    for (const s of await this.sources()) {
      try {
        ensureInside(await realpath(s.path), target);
        return true;
      } catch { /* not inside */ }
    }
    return false;
  }

  // ---------- assets ----------
  assets() { return readJsonOr(this.p("inventory", "assets.json"), AssetList, []); }
  async asset(id: string): Promise<MediaAsset> {
    const a = (await this.assets()).find((x) => x.id === id || x.fileName === id);
    if (!a) throw new WorkspaceError("not_found", `asset ${id}`);
    return a;
  }
  /** Upsert by sha256 (re-importing the same file never duplicates it). */
  async upsertAssets(items: MediaAsset[]): Promise<MediaAsset[]> {
    return withDiskLock(this.p(".assets.sqlite"), async () => {
      const list = await this.assets();
      const bySha = new Map(list.map((a) => [a.sha256, a]));
      for (const it of items) {
        const prev = bySha.get(it.sha256);
        bySha.set(it.sha256, prev ? { ...prev, ...it, id: prev.id, derived: { ...it.derived, ...prev.derived }, analysis: prev.analysis ?? it.analysis } : it);
      }
      const next = AssetList.parse([...bySha.values()]);
      const groups = new Map<string, MediaAsset[]>();
      for (const asset of next) {
        const id = asset.probe.appleContentId;
        if (id) groups.set(id, [...(groups.get(id) ?? []), asset]);
      }
      for (const assets of groups.values()) {
        const photos = assets.filter(({ kind }) => kind === "photo");
        const motions = assets.filter(({ kind }) => kind === "video" || kind === "live-photo-motion");
        for (const asset of assets) asset.pairedAssetId = undefined;
        if (photos.length === 1 && motions.length === 1) {
          const [photo] = photos;
          const [motion] = motions;
          photo!.pairedAssetId = motion!.id;
          motion!.pairedAssetId = photo!.id;
          motion!.kind = "live-photo-motion";
        }
      }
      await writeJson(this.p("inventory", "assets.json"), next);
      return next;
    });
  }
  async updateAsset(id: string, mutate: (a: MediaAsset) => MediaAsset): Promise<MediaAsset> {
    return withDiskLock(this.p(".assets.sqlite"), async () => {
      const list = await this.assets();
      const i = list.findIndex((a) => a.id === id);
      if (i < 0) throw new WorkspaceError("not_found", `asset ${id}`);
      const next = MediaAsset.parse(mutate(structuredClone(list[i]!)));
      list[i] = next;
      await writeJson(this.p("inventory", "assets.json"), list);
      return next;
    });
  }
  async transcriptSelection(input: Partial<TranscriptSelection> = {}): Promise<TranscriptSelection> {
    const selection = TranscriptSelection.parse({ ...input, language: input.language ?? (await this.business()).languages.content });
    return { ...selection, language: selection.language.toLowerCase().split(/[-_]/)[0]! };
  }
  private transcriptPath(assetId: string, selection: TranscriptSelection) {
    const key = createHash("sha256").update(JSON.stringify([selection.language, selection.model])).digest("hex");
    return this.p("inventory", "transcripts", AssetId.parse(assetId), `${key}.json`);
  }
  async transcript(assetId: string, input: Partial<TranscriptSelection> = {}): Promise<Transcript | null> {
    const selection = await this.transcriptSelection(input);
    const path = this.transcriptPath(assetId, selection);
    const legacy = this.p("inventory", "transcripts", `${assetId}.json`);
    const record = await readJsonOr(path, Transcript.nullable(), null) ?? await readJsonOr(legacy, Transcript.nullable(), null);
    return record?.assetId === assetId && record.model === selection.model &&
      record.language.toLowerCase().split(/[-_]/)[0] === selection.language ? record : null;
  }
  async writeTranscript(input: Transcript, selection: TranscriptSelection): Promise<string> {
    const record = Transcript.parse(input);
    if (record.model !== selection.model || record.language.toLowerCase().split(/[-_]/)[0] !== selection.language) {
      throw new WorkspaceError("invalid", "La transcripción devuelta no coincide con el idioma o modelo solicitado.");
    }
    const file = this.transcriptPath(record.assetId, selection);
    return withDiskLock(this.p(".transcripts.sqlite"), async () => {
      const asset = await this.asset(record.assetId);
      const saved = await readJsonOr(file, Transcript.nullable(), null);
      if (saved && (saved.assetId !== record.assetId || saved.model !== selection.model ||
        saved.language.toLowerCase().split(/[-_]/)[0] !== selection.language)) {
        throw new WorkspaceError("invalid", "La transcripción guardada no coincide con el recurso, idioma o modelo.");
      }
      if (!saved) await writeJson(file, record);
      const path = relative(this.dir, file).split("\\").join("/");
      const primary = asset.derived.transcriptPath;
      if (!primary || !(await exists(this.p(primary)))) {
        await this.updateAsset(asset.id, (current) => ({ ...current, derived: { ...current.derived, transcriptPath: path } }));
      }
      return path;
    });
  }

  // ---------- campaigns / contents / revisions ----------
  campaignDir(id: string) { return this.p("campaigns", id); }
  contentDir(campaignId: string, contentId: string) { return this.p("campaigns", campaignId, "contents", contentId); }
  revisionDir(campaignId: string, contentId: string, n: number) { return this.p("campaigns", campaignId, "contents", contentId, "revisions", String(n)); }

  async createCampaign(input: CreateCampaignInput): Promise<Campaign> {
    const parsed = CreateCampaignInput.safeParse(input);
    if (!parsed.success) throw new WorkspaceError("invalid", parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "), parsed.error.issues);
    const { title, objective, sourceAssetIds } = parsed.data;
    const b = await this.business();
    const now = nowIso();
    const c = Campaign.parse({ id: newId("campaign"), businessId: b.id, title, objective, sourceAssetIds: sourceAssetIds ?? [], createdAt: now, updatedAt: now });
    await writeJson(join(this.campaignDir(c.id), "campaign.json"), c);
    return c;
  }
  async campaigns(): Promise<Campaign[]> {
    const ids = await listDirs(this.p("campaigns"));
    return Promise.all(ids.map((id) => readJson(join(this.campaignDir(id), "campaign.json"), Campaign)));
  }
  campaign(id: string) { return readJson(join(this.campaignDir(id), "campaign.json"), Campaign); }
  updateCampaign(id: string, mutate: (c: Campaign) => Campaign) { return updateJson(join(this.campaignDir(id), "campaign.json"), Campaign, mutate); }

  async createContent(input: Pick<ContentItem, "campaignId" | "kind" | "title"> & Partial<Pick<ContentItem, "concept" | "platforms" | "copy" | "styleId" | "styleReferenceId">>): Promise<ContentItem> {
    const b = await this.business();
    await this.campaign(input.campaignId);
    const now = nowIso();
    const c = ContentItem.parse({ ...input, id: newId("content"), businessId: b.id, createdAt: now, updatedAt: now });
    await writeJson(join(this.contentDir(c.campaignId, c.id), "content.json"), c);
    await this.updateCampaign(c.campaignId, (cmp) => ({ ...cmp, contentIds: [...cmp.contentIds, c.id] }));
    return c;
  }
  /** Locate a content by id across campaigns. */
  async content(contentId: string): Promise<ContentItem> {
    for (const cmp of await listDirs(this.p("campaigns"))) {
      const f = join(this.contentDir(cmp, contentId), "content.json");
      if (await exists(f)) return readJson(f, ContentItem);
    }
    throw new WorkspaceError("not_found", `content ${contentId}`);
  }
  async contents(campaignId?: string): Promise<ContentItem[]> {
    const out: ContentItem[] = [];
    const cmps = campaignId ? [campaignId] : await listDirs(this.p("campaigns"));
    for (const cmp of cmps) for (const id of await listDirs(this.p("campaigns", cmp, "contents"))) out.push(await readJson(join(this.contentDir(cmp, id), "content.json"), ContentItem));
    return out;
  }
  async updateContent(contentId: string, mutate: (c: ContentItem) => ContentItem, expectedVersion?: number): Promise<ContentItem> {
    const c = await this.content(contentId);
    return updateJson(join(this.contentDir(c.campaignId, c.id), "content.json"), ContentItem, mutate, { expectedVersion });
  }
  async setContentStatus(contentId: string, status: ContentStatus) {
    return this.updateContent(contentId, (c) => ({ ...c, status }));
  }

  async revisions(contentId: string): Promise<Revision[]> {
    const c = await this.content(contentId);
    const nums = (await listDirs(join(this.contentDir(c.campaignId, c.id), "revisions"))).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    const records = await Promise.all(nums.map((n) => readJsonOr(join(this.revisionDir(c.campaignId, c.id, n), "revision.json"), Revision.nullable(), null)));
    return records.filter((record): record is Revision => record !== null);
  }
  async revision(contentId: string, ref: string | number): Promise<Revision> {
    const r = (await this.revisions(contentId)).find((x) => x.id === ref || x.number === Number(ref));
    if (!r) throw new WorkspaceError("not_found", `revision ${ref} of ${contentId}`);
    return r;
  }
  /**
   * Creates revision n+1 and makes it current. Never overwrites an existing revision or the version in use.
   * `status` is the content status written in that same update; by default, what the new revision supports.
   * `data` may be a function that first places the revision's files in its folder and returns its fields, which
   * can name the revision id it receives (e.g. in its deliverables).
   */
  async createRevision(
    contentId: string, data: RevisionData | ((dir: string, revisionId: string) => Promise<RevisionData>), status?: ContentStatus,
  ): Promise<{ revision: Revision; dir: string }> {
    const c = await this.content(contentId);
    return withDiskLock(this.p(`.revisions-${c.id}.sqlite`), async () => {
      const n = ((await this.revisions(contentId)).at(-1)?.number ?? 0) + 1;
      const dir = this.revisionDir(c.campaignId, c.id, n);
      if (await exists(join(dir, "revision.json"))) throw new WorkspaceError("exists", `revision ${n} exists`);
      const id = newId("revision");
      const fields = typeof data === "function" ? await data(dir, id) : data;
      const revision = Revision.parse({ ...fields, id, contentId, number: n, createdAt: nowIso() });
      if (revision.editPlan) await writeJson(join(dir, "plan.json"), revision.editPlan);
      await writeJson(join(dir, "revision.json"), revision);
      await this.updateContent(contentId, (x) => ({ ...x, currentRevisionId: revision.id, status: status ?? settledContentStatus(revision) }));
      return { revision, dir };
    });
  }
  async updateRevision(contentId: string, revisionId: string, mutate: (r: Revision) => Revision): Promise<Revision> {
    const c = await this.content(contentId);
    const r = await this.revision(contentId, revisionId);
    return updateJson(join(this.revisionDir(c.campaignId, c.id, r.number), "revision.json"), Revision, mutate, { bumpVersion: false });
  }
  async revisionDirOf(contentId: string, revisionId: string): Promise<string> {
    const c = await this.content(contentId);
    const r = await this.revision(contentId, revisionId);
    return this.revisionDir(c.campaignId, c.id, r.number);
  }

  // ---------- calendar ----------
  async calendar() {
    return readJsonOr(this.p("calendar.json"), Calendar, Calendar.parse({ businessId: (await this.business()).id }));
  }
  async setCalendar(entries: Calendar["entries"], expectedVersion: number): Promise<Calendar> {
    return withDiskLock(this.p(".calendar.sqlite"), async () => {
      const b = await this.business();
      const prev = await this.calendar();
      if (expectedVersion !== prev.version) {
        throw new WorkspaceError("version_conflict", "El calendario cambió. Vuelve a leerlo y aplica tu propuesta sobre la última versión.", { current: prev });
      }
      const next = Calendar.parse({ businessId: b.id, entries, version: prev.version + 1 });
      const contents = new Map((await this.contents()).map((item) => [item.id, item]));
      const key = (entry: Calendar["entries"][number]) => `${entry.contentId}:${entry.platform}`;
      const published = new Map(prev.entries.filter(({ status }) => status === "published").map((entry) => [key(entry), entry]));
      const seen = new Set<string>();
      for (const entry of next.entries) {
        const id = key(entry);
        const content = contents.get(entry.contentId);
        if (seen.has(id)) throw new WorkspaceError("invalid", "El calendario contiene un contenido repetido para la misma plataforma.");
        seen.add(id);
        if (entry.status === "published" || published.has(id)) {
          if (JSON.stringify(published.get(id)) !== JSON.stringify(entry)) {
            throw new WorkspaceError("invalid", "El historial publicado requiere confirmación de la plataforma y no se cambia desde el calendario local.");
          }
          published.delete(id);
          continue;
        }
        if (!entry.format.trim() || !content || content.businessId !== b.id) {
          throw new WorkspaceError("invalid", `La entrada del calendario no coincide con un contenido elegible (${entry.contentId}).`);
        }
        const blocker = calendarEntryBlocker(entry, content);
        if (blocker) throw new WorkspaceError("invalid", `${blocker} (${entry.contentId})`);
      }
      if (published.size) throw new WorkspaceError("invalid", "Conserva las entradas publicadas al actualizar el calendario.");
      await writeJson(this.p("calendar.json"), next);
      return next;
    });
  }

  // ---------- jobs ----------
  async createJob(input: { type: JobType; input: Record<string, unknown>; compute?: ComputeTarget; idempotencyKey?: string }): Promise<{ job: Job; created: boolean }> {
    const b = await this.business();
    const key = input.idempotencyKey ?? `${input.type}:${b.id}:${createHash("sha256").update(JSON.stringify(input.input)).digest("hex").slice(0, 16)}`;
    return withDiskLock(this.p(".jobs.sqlite"), async () => {
      const existing = (await this.jobs()).findLast((j) => j.idempotencyKey === key && j.status !== "cancelled");
      if (existing) return { job: existing, created: false };
      const now = nowIso();
      const job = Job.parse({ id: newId("job"), businessId: b.id, type: input.type, status: "queued", compute: input.compute ?? "local", idempotencyKey: key, input: input.input, createdAt: now, updatedAt: now });
      await writeJson(this.p("jobs", `${job.id}.json`), job);
      return { job, created: true };
    });
  }
  job(id: string) { return readJson(this.p("jobs", `${id}.json`), Job); }
  async jobs(): Promise<Job[]> {
    if (!(await exists(this.p("jobs")))) return [];
    const files = (await readdir(this.p("jobs"))).filter((f) => f.endsWith(".json"));
    const list = await Promise.all(files.map((f) => readJson(this.p("jobs", f), Job)));
    return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async updateJob(id: string, patch: Partial<Omit<Job, "id" | "businessId" | "type" | "createdAt">>, expected?: { status: JobStatus; claimedBy?: string }): Promise<Job> {
    return withDiskLock(this.p(".jobs.sqlite"), () => updateJson(this.p("jobs", `${id}.json`), Job, async (j) => {
      if (expected && (expected.status !== j.status || (expected.claimedBy !== undefined && expected.claimedBy !== j.claimedBy))) {
        throw new WorkspaceError("version_conflict", `La tarea ${id} cambió de estado o de ejecutor.`);
      }
      if (patch.status && patch.status !== j.status && !canTransition(j.status, patch.status as JobStatus)) {
        throw new WorkspaceError("invalid_transition", `job ${id}: ${j.status} → ${patch.status}`);
      }
      const done = patch.status === "completed" || patch.status === "failed" || patch.status === "cancelled";
      if (patch.status === "queued" && (await this.jobs()).some((job) =>
        job.id !== j.id && job.idempotencyKey === j.idempotencyKey && job.status !== "failed" && job.status !== "cancelled")) {
        throw new WorkspaceError("version_conflict", "Ya existe otra tarea con los mismos insumos.");
      }
      return {
        ...j, ...patch, updatedAt: nowIso(),
        ...(done ? { finishedAt: nowIso(), claimedBy: undefined, leaseUntil: undefined } : {}),
        ...(patch.status === "queued" ? { finishedAt: undefined, error: undefined, result: undefined,
          progress: 0, progressLabel: undefined, claimedBy: undefined, leaseUntil: undefined } : {}),
      };
    }, { bumpVersion: false }));
  }

  // ---------- reports ----------
  async writeReport(name: string, markdown: string, details: Partial<Pick<Report, "kind" | "periodStart" | "periodEnd" | "metrics" | "recommendations">> = {}): Promise<Report> {
    if (!name.trim() || !markdown.trim()) throw new WorkspaceError("invalid", "El informe requiere título y contenido.");
    const id = newId("report");
    const businessId = (await this.business()).id;
    const report = Report.parse({
      ...details, id, businessId, kind: details.kind ?? "batch", title: name.trim(), markdownPath: `reports/${id}.md`, createdAt: nowIso(),
    });
    if (report.periodStart && report.periodEnd && Date.parse(report.periodStart) > Date.parse(report.periodEnd)) {
      throw new WorkspaceError("invalid", "El inicio del informe debe preceder a su fin.");
    }
    await writeText(this.p(report.markdownPath), markdown);
    await writeJson(this.p("reports", `${id}.json`), report);
    return report;
  }

  async reports(): Promise<Report[]> {
    const dir = this.p("reports");
    if (!(await exists(dir))) return [];
    const files = (await readdir(dir)).filter((file) => /^rpt_[0-9A-HJKMNP-TV-Z]{26}\.json$/.test(file));
    const reports = await Promise.all(files.map((file) => readJson(join(dir, file), Report)));
    return reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  }
}
