import { createHash } from "node:crypto";
import { join, resolve, posix, win32 } from "node:path";
import {
  Brand, Business, Calendar, Campaign, ContentItem, Job, MediaAsset, Preferences, Revision, type Deliverable,
} from "@mos/schemas";
import type { LocalChange, RemoteChange, WorkspaceAdapter, createApiClient } from "@mos/sync";
import { z } from "zod";
import {
  Workspace, WorkspaceError, exists, readJson, readJsonOr, withLock, workspacesRoot, writeJson,
} from "../../../packages/workspace/src/index.ts";
import { uploadRender } from "./upload.ts";

const schemas = { business: Business, brand: Brand, preferences: Preferences, calendar: Calendar,
  asset: MediaAsset, campaign: Campaign, content: ContentItem, revision: Revision, job: Job };
type Entity = keyof typeof schemas;
type Snapshot = { entity: Entity; id: string; data: LocalChange["data"]; file: string };
const Bases = z.record(z.string(), z.object({ version: z.number().int(), digest: z.string() }));
const assetList = z.array(MediaAsset);
const key = (item: Pick<LocalChange, "entity" | "id">) => item.entity + ":" + item.id;
const isWorkspaceEntity = (entity: LocalChange["entity"]): entity is Entity => Object.hasOwn(schemas, entity);

const relativePath = (path?: string) =>
  path && !posix.isAbsolute(path) && !win32.isAbsolute(path) && !path.split(/[\\/]/).includes("..") ? path : undefined;
const renderOutput = /^jobs\/job_[0-9A-HJKMNP-TV-Z]{26}\/\d+\/(?:preview\.mp4|final\.mp4|poster\.jpg|storyboard\/\d{2}\.jpg)$/;

function remoteFile(file?: Deliverable) {
  if (!file) return;
  return { ...file, path: undefined, location: file.objectKey ? "remote-only" : "local" };
}

function payload(entity: Entity, input: unknown): LocalChange["data"] {
  switch (entity) {
    case "asset": {
      const { originalPath, ...asset } = MediaAsset.parse(input);
      return { ...asset, derived: {}, location: asset.objectKey ? "remote-only" : "local" };
    }
    case "brand": {
      const brand = Brand.parse(input);
      return { ...brand, logoPath: relativePath(brand.logoPath) };
    }
    case "preferences": {
      const prefs = Preferences.parse(input);
      const { closingCard } = prefs.editing;
      return { ...prefs, editing: { ...prefs.editing,
        closingCard: { ...closingCard, assetPath: relativePath(closingCard.assetPath) } } };
    }
    case "revision": {
      const revision = Revision.parse(input);
      return { ...revision, preview: remoteFile(revision.preview), final: remoteFile(revision.final),
        posterPath: undefined, storyboardPaths: [] };
    }
    default:
      return schemas[entity].parse(input);
  }
}

function digest(entity: Entity, input: unknown) {
  const { version, updatedAt, ...data } = payload(entity, input);
  if (entity === "business") {
    // Registration assigns the organization and creation time.
    delete data.organizationId;
    delete data.createdAt;
  }
  const json = JSON.stringify(data, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value);
  return createHash("sha256").update(json).digest("hex");
}

async function snapshots(ws: Workspace): Promise<Map<string, Snapshot>> {
  const [{ business, brand, preferences }, calendar, assets, campaigns, contents, jobs] = await Promise.all([
    ws.bundle(), ws.calendar(), ws.assets(), ws.campaigns(), ws.contents(), ws.jobs(),
  ]);
  const b = business.id;
  const items = new Map<string, Snapshot>();
  const add = (entity: Entity, id: string, data: Snapshot["data"], file: string) => {
    const item = { entity, id, data, file };
    items.set(key(item), item);
  };
  add("business", b, business, ws.p("business.json"));
  add("brand", b, brand, ws.p("brand.json"));
  add("preferences", b, preferences, ws.p("preferences.json"));
  add("calendar", b, calendar.businessId ? calendar : Calendar.parse({ businessId: b }), ws.p("calendar.json"));
  for (const asset of assets) add("asset", asset.id, asset, ws.p("inventory", "assets.json"));
  for (const campaign of campaigns) add("campaign", campaign.id, campaign, join(ws.campaignDir(campaign.id), "campaign.json"));
  for (const content of contents) {
    add("content", content.id, content, join(ws.contentDir(content.campaignId, content.id), "content.json"));
    for (const revision of await ws.revisions(content.id)) {
      add("revision", revision.id, revision, join(ws.revisionDir(content.campaignId, content.id, revision.number), "revision.json"));
    }
  }
  for (const job of jobs) {
    if (job.type !== "analyze_reference" && job.type !== "delete_reference") add("job", job.id, job, ws.p("jobs", job.id + ".json"));
  }
  return items;
}

function localFile(remote: Deliverable | undefined, previous: Deliverable | undefined) {
  return remote && previous?.path && remote.id === previous.id && remote.sha256 === previous.sha256
    ? { ...remote, path: previous.path, location: remote.objectKey ? "synced" : "local" } : remote;
}

async function writeSnapshot(ws: Workspace, entity: Entity, data: unknown, current?: Snapshot, remoteData?: unknown) {
  const save = (file: string, value: unknown, beforeWrite?: () => Promise<void>) => withLock(file, async () => {
    const stored = await exists(file) ? await readJson(file, schemas[entity]) : undefined;
    if (stored && (!current || digest(entity, stored) !== digest(entity, current.data))) return false;
    await beforeWrite?.();
    await writeJson(file, value);
    return true;
  });
  switch (entity) {
    case "asset": {
      const remote = MediaAsset.parse(data);
      const file = ws.p("inventory", "assets.json");
      return withLock(file, async () => {
        const assets = await ws.assets();
        const previous = assets.find(({ id }) => id === remote.id);
        if (previous) {
          if (previous.originalPath && previous.sha256 !== remote.sha256) return false;
          if (!current || digest(entity, previous) !== digest(entity, current.data)) return false;
        }
        const sameSource = previous?.sha256 === remote.sha256;
        const originalPath = sameSource ? previous?.originalPath : undefined;
        const asset = { ...remote, originalPath, derived: sameSource ? previous?.derived ?? {} : {},
          location: originalPath && remote.objectKey ? "synced" : remote.location };
        await writeJson(file, assetList.parse([...assets.filter(({ id }) => id !== remote.id), asset]));
        return true;
      });
    }
    case "campaign": {
      const item = Campaign.parse(data);
      return save(join(ws.campaignDir(item.id), "campaign.json"), item);
    }
    case "content": {
      const item = ContentItem.parse(data);
      if (current && ContentItem.parse(current.data).campaignId !== item.campaignId) return false;
      return save(join(ws.contentDir(item.campaignId, item.id), "content.json"), item);
    }
    case "revision": {
      const item = Revision.parse(data);
      const remote = Revision.parse(remoteData);
      const content = await ws.content(item.contentId);
      const directory = ws.revisionDir(content.campaignId, content.id, item.number);
      const file = join(directory, "revision.json");
      if ((current && current.file !== file) || (!current && await exists(file))) return false;
      const previous = current && Revision.parse(current.data);
      const samePreview = item.preview?.id === previous?.preview?.id;
      const onDisk = async (path?: string) => path && renderOutput.test(path) && await exists(ws.p(path)) ? path : undefined;
      const renderFile = async (file?: Deliverable) => {
        const path = await onDisk(file?.path);
        return path && file ? { ...file, path } : undefined;
      };
      const storyboardPaths = (await Promise.all(remote.storyboardPaths.map(onDisk))).filter((path) => path !== undefined);
      return save(file, Revision.parse({
        ...item,
        preview: localFile(item.preview, await renderFile(remote.preview) ?? previous?.preview),
        final: localFile(item.final, await renderFile(remote.final) ?? previous?.final),
        posterPath: await onDisk(remote.posterPath) ?? (samePreview ? previous?.posterPath : undefined),
        storyboardPaths: samePreview && !remote.storyboardPaths.length ? previous?.storyboardPaths ?? [] : storyboardPaths,
      }), item.editPlan && (() => writeJson(join(directory, "plan.json"), item.editPlan)));
    }
    case "job": {
      const item = Job.parse(data);
      return save(ws.p("jobs", item.id + ".json"), item);
    }
    case "brand": {
      if (!current) return false;
      const next = Brand.parse(data);
      const local = Brand.parse(current.data).logoPath;
      return save(current.file, { ...next, logoPath: next.logoPath ?? (relativePath(local) ? undefined : local) });
    }
    case "preferences": {
      if (!current) return false;
      const next = Preferences.parse(data);
      const local = Preferences.parse(current.data).editing.closingCard.assetPath;
      next.editing.closingCard.assetPath ??= relativePath(local) ? undefined : local;
      return save(current.file, next);
    }
    default: {
      if (!current) return false;
      if (entity === "business" && Business.parse(data).slug !== ws.slug) return false;
      return save(current.file, data);
    }
  }
}

export function createSyncAdapter({ workspaceDir, stateFile }: { workspaceDir?: string; stateFile?: string } = {}) {
  const root = workspaceDir ? resolve(workspaceDir) : workspacesRoot();
  const open = (id: string) => Workspace.open(id, root);
  const statePath = (ws: Workspace) => stateFile ?? ws.p(".sync", "bases.json");
  const bases = (ws: Workspace) => readJsonOr(statePath(ws), Bases, {});
  const adapter: WorkspaceAdapter = {
    async collectChanges(id) {
      const ws = await open(id);
      const [local, known] = await Promise.all([snapshots(ws), bases(ws)]);
      return [...local.values()].flatMap((record) => {
        if (record.entity === "job") return [];
        const base = known[key(record)];
        return base?.digest === digest(record.entity, record.data) ? [] : [{
          entity: record.entity, id: record.id, expectedVersion: base?.version ?? null,
          data: payload(record.entity, record.data),
        }];
      });
    },
    async acknowledge(id, applied) {
      const ws = await open(id);
      const known = await bases(ws);
      for (const { sent, version } of applied) {
        const entity = sent.entity as Entity;
        known[key(sent)] = { version, digest: digest(entity, sent.data) };
      }
      await writeJson(statePath(ws), known);
    },
    async resolveConflict(id, change, choice) {
      const { entity, version } = change;
      if (!isWorkspaceEntity(entity) || entity === "job") throw new Error("El registro se resuelve en su entidad de origen.");
      const ws = await open(id);
      const [local, known] = await Promise.all([snapshots(ws), bases(ws)]);
      const ref = key(change);
      const current = local.get(ref);
      if (!current || (known[ref] && known[ref].version > version)) throw new Error("El estado local cambió. Vuelve a sincronizar.");
      const incoming = payload(entity, change.data);
      if (choice === "local") {
        if (entity === "asset") {
          const remote = MediaAsset.parse(incoming);
          const original = MediaAsset.parse(current.data);
          if (remote.objectKey && remote.sha256 !== original.sha256) {
            throw new Error("El original remoto pertenece a otro archivo. Conserva ambos con identificadores distintos.");
          }
          if (remote.objectKey && !await writeSnapshot(ws, entity, { ...original, objectKey: remote.objectKey, fileName: remote.fileName,
            sizeBytes: remote.sizeBytes, kind: remote.kind, probe: remote.probe, location: remote.location }, current)) {
            throw new Error("El recurso local cambió durante la resolución.");
          }
        }
        if (entity === "revision") {
          const localRevision = Revision.parse(current.data);
          const remoteRevision = Revision.parse(incoming);
          const immutable = ({ editPlan, contentId, number, createdAt }: Revision) => ({ editPlan, contentId, number, createdAt });
          if (digest(entity, { ...remoteRevision, ...immutable(localRevision) }) !== digest(entity, remoteRevision)) {
            throw new Error("El plan local requiere una revisión nueva para conservar el historial.");
          }
        }
      } else if (!await writeSnapshot(ws, entity, incoming, current, change.data)) {
        throw new Error("El registro local cambió o el archivo remoto sustituiría un original.");
      }
      known[ref] = { version, digest: digest(entity, incoming) };
      await writeJson(statePath(ws), known);
    },
    async applyRemoteChanges(id, changes) {
      const find = (entity: RemoteChange["entity"]) => changes.find((change) => change.entity === entity);
      const businessChange = find("business");
      let created = false;
      const ws = await open(id).catch(async (error: unknown) => {
        if (!(error instanceof WorkspaceError) || error.code !== "not_found" || !businessChange) throw error;
        const business = Business.parse(businessChange.data);
        if (business.id !== id) throw error;
        const brand = find("brand");
        const preferences = find("preferences");
        const workspace = await Workspace.create({
          business, brand: brand && Brand.parse(brand.data), preferences: preferences && Preferences.parse(preferences.data),
        }, root);
        created = true;
        return workspace;
      });
      const [local, known] = await Promise.all([snapshots(ws), bases(ws)]);
      const conflicts = [];
      for (const item of changes) {
        // Rules and deliverables are carried in their parent snapshots.
        if (!isWorkspaceEntity(item.entity)) continue;
        const { entity, version } = item;
        const ref = key(item);
        const base = known[ref];
        if (base && version < base.version) continue;
        const incoming = payload(entity, item.data);
        const next = digest(entity, incoming);
        const current = local.get(ref);
        const localDigest = current && digest(entity, current.data);
        if (base && version === base.version && localDigest !== next && next === base.digest) continue;
        const dirty = !created && current && localDigest !== next && localDigest !== base?.digest;
        if (dirty || !(await writeSnapshot(ws, entity, incoming, current, item.data))) {
          conflicts.push({ entity, id: item.id, current: { ...item.data, version } });
          continue;
        }
        known[ref] = { version, digest: next };
      }
      if (changes.length) await writeJson(statePath(ws), known);
      return conflicts;
    },
  };

  return Object.assign(adapter, {
    async publishLocalRenders(id: string, client: ReturnType<typeof createApiClient>) {
      const ws = await open(id);
      const known = await bases(ws);
      let uploaded = 0;
      for (const content of await ws.contents()) {
        for (const revision of await ws.revisions(content.id)) {
          const base = known[key({ entity: "revision", id: revision.id })];
          if (base?.digest !== digest("revision", revision)) continue;
          for (const kind of ["preview", "final"] as const) {
            const deliverable = revision[kind];
            if (!deliverable?.path || deliverable.objectKey || !await exists(ws.p(deliverable.path))) continue;
            const published = await uploadRender(client, {
              businessId: id, workspaceDir: ws.dir, deliverable,
              posterPath: kind === "preview" ? revision.posterPath : undefined,
            });
            if (!published.objectKey) continue;
            await ws.updateRevision(content.id, revision.id, (current) => {
              if (current[kind]?.id !== deliverable.id || current[kind]?.sha256 !== deliverable.sha256) {
                throw new Error("La revisión cambió durante la subida.");
              }
              return { ...current, [kind]: published };
            });
            uploaded++;
          }
        }
      }
      return uploaded;
    },
  });
}
