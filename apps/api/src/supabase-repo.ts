import type { SupabaseClient } from "@supabase/supabase-js";
import { ANALYTICS_EXTENSION_NAME, type DeviceMetadata, Job } from "@mos/schemas";
import { columns, decodeDevice, tables, type DeviceRow } from "./postgres-repo.ts";
import { addSeconds } from "./queue.ts";
import {
  entities, type Claim, type Entity, type EntityData, type LinkedDevice, type ListPage, type PendingLink,
  type Repo, type Row, type Transaction,
} from "./repo.ts";

type DbValue = Record<string, unknown> & { id: string; business_id?: string; lease_seconds?: number };
type Operation =
  | { op: "organization"; id: string; name: string; userId: string }
  | { op: "check"; entity: Entity; id: string; expected: number | null; leaseUntil?: string }
  | { op: "put"; entity: Entity; id: string; businessId: string; data: EntityData<Entity>; expected: number | null }
  | { op: "active_device"; id: string; businessId: string }
  | { op: "heartbeat_device"; id: string };

type RestResult<T> = { data: T | null; error: { code?: string } | null };
const key = (entity: Entity, id: string) => entity + ":" + id;

const DEVICE_COLUMNS = "id,name,kind,business_id,paired_at,last_seen_at,revoked_at,updated_at,capabilities,metadata";
const LEGACY_DEVICE_COLUMNS = "id,name,business_id,last_seen_at,revoked_at,updated_at,capabilities";

function isMissingColumnError(error: { code?: string } | null | undefined) {
  return error?.code === "42703" || error?.code === "PGRST204";
}

function cleanMetadata(metadata?: DeviceMetadata): Record<string, unknown> | undefined {
  if (!metadata) return undefined;
  const entries = Object.entries(metadata).filter(([, value]) => value !== undefined);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function unwrap<T>(result: RestResult<T>): T | null {
  if (result.error) {
    throw Object.assign(new Error("Supabase request failed"), { code: result.error.code || "supabase_unavailable" });
  }
  return result.data;
}

function readRow<E extends Entity>(entity: E, row: DbValue | null): Row<E> | undefined {
  if (!row) return;
  const { component, version, stamp, scope, payload } = columns(entity);
  const number = Number(row[version]);
  if (component && number === 0) return;
  return {
    id: row.id, businessId: String(row[scope]), version: number, updatedAt: String(row[stamp]),
    data: entities[entity].parse(row[payload]) as EntityData<E>,
  };
}

class SupabaseTransaction implements Transaction {
  readonly operations: Operation[] = [];
  private readonly staged = new Map<string, Row<Entity>>();
  private readonly locked = new Set<string>();

  constructor(private client: SupabaseClient, private pull: boolean) {}

  async now(): Promise<string> {
    const timestamp = unwrap(await this.client.rpc("mos_clock", { p_pull: this.pull }));
    if (typeof timestamp !== "string") throw new Error("Missing database timestamp");
    return timestamp;
  }

  async businessIds(userId: string) {
    const memberships = unwrap(await this.client.from("members").select("organization_id").eq("user_id", userId)) ?? [];
    const ids: string[] = memberships.map(({ organization_id }) => organization_id);
    if (!ids.length) return [];
    const businesses = unwrap(await this.client.from("businesses").select("id").in("organization_id", ids)) ?? [];
    return businesses.map(({ id }) => String(id));
  }

  async isMember(userId: string, organizationId: string) {
    return !!unwrap(await this.client.from("members").select("organization_id")
      .eq("user_id", userId).eq("organization_id", organizationId).maybeSingle());
  }

  async createOrganization(id: string, name: string, userId: string) {
    this.operations.push({ op: "organization", id, name, userId });
  }

  async get<E extends Entity>(entity: E, id: string, lock = false) {
    const identity = key(entity, id);
    const staged = this.staged.get(identity);
    if (staged) return staged as Row<E>;
    const row = readRow(entity, unwrap(await this.client.from(tables[entity]).select("*").eq("id", id).maybeSingle()) as DbValue | null);
    if (lock && !this.locked.has(identity)) {
      this.locked.add(identity);
      const job = entity === "job" && row ? Job.parse(row.data) : undefined;
      this.operations.push({
        op: "check", entity, id, expected: row?.version ?? null,
        leaseUntil: job?.status === "processing" ? job.leaseUntil : undefined,
      });
    }
    return row;
  }

  async list<E extends Entity>(entity: E, businessIds: string[], since?: string, until?: string, window?: ListPage) {
    if (!businessIds.length) return [];
    const { scope, stamp, component, version } = columns(entity);
    const rows = new Map<string, Row<E>>();
    let after = window?.after;
    let afterStamp = window?.afterStamp;
    for (;;) {
      let query = this.client.from(tables[entity]).select("*").in(scope, businessIds);
      if (since) query = query.gt(stamp, since);
      if (until) query = query.lte(stamp, until);
      if (after && window?.order === "updatedAt" && afterStamp) {
        const operator = window.descending ? "lt" : "gt";
        query = query.or(`${stamp}.${operator}.${afterStamp},and(${stamp}.eq.${afterStamp},id.${operator}.${after})`);
      } else if (after) query = query.gt("id", after);
      if (component) query = query.gt(version, 0);
      const limit = window ? Math.min(500, window.limit - rows.size) : 500;
      query = window?.order === "updatedAt"
        ? query.order(stamp, { ascending: !window.descending }).order("id", { ascending: !window.descending })
        : query.order("id");
      const page = unwrap(await query.limit(limit)) as DbValue[] | null;
      for (const raw of page ?? []) {
        const row = readRow(entity, raw);
        if (row) rows.set(row.id, row);
      }
      if (!page?.length || (window && rows.size >= window.limit)) break;
      after = page.at(-1)?.id;
      if (window?.order === "updatedAt") {
        const last = page.at(-1);
        afterStamp = last?.[stamp] as string | undefined;
      }
    }
    if (window) return [...rows.values()];
    for (const [identity, row] of this.staged) {
      if (identity.startsWith(entity + ":") && businessIds.includes(row.businessId)) rows.set(row.id, row as Row<E>);
    }
    return [...rows.values()].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id));
  }

  async latestWebsiteBuildJob(businessId: string) {
    const rows = unwrap(await this.client.from("jobs").select("*").eq("business_id", businessId)
      .eq("data->>type", "build_website").order("data->>createdAt", { ascending: false })
      .order("id", { ascending: false }).limit(1)) as DbValue[] | null;
    return readRow("job", rows?.[0] ?? null);
  }

  async put<E extends Entity>(entity: E, id: string, businessId: string, data: EntityData<E>, expectedVersion: number | null) {
    const identity = key(entity, id);
    const current = this.staged.get(identity);
    if (current && (current.version !== expectedVersion || current.businessId !== businessId)) return;
    const version = (expectedVersion ?? 0) + 1;
    const payload = ("version" in data ? { ...data, version } : data) as EntityData<E>;
    const row = { id, businessId, version, updatedAt: "updatedAt" in payload ? String(payload.updatedAt) : "", data: payload };
    this.operations.push({ op: "put", entity, id, businessId, data: payload, expected: expectedVersion });
    this.staged.set(identity, row);
    return row;
  }

  async createJob(job: Job): Promise<Job> {
    const found = unwrap(await this.client.from("jobs").select("data")
      .eq("business_id", job.businessId).eq("idempotency_key", job.idempotencyKey).maybeSingle()) as { data: unknown } | null;
    if (found) return Job.parse(found.data);
    await this.put("job", job.id, job.businessId, job, null);
    return job;
  }

  async claimJob(claim: Claim): Promise<Job | null> {
    const businessId = claim.businessIds[0];
    if (!businessId) return null;
    if (claim.capabilities || claim.metadata) {
      const cleanedMeta = cleanMetadata(claim.metadata);
      const patch: Record<string, unknown> = {};
      if (claim.capabilities) patch.capabilities = claim.capabilities;
      if (cleanedMeta) {
        const current = await this.deviceById(claim.worker);
        patch.metadata = { ...(current?.metadata ?? {}), ...cleanedMeta };
      }
      const update = await this.client.from("devices").update(patch)
        .eq("id", claim.worker).eq("business_id", businessId).is("revoked_at", null);
      if (isMissingColumnError(update.error) && claim.capabilities) {
        unwrap(await this.client.from("devices").update({ capabilities: claim.capabilities })
          .eq("id", claim.worker).eq("business_id", businessId).is("revoked_at", null));
      } else {
        unwrap(update);
      }
    }
    const response = unwrap(await this.client.rpc("mos_claim_device", {
      p_types: claim.types, p_device: claim.worker, p_lease: claim.leaseSeconds, p_business: businessId,
    }));
    return response?.[0] ? Job.parse(response[0].data) : null;
  }

  async heartbeat(row: Row<"job">, progress: number, label: string | undefined, now: string) {
    const found = unwrap(await this.client.from("jobs").select("lease_seconds").eq("id", row.id).single()) as { lease_seconds: number } | null;
    if (row.data.claimedBy) this.operations.push({ op: "heartbeat_device", id: row.data.claimedBy });
    return this.put("job", row.id, row.businessId, {
      ...row.data, progress, progressLabel: label ?? row.data.progressLabel, updatedAt: now,
      leaseUntil: addSeconds(now, Number(found?.lease_seconds ?? 300)),
    }, row.version);
  }

  async device(tokenHash: string): Promise<LinkedDevice | undefined> {
    const row = unwrap(await this.client.from("devices").select("id,name,business_id")
      .eq("token_hash", tokenHash).is("revoked_at", null).maybeSingle()) as Pick<DeviceRow, "id" | "name" | "business_id"> | null;
    return row ? { id: row.id, name: row.name, businessId: row.business_id, tokenHash } : undefined;
  }

  async activeDevice(id: string, businessId: string) {
    const device = await this.deviceById(id);
    if (!device || device.revokedAt || device.businessId !== businessId) return false;
    this.operations.push({ op: "active_device", id, businessId });
    return true;
  }

  async devices(businessId: string) {
    const res = await this.client.from("devices").select(DEVICE_COLUMNS)
      .eq("business_id", businessId).order("id");
    const rows = (isMissingColumnError(res.error)
      ? unwrap(await this.client.from("devices").select(LEGACY_DEVICE_COLUMNS).eq("business_id", businessId).order("id"))
      : unwrap(res)) as DeviceRow[] | null;
    return (rows ?? []).map(decodeDevice);
  }

  async deviceById(id: string) {
    const res = await this.client.from("devices").select(DEVICE_COLUMNS)
      .eq("id", id).maybeSingle();
    const row = (isMissingColumnError(res.error)
      ? unwrap(await this.client.from("devices").select(LEGACY_DEVICE_COLUMNS).eq("id", id).maybeSingle())
      : unwrap(res)) as DeviceRow | null;
    return row ? { ...decodeDevice(row), businessId: row.business_id } : undefined;
  }

  async touchDevice(id: string, businessId: string, patch?: { metadata?: DeviceMetadata }) {
    const now = new Date().toISOString();
    const cleanedMeta = cleanMetadata(patch?.metadata);
    const payload: Record<string, unknown> = { last_seen_at: now };
    if (cleanedMeta) {
      const existing = await this.deviceById(id);
      payload.metadata = { ...(existing?.metadata ?? {}), ...cleanedMeta };
    }
    const res = await this.client.from("devices").update(payload)
      .eq("id", id).eq("business_id", businessId).is("revoked_at", null);
    if (isMissingColumnError(res.error)) {
      unwrap(await this.client.from("devices").update({ last_seen_at: now })
        .eq("id", id).eq("business_id", businessId).is("revoked_at", null));
      return;
    }
    unwrap(res);
  }

  async revokeDevice(id: string) {
    const device = await this.deviceById(id);
    if (!device) return;
    const rows = unwrap(await this.client.rpc("mos_revoke_device", { p_device: id, p_business: device.businessId }));
    return rows?.[0] ? decodeDevice(rows[0] as DeviceRow) : undefined;
  }

  async addLink(link: PendingLink) {
    const response = await this.client.from("link_codes").insert({
      id: link.hash, business_id: link.businessId, expires_at: link.expiresAt,
    });
    if (response.error?.code === "23505") return false;
    unwrap(response);
    return true;
  }

  async redeemLink(hash: string, _now: string, device: Omit<LinkedDevice, "businessId">) {
    const businessId = unwrap(await this.client.rpc("mos_redeem_link", {
      p_hash: hash, p_device_id: device.id, p_name: device.name, p_device_hash: device.tokenHash,
    }));
    if (typeof businessId !== "string") return undefined;
    const kind = device.kind ?? (device.name === ANALYTICS_EXTENSION_NAME ? "extension" : "worker");
    const now = new Date().toISOString();
    const fullPatch: Record<string, unknown> = {
      kind,
      paired_at: now,
      last_seen_at: now,
      ...(device.capabilities ? { capabilities: device.capabilities } : {}),
      ...(device.metadata ? { metadata: cleanMetadata(device.metadata) } : {}),
    };
    const update = await this.client.from("devices").update(fullPatch)
      .eq("id", device.id).eq("business_id", businessId);
    if (isMissingColumnError(update.error)) {
      const legacyPatch: Record<string, unknown> = {
        last_seen_at: now,
        ...(device.capabilities ? { capabilities: device.capabilities } : {}),
      };
      unwrap(await this.client.from("devices").update(legacyPatch)
        .eq("id", device.id).eq("business_id", businessId));
    } else {
      unwrap(update);
    }
    return { ...device, kind, businessId };
  }
}

export class SupabaseRepo implements Repo {
  constructor(private client: SupabaseClient) {}

  async run<T>(operation: (tx: Transaction) => Promise<T>, options?: { pull?: boolean }): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const tx = new SupabaseTransaction(this.client, options?.pull ?? false);
      try {
        const value = await operation(tx);
        if (tx.operations.length) {
          const styles = tx.operations.some((record) => "entity" in record && record.entity === "style_reference");
          unwrap(await this.client.rpc(styles ? "mos_commit_style_ops" : "mos_commit_ops", { p_ops: tx.operations }));
        }
        return value;
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (attempt === 3 || (code !== "40001" && code !== "40P01")) throw error;
      }
    }
  }
}
