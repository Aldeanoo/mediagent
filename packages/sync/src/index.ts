import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { BusinessId, IsoDate, SyncChange, SyncPullResponse, SyncPushResponse } from "@mos/schemas";
import lockfile from "proper-lockfile";
import { z } from "zod";
import { createApiClient, type ApiOptions } from "./api.ts";

export { ApiClientError, createApiClient, type ApiOptions } from "./api.ts";

export type LocalChange = z.output<typeof SyncChange>;
type PullResponse = z.output<typeof SyncPullResponse>;
type PushResponse = z.output<typeof SyncPushResponse>;
export type RemoteChange = PullResponse["changes"][number];
export type SyncConflict = PushResponse["conflicts"][number];
export type AppliedChange = PushResponse["applied"][number];
export type SyncResolution = "local" | "remote";

export interface WorkspaceAdapter {
  /** Return changed snapshots with the last acknowledged server version, or null for a new record. */
  collectChanges(businessId: string): Promise<readonly LocalChange[]>;
  /** Persist remote bases for the exact submitted snapshots. Preserve any edits made since collection. */
  acknowledge(businessId: string, applied: readonly (AppliedChange & { sent: LocalChange })[]): Promise<void>;
  /** Apply snapshots idempotently and return records protected by a local edit. */
  applyRemoteChanges(businessId: string, changes: readonly RemoteChange[]): Promise<readonly SyncConflict[]>;
  resolveConflict?(businessId: string, change: RemoteChange, choice: SyncResolution): Promise<void>;
}

const QueueFile = z.object({
  businessId: BusinessId,
  baseUrl: z.url(),
  cursor: IsoDate.optional(),
  pending: z.array(SyncChange),
});

type Queue = z.output<typeof QueueFile>;
export interface SyncOptions extends ApiOptions {
  businessId: string;
  queueFile: string;
  adapter: WorkspaceAdapter;
  /** This adapter returns every pending local change, including edits made since a failed push. */
  workspaceAuthoritative?: boolean;
}

const reference = (change: { entity: string; id: string }) => change.entity + ":" + change.id;
/** Largest push the API accepts. */
const BATCH_SIZE = 500;
/** Send order: each change after the records it needs. A content, its versions and their files share a rank. */
const RANK: Record<LocalChange["entity"], number> = {
  business: 0, brand: 1, preferences: 2, asset: 3, campaign: 4, content: 5, revision: 5, deliverable: 5, job: 6, calendar: 7, rule: 8,
};
const UNIT_ORDER: readonly LocalChange["entity"][] = ["content", "revision", "deliverable"];

interface Planned {
  change: LocalChange;
  /** The content, version or record this change travels with. A refusal holds back the rest of its unit. */
  unit: string;
}

/**
 * Split pending changes into pushes the API checks on their own. A content travels in the same push as its versions and
 * their files, since the API checks the versions it points at once that push is in place, and a confirmed date travels
 * after every content. The queue order does not matter: a change edited again keeps its old place in the queue.
 */
export function planBatches(changes: readonly LocalChange[], size = BATCH_SIZE): LocalChange[][] {
  return plan(changes, size).map((batch) => batch.map(({ change }) => change));
}

/**
 * A unit larger than a push starts with the content and the versions it points at, with their files: the API stores a
 * version only under a stored content and accepts the pointer once those versions are in the same push or stored. The
 * other versions follow, each before its files.
 */
function orderUnit(unit: readonly LocalChange[]): LocalChange[] {
  const content = unit.find((change) => change.entity === "content");
  const chosen = new Set<unknown>(content ? [content.data.inUseRevisionId, content.data.pendingUseRevisionId].filter((id) => typeof id === "string") : []);
  const lead = (change: LocalChange) => change.entity === "content"
    || (change.entity === "revision" && chosen.has(change.id))
    || (change.entity === "deliverable" && chosen.has(change.data.revisionId));
  return unit.toSorted((a, b) => Number(lead(b)) - Number(lead(a)) || UNIT_ORDER.indexOf(a.entity) - UNIT_ORDER.indexOf(b.entity));
}

function plan(changes: readonly LocalChange[], size: number): Planned[][] {
  const contentOfRevision = new Map<string, string>();
  for (const change of changes) {
    if (change.entity === "revision" && typeof change.data.contentId === "string") contentOfRevision.set(change.id, change.data.contentId);
  }
  const unitOf = (change: LocalChange): string => {
    const { entity, id, data } = change;
    if (entity === "content") return "content:" + id;
    if (entity === "revision" && typeof data.contentId === "string") return "content:" + data.contentId;
    if (entity === "deliverable" && typeof data.revisionId === "string") {
      const contentId = contentOfRevision.get(data.revisionId);
      return contentId ? "content:" + contentId : "revision:" + data.revisionId;
    }
    return reference(change);
  };
  const units = new Map<string, LocalChange[]>();
  for (const change of changes.toSorted((a, b) => RANK[a.entity] - RANK[b.entity])) {
    const key = unitOf(change);
    units.set(key, [...units.get(key) ?? [], change]);
  }
  const batches: Planned[][] = [];
  let batch: Planned[] = [];
  for (const [key, unit] of units) {
    if (batch.length && batch.length + unit.length > size) {
      batches.push(batch);
      batch = [];
    }
    for (const change of orderUnit(unit)) {
      batch.push({ change, unit: key });
      if (batch.length === size) {
        batches.push(batch);
        batch = [];
      }
    }
  }
  if (batch.length) batches.push(batch);
  return batches;
}

/** Exchange versioned changes for one business through a workspace adapter. */
export class SyncClient {
  private readonly call: ReturnType<typeof createApiClient>;
  private readonly file: string;
  private readonly businessId: string;
  private readonly baseUrl: string;

  constructor(private options: SyncOptions) {
    this.businessId = BusinessId.parse(options.businessId);
    this.baseUrl = new URL(options.baseUrl).origin;
    this.file = resolve(options.queueFile);
    this.call = createApiClient(options);
  }

  private async withQueue<T>(fn: (queue: Queue) => Promise<T>): Promise<T> {
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
    const unlock = await lockfile.lock(this.file, {
      realpath: false, stale: 60_000, retries: { retries: 5, minTimeout: 100, maxTimeout: 500 },
    });
    try {
      let queue: Queue = { businessId: this.businessId, baseUrl: this.baseUrl, pending: [] };
      try {
        queue = QueueFile.parse(JSON.parse(await readFile(this.file, "utf8")));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      if (queue.businessId !== this.businessId || queue.baseUrl !== this.baseUrl) {
        throw new Error("La cola de sincronización pertenece a otro negocio o servidor.");
      }
      return await fn(queue);
    } finally {
      await unlock();
    }
  }

  private async save(queue: Queue) {
    const temporary = this.file + "." + randomUUID() + ".tmp";
    try {
      await writeFile(temporary, JSON.stringify(queue, null, 2) + "\n", { mode: 0o600, flag: "wx" });
      if (process.platform !== "win32") await chmod(temporary, 0o600);
      await rename(temporary, this.file);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  private async pushQueue(queue: Queue, changes: readonly LocalChange[]): Promise<PushResponse> {
    const pending = new Map(queue.pending.map((change) => [reference(change), change]));
    for (const input of changes) {
      const change = SyncChange.parse(input);
      pending.set(reference(change), change);
    }
    queue.pending = [...pending.values()];
    if (queue.pending.length === 0) return { applied: [], conflicts: [] };
    await this.save(queue);
    const result: PushResponse = { applied: [], conflicts: [] };
    // Units with a change the API refused on its own: the rest of such a unit needs it and stays pending with it.
    const held = new Set<string>();
    for (const planned of plan(queue.pending, BATCH_SIZE)) {
      const batch = planned.filter(({ unit }) => !held.has(unit)).map(({ change }) => change);
      if (!batch.length) continue;
      const response = await this.call("syncPush", { body: { businessId: this.businessId, changes: batch } });
      const unitOf = new Map(planned.map(({ change, unit }) => [reference(change), unit]));
      const sent = new Map(batch.map((change) => [reference(change), change]));
      const applied = response.applied.map((change) => {
        const candidate = sent.get(reference(change));
        if (!candidate) throw new Error("La API confirmó un cambio que no se envió.");
        return { ...change, sent: candidate };
      });
      if (applied.length) {
        await this.options.adapter.acknowledge(this.businessId, applied);
        for (const change of applied) pending.delete(reference(change));
        queue.pending = [...pending.values()];
        await this.save(queue);
      }
      result.applied.push(...response.applied);
      result.conflicts.push(...response.conflicts);
      // A version conflict waits for the person to resolve it, and later batches can depend on that record: stop here.
      // A refusal with a reason is isolated by the API, which applied the rest: keep sending the other units.
      if (response.conflicts.some((conflict) => !conflict.reason)) break;
      for (const conflict of response.conflicts) {
        const unit = unitOf.get(reference(conflict));
        if (!unit || !sent.has(reference(conflict))) throw new Error("La API rechazó un cambio que no se envió.");
        held.add(unit);
      }
    }
    return result;
  }

  private async readRemote(since?: string): Promise<PullResponse> {
    const query = { businessId: this.businessId, since, limit: "250" };
    let response = await this.call("syncPull", { query });
    const { cursor, changes } = response;
    const seen = new Set<string>();
    while (response.nextPage) {
      const page = response.nextPage;
      if (seen.has(page)) throw new Error("La API repitió un cursor de página.");
      seen.add(page);
      response = await this.call("syncPull", { query: { ...query, page } });
      if (response.cursor !== cursor) throw new Error("La API cambió el intervalo durante la sincronización.");
      changes.push(...response.changes);
    }
    return { cursor, changes };
  }

  private async pullQueue(queue: Queue, since?: string) {
    const response = await this.readRemote(since ?? queue.cursor);
    const pending = new Set(queue.pending.map(reference));
    const applicable = response.changes.filter((change) => !pending.has(reference(change)));
    const conflicts: SyncConflict[] = response.changes.filter((change) => pending.has(reference(change))).map((change) => ({
      entity: change.entity, id: change.id, current: { ...change.data, version: change.version },
    }));
    conflicts.push(...await this.options.adapter.applyRemoteChanges(this.businessId, applicable));
    if (!conflicts.length && (since === undefined || !queue.cursor)) {
      queue.cursor = response.cursor;
      await this.save(queue);
    }
    return { ...response, conflicts };
  }

  push(changes: readonly LocalChange[] = []): Promise<PushResponse> {
    return this.withQueue((queue) => this.pushQueue(queue, changes));
  }

  pull(since?: string) {
    return this.withQueue((queue) => this.pullQueue(queue, since));
  }

  resolve(target: { entity: LocalChange["entity"]; id: string; version: number; choice: SyncResolution }) {
    return this.withQueue(async (queue) => {
      if (!this.options.adapter.resolveConflict) throw new Error("Este adaptador no admite la resolución explícita.");
      const { changes } = await this.readRemote();
      const remote = changes.find((change) => reference(change) === reference(target));
      if (!remote || remote.version !== target.version) {
        throw new Error("La versión remota cambió. Vuelve a sincronizar para revisar el conflicto.");
      }
      await this.options.adapter.resolveConflict(this.businessId, remote, target.choice);
      queue.pending = queue.pending.filter((change) => reference(change) !== reference(target));
      await this.save(queue);
    });
  }

  sync() {
    return this.withQueue(async (queue) => {
      const initial = this.options.workspaceAuthoritative && !queue.cursor && !queue.pending.length
        ? await this.pullQueue(queue) : undefined;
      if (initial?.conflicts.length) return { push: { applied: [], conflicts: [] } as PushResponse, pull: initial };
      const changes = await this.options.adapter.collectChanges(this.businessId);
      if (this.options.workspaceAuthoritative) queue.pending = [];
      const push = await this.pushQueue(queue, changes);
      const pull = await this.pullQueue(queue);
      if (initial) {
        const received = new Map([...initial.changes, ...pull.changes].map((change) => [reference(change), change]));
        pull.changes = [...received.values()];
      }
      return { push, pull };
    });
  }
}
