import pg, { type PoolClient } from "pg";
import { Device, Job } from "@mos/schemas";
import { addSeconds } from "./queue.ts";
import {
  entities, type Claim, type Entity, type EntityData, type LinkedDevice, type ListPage, type PendingLink,
  type Repo, type Row, type Transaction,
} from "./repo.ts";

export const tables = {
  business: "businesses", brand: "businesses", preferences: "businesses",
  asset: "assets", campaign: "campaigns", content: "contents", revision: "revisions",
  deliverable: "deliverables", job: "jobs", calendar: "calendar", notification: "notifications",
  asset_upload: "asset_uploads", version_upload: "version_uploads", rule_attachment: "rule_attachments",
} satisfies Record<Entity, string>;

export function columns(entity: Entity) {
  const component = entity === "brand" || entity === "preferences";
  return {
    component,
    payload: component ? entity : "data",
    version: component ? entity + "_version" : "version",
    stamp: component ? entity + "_updated_at" : "updated_at",
    scope: tables[entity] === "businesses" ? "id" : "business_id",
  };
}

interface DbRow {
  id: string;
  business_id: string;
  version: number;
  updated_at: string;
  data: unknown;
}

const iso = (column: string) => `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function selection(entity: Entity) {
  const { payload, version, stamp, scope } = columns(entity);
  return `id, ${scope} as business_id, ${version} as version, ${payload} as data, ${iso(stamp)} as updated_at`;
}

function decode<E extends Entity>(entity: E, row: DbRow | undefined): Row<E> | undefined {
  if (!row) return;
  return {
    id: row.id, businessId: row.business_id, version: row.version, updatedAt: row.updated_at,
    data: entities[entity].parse(row.data) as EntityData<E>,
  };
}

export interface DeviceRow {
  id: string;
  name: string;
  business_id: string;
  revoked_at: Date | string | null;
  last_seen_at: Date | string | null;
  capabilities?: unknown | null;
}

export function decodeDevice(row: DeviceRow) {
  const date = (value: string | Date | null) => value ? new Date(value).toISOString() : undefined;
  const lastSeenAt = date(row.last_seen_at);
  return Device.parse({
    id: row.id, name: row.name, businessIds: [row.business_id], lastSeenAt, revokedAt: date(row.revoked_at),
    workerOnline: !row.revoked_at && !!lastSeenAt && Date.parse(lastSeenAt) > Date.now() - 180_000,
    capabilities: row.capabilities ?? undefined,
  });
}

class PostgresTransaction implements Transaction {
  constructor(private client: PoolClient) {}

  async now(): Promise<string> {
    const { rows } = await this.client.query<{ stamp: string }>(`select ${iso("clock_timestamp()")} as stamp`);
    return rows[0]!.stamp;
  }

  async businessIds(userId: string) {
    const { rows } = await this.client.query<{ id: string }>(
      "select b.id from public.businesses b join public.members m using (organization_id) where m.user_id = $1 order by b.id", [userId]);
    return rows.map(({ id }) => id);
  }

  async isMember(userId: string, organizationId: string) {
    const found = await this.client.query("select 1 from public.members where user_id = $1 and organization_id = $2", [userId, organizationId]);
    return !!found.rowCount;
  }

  async createOrganization(id: string, name: string, userId: string) {
    await this.client.query("insert into public.organizations(id,name) values ($1,$2)", [id, name]);
    await this.client.query("insert into public.members(organization_id,user_id,role) values ($1,$2,'owner')", [id, userId]);
  }

  async get<E extends Entity>(entity: E, id: string, lock = false) {
    const { component, version } = columns(entity);
    const { rows } = await this.client.query<DbRow>(
      `select ${selection(entity)} from public.${tables[entity]} where id = $1
        ${component ? `and ${version} > 0` : ""} ${lock ? "for update" : ""}`, [id]);
    return decode(entity, rows[0]);
  }

  async list<E extends Entity>(entity: E, businessIds: string[], since?: string, until?: string, page?: ListPage) {
    if (!businessIds.length) return [];
    const { component, scope, version, stamp } = columns(entity);
    const { rows } = await this.client.query<DbRow>(
      `select ${selection(entity)} from public.${tables[entity]} where ${scope} = any($1::text[])
        and ($2::timestamptz is null or ${stamp} > $2)
        and ($3::timestamptz is null or ${stamp} <= $3)
        and ($4::text is null or id > $4)
        ${component ? `and ${version} > 0` : ""}
        order by ${page ? "id" : `${stamp}, id`} limit $5`, [businessIds, since ?? null, until ?? null, page?.after ?? null, page?.limit ?? null]);
    return rows.map((row) => decode(entity, row)!);
  }

  async put<E extends Entity>(entity: E, id: string, businessId: string, data: EntityData<E>, expectedVersion: number | null) {
    const { component, payload, version, stamp, scope } = columns(entity);
    const nextVersion = (expectedVersion ?? 0) + 1;
    const value = "version" in data ? { ...data, version: nextVersion } : data;
    const table = tables[entity];
    if (expectedVersion === null && !component) {
      const owner = entity === "business" ? (data as EntityData<"business">).organizationId : businessId;
      const ownerColumn = entity === "business" ? "organization_id" : "business_id";
      const { rows } = await this.client.query<DbRow>(
        `insert into public.${table}(id,${ownerColumn},data,version) values ($1,$2,$3,$4)
         on conflict do nothing returning ${selection(entity)}`, [id, owner, value, nextVersion]);
      return decode(entity, rows[0]);
    }
    const { rows } = await this.client.query<DbRow>(
      `update public.${table} set ${payload} = $1, ${version} = $2, ${stamp} = clock_timestamp()
       where id = $3 and ${scope} = $4 and ${version} = $5 returning ${selection(entity)}`,
      [value, nextVersion, id, businessId, expectedVersion ?? 0]);
    return decode(entity, rows[0]);
  }

  async createJob(job: Job): Promise<Job> {
    const result = await this.client.query<{ data: unknown }>(
      `insert into public.jobs(id,business_id,data) values ($1,$2,$3)
       on conflict (business_id,idempotency_key) do nothing returning data`, [job.id, job.businessId, job]);
    if (result.rows[0]) return Job.parse(result.rows[0].data);
    const { rows } = await this.client.query<{ data: unknown }>(
      "select data from public.jobs where business_id = $1 and idempotency_key = $2", [job.businessId, job.idempotencyKey]);
    return Job.parse(rows[0]?.data);
  }

  async claimJob(claim: Claim): Promise<Job | null> {
    if (claim.capabilities && claim.businessIds[0]) {
      await this.client.query(
        "update public.devices set capabilities = $1 where id = $2 and business_id = $3 and revoked_at is null",
        [claim.capabilities, claim.worker, claim.businessIds[0]],
      );
    }
    const { rows } = await this.client.query<{ data: unknown }>(
      "select data from public.mos_claim_device($1,$2,$3,$4)", [claim.types, claim.worker, claim.leaseSeconds, claim.businessIds[0]]);
    return rows[0] ? Job.parse(rows[0].data) : null;
  }

  async heartbeat(row: Row<"job">, progress: number, label: string | undefined, now: string) {
    await this.client.query(`update public.devices set last_seen_at = clock_timestamp() where id = $1 and revoked_at is null
      and (last_seen_at is null or last_seen_at < clock_timestamp() - interval '30 seconds')`, [row.data.claimedBy]);
    const { rows } = await this.client.query<{ lease_seconds: number }>("select lease_seconds from public.jobs where id = $1", [row.id]);
    return this.put("job", row.id, row.businessId, {
      ...row.data, progress, progressLabel: label ?? row.data.progressLabel, updatedAt: now,
      leaseUntil: addSeconds(now, rows[0]!.lease_seconds),
    }, row.version);
  }

  async device(hash: string) {
    const { rows } = await this.client.query<LinkedDevice>(
      `select id, name, business_id as "businessId", token_hash as "tokenHash"
       from public.devices where token_hash = $1 and revoked_at is null`, [hash]);
    return rows[0];
  }

  async activeDevice(id: string, businessId: string) {
    const result = await this.client.query(
      "select 1 from public.devices where id = $1 and business_id = $2 and revoked_at is null for update",
      [id, businessId],
    );
    return !!result.rowCount;
  }

  async devices(businessId: string) {
    const { rows } = await this.client.query<DeviceRow>("select * from public.devices where business_id = $1 order by id", [businessId]);
    return rows.map(decodeDevice);
  }

  async deviceById(id: string) {
    const { rows } = await this.client.query<DeviceRow>("select * from public.devices where id = $1", [id]);
    const row = rows[0];
    return row && { ...decodeDevice(row), businessId: row.business_id };
  }

  async revokeDevice(id: string) {
    const device = await this.deviceById(id);
    if (!device) return;
    const { rows } = await this.client.query<DeviceRow>("select * from public.mos_revoke_device($1,$2)", [id, device.businessId]);
    return rows[0] && decodeDevice(rows[0]);
  }

  async addLink(link: PendingLink) {
    const result = await this.client.query(
      "insert into public.link_codes(id,business_id,expires_at) values ($1,$2,$3) on conflict do nothing",
      [link.hash, link.businessId, link.expiresAt]);
    return !!result.rowCount;
  }

  async redeemLink(hash: string, _now: string, device: Omit<LinkedDevice, "businessId">) {
    const { rows } = await this.client.query<{ business_id: string }>(
      `update public.link_codes set used_at = clock_timestamp(), version = version + 1
       where id = $1 and used_at is null and expires_at > clock_timestamp() returning business_id`, [hash]);
    if (!rows[0]) return;
    const businessId = rows[0].business_id;
    await this.client.query("insert into public.devices(id,name,business_id,token_hash,capabilities) values ($1,$2,$3,$4,$5)",
      [device.id, device.name, businessId, device.tokenHash, device.capabilities ?? null]);
    return { ...device, businessId };
  }
}

export class PostgresRepo implements Repo {
  private pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 8_000, max: 8 });
    this.pool.on("error", (error: Error) => console.error("Conexión de Postgres inactiva", error.name));
  }

  async run<T>(operation: (tx: Transaction) => Promise<T>, options?: { pull?: boolean }): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      // Finish earlier writes before taking a sync cursor. Later writes will have a later stamp.
      await client.query(options?.pull ? "select pg_advisory_xact_lock(813743292)" : "select pg_advisory_xact_lock_shared(813743292)");
      const result = await operation(new PostgresTransaction(client));
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  close(): Promise<void> { return this.pool.end(); }
}
