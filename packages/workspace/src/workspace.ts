import { createHash } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import {
  Brand,
  Business,
  Calendar,
  Campaign,
  ContentItem,
  Job,
  MediaAsset,
  Preferences,
  Revision,
  SourceFolder,
  StyleRule,
  Transcript,
  canTransition,
  newId,
  type ContentStatus,
  type JobStatus,
  type JobType,
  type ComputeTarget,
} from "@mos/schemas";
import { WorkspaceError, ensureInside, exists, listDirs, nowIso, readJson, readJsonOr, updateJson, withLock, writeJson } from "./fs.ts";

export function workspacesRoot(): string {
  return resolve(process.env.MOS_WORKSPACES_DIR ?? join(process.cwd(), "workspaces"));
}

const AssetList = z.array(MediaAsset);
const SourceList = z.array(SourceFolder);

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
    for (const d of ["brand", "music", "inventory/proxies", "inventory/contact-sheets", "inventory/transcripts", "campaigns", "jobs", "reports", "website"]) await mkdir(ws.p(d), { recursive: true });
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
  async addRule(rule: Omit<StyleRule, "id" | "createdAt" | "active"> & { active?: boolean }): Promise<StyleRule> {
    const full = StyleRule.parse({ ...rule, id: newId("rule"), createdAt: nowIso(), active: rule.active ?? true });
    await this.updatePreferences((p) => ({ ...p, rules: [...p.rules, full] }));
    return full;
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
    for (const s of await this.sources()) {
      try {
        ensureInside(s.path, absPath);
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
    return withLock(this.p("inventory", "assets.json"), async () => {
      const list = await this.assets();
      const bySha = new Map(list.map((a) => [a.sha256, a]));
      for (const it of items) {
        const prev = bySha.get(it.sha256);
        bySha.set(it.sha256, prev ? { ...prev, ...it, id: prev.id, derived: { ...prev.derived, ...it.derived }, analysis: it.analysis ?? prev.analysis } : it);
      }
      const next = AssetList.parse([...bySha.values()]);
      await writeJson(this.p("inventory", "assets.json"), next);
      return next;
    });
  }
  async updateAsset(id: string, mutate: (a: MediaAsset) => MediaAsset): Promise<MediaAsset> {
    return withLock(this.p("inventory", "assets.json"), async () => {
      const list = await this.assets();
      const i = list.findIndex((a) => a.id === id);
      if (i < 0) throw new WorkspaceError("not_found", `asset ${id}`);
      const next = MediaAsset.parse(mutate(structuredClone(list[i]!)));
      list[i] = next;
      await writeJson(this.p("inventory", "assets.json"), list);
      return next;
    });
  }
  async transcript(assetId: string): Promise<Transcript | null> {
    const f = this.p("inventory", "transcripts", `${assetId}.json`);
    return (await exists(f)) ? readJson(f, Transcript) : null;
  }

  // ---------- campaigns / contents / revisions ----------
  campaignDir(id: string) { return this.p("campaigns", id); }
  contentDir(campaignId: string, contentId: string) { return this.p("campaigns", campaignId, "contents", contentId); }
  revisionDir(campaignId: string, contentId: string, n: number) { return this.p("campaigns", campaignId, "contents", contentId, "revisions", String(n)); }

  async createCampaign(input: { title: string; objective: string; sourceAssetIds?: string[] }): Promise<Campaign> {
    const b = await this.business();
    const now = nowIso();
    const c = Campaign.parse({ id: newId("campaign"), businessId: b.id, title: input.title, objective: input.objective, sourceAssetIds: input.sourceAssetIds ?? [], createdAt: now, updatedAt: now });
    await writeJson(join(this.campaignDir(c.id), "campaign.json"), c);
    return c;
  }
  async campaigns(): Promise<Campaign[]> {
    const ids = await listDirs(this.p("campaigns"));
    return Promise.all(ids.map((id) => readJson(join(this.campaignDir(id), "campaign.json"), Campaign)));
  }
  campaign(id: string) { return readJson(join(this.campaignDir(id), "campaign.json"), Campaign); }
  updateCampaign(id: string, mutate: (c: Campaign) => Campaign) { return updateJson(join(this.campaignDir(id), "campaign.json"), Campaign, mutate); }

  async createContent(input: Pick<ContentItem, "campaignId" | "kind" | "title"> & Partial<Pick<ContentItem, "concept" | "platforms" | "copy">>): Promise<ContentItem> {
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
    return Promise.all(nums.map((n) => readJson(join(this.revisionDir(c.campaignId, c.id, n), "revision.json"), Revision)));
  }
  async revision(contentId: string, ref: string | number): Promise<Revision> {
    const r = (await this.revisions(contentId)).find((x) => x.id === ref || x.number === Number(ref));
    if (!r) throw new WorkspaceError("not_found", `revision ${ref} of ${contentId}`);
    return r;
  }
  /** Creates revision n+1. Never overwrites an existing revision. */
  async createRevision(contentId: string, data: Partial<Omit<Revision, "id" | "contentId" | "number" | "createdAt">>): Promise<{ revision: Revision; dir: string }> {
    const c = await this.content(contentId);
    return withLock(`rev:${contentId}`, async () => {
      const n = (await this.revisions(contentId)).length + 1;
      const dir = this.revisionDir(c.campaignId, c.id, n);
      if (await exists(join(dir, "revision.json"))) throw new WorkspaceError("exists", `revision ${n} exists`);
      const revision = Revision.parse({ ...data, id: newId("revision"), contentId, number: n, createdAt: nowIso() });
      await writeJson(join(dir, "revision.json"), revision);
      if (revision.editPlan) await writeJson(join(dir, "plan.json"), revision.editPlan);
      await this.updateContent(contentId, (x) => ({ ...x, currentRevisionId: revision.id }));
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
  calendar() { return readJsonOr(this.p("calendar.json"), Calendar, { businessId: "", entries: [], version: 1 } as unknown as Calendar); }
  async setCalendar(entries: Calendar["entries"]): Promise<Calendar> {
    const b = await this.business();
    const prev = await this.calendar();
    const cal = Calendar.parse({ businessId: b.id, entries, version: (prev.version ?? 0) + 1 });
    await writeJson(this.p("calendar.json"), cal);
    return cal;
  }

  // ---------- jobs ----------
  async createJob(input: { type: JobType; input: Record<string, unknown>; compute?: ComputeTarget; idempotencyKey?: string }): Promise<{ job: Job; created: boolean }> {
    const b = await this.business();
    const key = input.idempotencyKey ?? `${input.type}:${b.id}:${createHash("sha256").update(JSON.stringify(input.input)).digest("hex").slice(0, 16)}`;
    return withLock(`jobs:${this.slug}`, async () => {
      const existing = (await this.jobs()).find((j) => j.idempotencyKey === key && !["failed", "cancelled"].includes(j.status));
      if (existing) return { job: existing, created: false };
      const now = nowIso();
      const job = Job.parse({ id: newId("job"), businessId: b.id, type: input.type, status: "queued", compute: input.compute ?? "local", idempotencyKey: key, input: input.input, createdAt: now, updatedAt: now });
      await writeJson(this.p("jobs", `${job.id}.json`), job);
      return { job, created: true };
    });
  }
  job(id: string) { return readJson(this.p("jobs", `${id}.json`), Job); }
  async jobs(): Promise<Job[]> {
    const { readdir } = await import("node:fs/promises");
    if (!(await exists(this.p("jobs")))) return [];
    const files = (await readdir(this.p("jobs"))).filter((f) => f.endsWith(".json"));
    const list = await Promise.all(files.map((f) => readJson(this.p("jobs", f), Job)));
    return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async updateJob(id: string, patch: Partial<Omit<Job, "id" | "businessId" | "type" | "createdAt">>): Promise<Job> {
    return updateJson(this.p("jobs", `${id}.json`), Job, (j) => {
      if (patch.status && patch.status !== j.status && !canTransition(j.status, patch.status as JobStatus)) {
        throw new WorkspaceError("invalid_transition", `job ${id}: ${j.status} → ${patch.status}`);
      }
      const done = patch.status === "completed" || patch.status === "failed" || patch.status === "cancelled";
      return { ...j, ...patch, updatedAt: nowIso(), ...(done ? { finishedAt: nowIso() } : {}) };
    }, { bumpVersion: false });
  }

  // ---------- reports ----------
  async writeReport(name: string, markdown: string): Promise<string> {
    const f = this.p("reports", name.endsWith(".md") ? name : `${name}.md`);
    await mkdir(this.p("reports"), { recursive: true });
    await writeFile(f, markdown, "utf8");
    return f;
  }
}
