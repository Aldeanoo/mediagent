import pg, { type PoolClient } from "pg";
import { Job } from "@mos/schemas";
import { addSeconds } from "./queue.ts";
import {
  entities, type Claim, type Entity, type EntityData, type LinkedDevice, type PendingLink,
  type Repo, type Row, type Transaction,
} from "./repo.ts";

const tables = {
  business: "businesses", brand: "businesses", preferences: "businesses",
  asset: "assets", campaign: "campaigns", content: "contents", revision: "revisions",
  deliverable: "deliverables", job: "jobs", calendar: "calendar", notification: "notifications",
} satisfies Record<Entity, string>;

function columns(entity: Entity) {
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

  async list<E extends Entity>(entity: E, businessIds: string[], since?: string, until?: string) {
    if (!businessIds.length) return [];
    const { component, scope, version, stamp } = columns(entity);
    const { rows } = await this.client.query<DbRow>(
      `select ${selection(entity)} from public.${tables[entity]} where ${scope} = any($1::text[])
        and ($2::timestamptz is null or ${stamp} > $2)
        and ($3::timestamptz is null or ${stamp} <= $3)
        ${component ? `and ${version} > 0` : ""}
        order by ${stamp}, id`, [businessIds, since ?? null, until ?? null]);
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
    const { rows } = await this.client.query<{ data: unknown }>(
      "select data from public.claim_job($1,$2,$3,$4)", [claim.types, claim.worker, claim.leaseSeconds, claim.businessIds]);
    return rows[0] ? Job.parse(rows[0].data) : null;
  }

  async heartbeat(row: Row<"job">, progress: number, label: string | undefined, now: string) {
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

  async listDevices(businessIds: string[]) {
    const { rows } = await this.client.query<{ id: string; businessId: string; name: string; revokedAt: Date | null; updatedAt: Date }>(
      `select id, business_id as "businessId", name, revoked_at as "revokedAt", updated_at as "updatedAt"
       from public.devices where business_id = any($1) order by updated_at desc`, [businessIds]);
    return rows.map(({ revokedAt, updatedAt, ...d }) => ({
      ...d, lastSeenAt: updatedAt.toISOString(), ...(revokedAt ? { revokedAt: revokedAt.toISOString() } : {}),
    }));
  }

  async revokeDevice(id: string, _now: string) {
    const { rows } = await this.client.query<{ id: string; businessId: string; name: string; revokedAt: Date }>(
      `update public.devices set revoked_at = coalesce(revoked_at, clock_timestamp()), version = version + 1,
         updated_at = clock_timestamp()
       where id = $1 returning id, business_id as "businessId", name, revoked_at as "revokedAt"`, [id]);
    const row = rows[0];
    return row && { ...row, revokedAt: row.revokedAt.toISOString() };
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
    await this.client.query("insert into public.devices(id,name,business_id,token_hash) values ($1,$2,$3,$4)",
      [device.id, device.name, businessId, device.tokenHash]);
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
