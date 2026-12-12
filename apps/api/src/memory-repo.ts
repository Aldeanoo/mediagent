import { ANALYTICS_EXTENSION_NAME, Device, type DeviceMetadata, Job, Notification, newId } from "@mos/schemas";
import { addSeconds, transition } from "./queue.ts";
import { entities, type AnyRow, type Claim, type Entity, type EntityData, type LinkedDevice, type ListPage, type PendingLink,
  type Repo, type Row, type Transaction } from "./repo.ts";

interface State {
  rows: Map<string, AnyRow>;
  organizations: Map<string, Set<string>>;
  links: Map<string, PendingLink>;
  devices: Map<string, LinkedDevice & { pairedAt?: string; revokedAt?: string; lastSeenAt?: string }>;
  leaseSeconds: Map<string, number>;
}

const key = (entity: Entity, id: string) => entity + ":" + id;
const getOrganization = (row: AnyRow) => row.entity === "business" ? row.data.organizationId : undefined;
/** Rows may have been stored in an older shape. Every read returns them parsed, like the Postgres repo does. */
const decode = <E extends Entity>(row: AnyRow | undefined) =>
  row && ({ ...row, data: entities[row.entity].parse(row.data) } as unknown as Row<E>);
const time = (stamp: string) => Date.parse(stamp) + Number("0." + (stamp.match(/\.\d{3}(\d+)/)?.[1] ?? "0"));

class MemoryTransaction implements Transaction {
  constructor(private state: State, private clock: () => number) {}

  async now(): Promise<string> { return new Date(this.clock()).toISOString(); }

  async businessIds(userId: string) {
    return [...this.state.rows.values()].filter((row) => {
      const org = getOrganization(row);
      return org && this.state.organizations.get(org)?.has(userId);
    }).map((row) => row.id);
  }

  async isMember(userId: string, organizationId: string) {
    return this.state.organizations.get(organizationId)?.has(userId) ?? false;
  }

  async createOrganization(id: string, _name: string, userId: string) {
    this.state.organizations.set(id, new Set([userId]));
  }

  async get<E extends Entity>(entity: E, id: string) {
    return decode<E>(this.state.rows.get(key(entity, id)));
  }

  async list<E extends Entity>(entity: E, businessIds: string[], since?: string, until?: string, page?: ListPage) {
    const rows = [...this.state.rows.values()].filter((row) => row.entity === entity
      && businessIds.includes(row.businessId) && (!since || time(row.updatedAt) > time(since))
      && (!until || time(row.updatedAt) <= time(until))
      && (!page?.after || (page.order === "updatedAt" && page.afterStamp
        ? (page.descending ? row.updatedAt < page.afterStamp || (row.updatedAt === page.afterStamp && row.id < page.after)
          : row.updatedAt > page.afterStamp || (row.updatedAt === page.afterStamp && row.id > page.after))
        : row.id > page.after)));
    if (!page) return rows.map((row) => decode<E>(row)!);
    if (page.order === "updatedAt") {
      rows.sort((a, b) => {
        const order = a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id);
        return page.descending ? -order : order;
      });
    } else {
      rows.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    }
    return rows.slice(0, page.limit).map((row) => decode<E>(row)!);
  }

  async latestWebsiteBuildJob(businessId: string) {
    const rows = await this.list("job", [businessId]);
    return rows.filter(({ data }) => data.type === "build_website")
      .sort((a, b) => b.data.createdAt.localeCompare(a.data.createdAt) || b.id.localeCompare(a.id))[0];
  }

  async put<E extends Entity>(entity: E, id: string, businessId: string, data: EntityData<E>, expectedVersion: number | null) {
    const current = await this.get(entity, id);
    if ((current?.version ?? null) !== expectedVersion || (current && current.businessId !== businessId)) return;
    const job = entity === "job" ? Job.parse(data) : undefined;
    if (job && (await this.list("job", [businessId])).some((row) =>
      row.id !== id && row.data.idempotencyKey === job.idempotencyKey)) return;
    const version = (expectedVersion ?? 0) + 1;
    const row = {
      entity, id, businessId, version, updatedAt: await this.now(),
      data: "version" in data ? { ...data, version } : data,
    } as Row<E>;
    this.state.rows.set(key(entity, id), row as AnyRow);
    if (job) {
      const old = current && Job.parse(current.data);
      const titles = { completed: "Trabajo completado", failed: "Trabajo fallido" };
      if (job.status !== old?.status && Object.hasOwn(titles, job.status)) {
        const notification = Notification.parse({
          id: newId("notification"), businessId, jobId: job.id, title: titles[job.status as keyof typeof titles],
          body: job.error?.message ?? job.type, createdAt: row.updatedAt,
        });
        await this.put("notification", notification.id, businessId, notification, null);
      }
    }
    return row;
  }

  async createJob(job: Job): Promise<Job> {
    const existing = (await this.list("job", [job.businessId])).find((row) => row.data.idempotencyKey === job.idempotencyKey);
    if (existing) return existing.data;
    const saved = await this.put("job", job.id, job.businessId, job, null);
    if (!saved) throw new Error("Duplicate job ID");
    return saved.data;
  }

  async claimJob(claim: Claim): Promise<Job | null> {
    const now = await this.now();
    const device = [...this.state.devices.values()].find(({ id }) => id === claim.worker);
    if (!device || device.revokedAt || !claim.businessIds.includes(device.businessId)) return null;
    device.lastSeenAt = now;
    if (claim.capabilities) device.capabilities = claim.capabilities;
    if (claim.metadata) device.metadata = { ...(device.metadata ?? {}), ...claim.metadata };
    const jobs = (await this.list("job", claim.businessIds)).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    for (let row of jobs) {
      let job = row.data;
      if (!claim.types.includes(job.type) || job.compute !== "local") continue;
      if (job.input.deviceId !== undefined && job.input.deviceId !== claim.worker) continue;
      const expired = job.status === "processing" && job.leaseUntil && Date.parse(job.leaseUntil) <= Date.parse(now);
      const retry = job.status === "failed" && job.error?.retryable && job.attempts < job.maxAttempts;
      if (job.status !== "queued" && !expired && !retry) continue;
      if (job.attempts >= job.maxAttempts) {
        await this.put("job", job.id, job.businessId, {
          ...transition(job, "failed"), claimedBy: undefined, leaseUntil: undefined, updatedAt: now, finishedAt: now,
          error: { code: "lease_expired", message: "Se agotaron los intentos del trabajo.", retryable: false },
        }, row.version);
        continue;
      }
      if (job.status !== "queued") {
        job = { ...transition(job, "queued"), updatedAt: now, claimedBy: undefined, leaseUntil: undefined };
        row = (await this.put("job", job.id, job.businessId, job, row.version))!;
      }
      job = {
        ...transition(job, "processing"), attempts: job.attempts + 1, progress: 0,
        claimedBy: claim.worker, leaseUntil: addSeconds(now, claim.leaseSeconds), updatedAt: now,
        finishedAt: undefined, error: undefined, progressLabel: undefined,
      };
      this.state.leaseSeconds.set(job.id, claim.leaseSeconds);
      return (await this.put("job", job.id, job.businessId, job, row.version))!.data;
    }
    return null;
  }

  async heartbeat(row: Row<"job">, progress: number, label: string | undefined, now: string) {
    const device = [...this.state.devices.values()].find(({ id }) => id === row.data.claimedBy);
    if (device && !device.revokedAt) device.lastSeenAt = now;
    return this.put("job", row.id, row.businessId, {
      ...row.data, progress, progressLabel: label ?? row.data.progressLabel, updatedAt: now,
      leaseUntil: addSeconds(now, this.state.leaseSeconds.get(row.id) ?? 300),
    }, row.version);
  }

  async device(hash: string) {
    const device = this.state.devices.get(hash);
    return device?.revokedAt ? undefined : device;
  }

  async activeDevice(id: string, businessId: string) {
    const device = await this.deviceById(id);
    return !!device && device.businessId === businessId && !device.revokedAt;
  }

  private deviceSchema(device: LinkedDevice & { pairedAt?: string; revokedAt?: string; lastSeenAt?: string }) {
    const kind = device.kind ?? (device.name === ANALYTICS_EXTENSION_NAME ? "extension" : "worker");
    const onlineWindowMs = kind === "extension" ? 86_400_000 : 180_000;
    const activityStamp = [device.lastSeenAt, device.metadata?.lastIngestAt, device.metadata?.lastReadAt]
      .filter((value): value is string => Boolean(value))
      .sort()
      .at(-1);
    return Device.parse({
      ...device,
      kind,
      businessIds: [device.businessId],
      pairedAt: device.pairedAt,
      workerOnline: !device.revokedAt && !!activityStamp && Date.parse(activityStamp) > this.clock() - onlineWindowMs,
    });
  }

  async devices(businessId: string) {
    return [...this.state.devices.values()].filter((item) => item.businessId === businessId).map((item) => this.deviceSchema(item));
  }

  async deviceById(id: string) {
    const item = [...this.state.devices.values()].find((device) => device.id === id);
    return item && { ...this.deviceSchema(item), businessId: item.businessId };
  }

  async touchDevice(id: string, businessId: string, patch?: { metadata?: DeviceMetadata }) {
    const item = [...this.state.devices.values()].find((device) => device.id === id && device.businessId === businessId && !device.revokedAt);
    if (!item) return;
    item.lastSeenAt = await this.now();
    if (patch?.metadata) {
      const cleaned = Object.fromEntries(Object.entries(patch.metadata).filter(([, v]) => v !== undefined));
      item.metadata = { ...(item.metadata ?? {}), ...cleaned };
    }
  }

  async revokeDevice(id: string) {
    const item = [...this.state.devices.values()].find((device) => device.id === id);
    if (!item) return;
    if (item.revokedAt) return this.deviceSchema(item);
    item.revokedAt = await this.now();
    for (const row of await this.list("job", [item.businessId])) {
      if (row.data.status !== "processing" || row.data.claimedBy !== id) continue;
      await this.put("job", row.id, row.businessId, { ...row.data, leaseUntil: item.revokedAt, updatedAt: item.revokedAt }, row.version);
    }
    return this.deviceSchema(item);
  }

  async addLink(link: PendingLink) {
    if (this.state.links.has(link.hash)) return false;
    this.state.links.set(link.hash, link);
    return true;
  }

  async redeemLink(hash: string, now: string, input: Omit<LinkedDevice, "businessId">) {
    const link = this.state.links.get(hash);
    if (!link || Date.parse(link.expiresAt) <= Date.parse(now)) return;
    this.state.links.delete(hash);
    const kind = input.kind ?? (input.name === ANALYTICS_EXTENSION_NAME ? "extension" : "worker");
    const device = { ...input, kind, businessId: link.businessId, pairedAt: now, lastSeenAt: now };
    this.state.devices.set(device.tokenHash, device);
    return device;
  }
}

export class MemoryRepo implements Repo {
  private state: State = {
    rows: new Map(), organizations: new Map(), links: new Map(), devices: new Map(), leaseSeconds: new Map(),
  };
  private pending = Promise.resolve();
  private lastStamp = 0;

  constructor(private clock: () => number = Date.now) {}

  run<T>(operation: (tx: Transaction) => Promise<T>, _options?: { pull?: boolean }): Promise<T> {
    const result = this.pending.then(async () => {
      const snapshot = structuredClone(this.state);
      const tx = new MemoryTransaction(snapshot, () => {
        this.lastStamp = Math.max(this.clock(), this.lastStamp + 1);
        return this.lastStamp;
      });
      const value = await operation(tx);
      this.state = snapshot;
      return structuredClone(value);
    });
    this.pending = result.then(() => undefined, () => undefined);
    return result;
  }
}
