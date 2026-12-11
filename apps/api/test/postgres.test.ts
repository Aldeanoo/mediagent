import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { Job, newId } from "@mos/schemas";
import { expect, test, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { PostgresRepo } from "../src/postgres-repo.ts";

const state = vi.hoisted(() => ({ db: undefined as PGlite | undefined }));
vi.mock("pg", () => ({
  default: {
    Pool: class {
      on() {}
      async connect() {
        return {
          query: async (sql: string, params?: unknown[]) => {
            const result = await state.db!.query(sql, params);
            return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
          },
          release() {},
        };
      }
    },
  },
}));

test("applies migrations, masks private rows with RLS and runs the SQL lease queue", async () => {
  const db = new PGlite();
  state.db = db;
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create publication supabase_realtime;
      insert into auth.users values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
    `);
    for (const file of ["001_schema.sql", "002_queue.sql", "../seed.sql"]) {
      await db.exec(await readFile(new URL("../../../supabase/migrations/" + file, import.meta.url), "utf8"));
    }
    await db.exec("set mos.seed_user_id = '00000000-0000-4000-8000-000000000001'");
    await db.exec(await readFile(new URL("../../../supabase/seed.sql", import.meta.url), "utf8"));
    const publication = await db.query<{ tablename: string }>(
      "select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by tablename");
    expect(publication.rows.map(({ tablename }) => tablename)).toEqual(["contents", "jobs", "notifications", "revisions"]);
    const businessId = "biz_01M9HQREN1GJXM6N4VYRP7N9XB";
    const now = new Date().toISOString();
    const id = newId("job");
    const job = Job.parse({
      id, businessId, type: "proxy", status: "queued", createdAt: now, updatedAt: now,
      input: {}, idempotencyKey: "once", maxAttempts: 2,
    });
    await db.query("insert into public.jobs(id,business_id,data) values ($1,$2,$3)", [id, businessId, job]);
    const claim = async (scopes: string[]) => db.query<{ data: Job; lease_seconds: number }>(
      "select data, lease_seconds from public.claim_job(array['proxy'], 'worker', 48, $1)", [scopes]);
    expect((await claim([])).rows).toHaveLength(0);
    const first = (await claim([businessId])).rows[0]!;
    expect(first).toMatchObject({ data: { status: "processing", attempts: 1 }, lease_seconds: 48 });
    expect((await claim([businessId])).rows).toHaveLength(0);
    const expire = () => db.query("update public.jobs set data = data || jsonb_build_object('leaseUntil', $1::text) where id = $2", ["2000-01-01T00:00:00Z", id]);
    await expire();
    expect((await claim([businessId])).rows[0]?.data.attempts).toBe(2);
    await expire();
    expect((await claim([businessId])).rows).toHaveLength(0);
    expect((await db.query<{ status: string }>("select status from public.jobs")).rows).toEqual([{ status: "failed" }]);
    expect((await db.query("select id from public.notifications")).rows).toHaveLength(1);

    await db.exec("set role authenticated; set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002'");
    expect((await db.query("select id from public.jobs")).rows).toHaveLength(0);
    await db.exec("set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001'");
    expect((await db.query("select id from public.jobs")).rows).toEqual([{ id }]);
    await expect(db.query("select token_hash from public.devices")).rejects.toThrow("permission denied");
    await expect(claim([businessId])).rejects.toThrow("permission denied");

    await db.exec("reset role");
    const app = createApp({
      repo: new PostgresRepo("postgres://unused"),
      verifyUser: async () => "00000000-0000-4000-8000-000000000001",
    });
    const headers = { Authorization: "Bearer user", "Content-Type": "application/json" };
    const profileUrl = "/v1/businesses/" + businessId;
    const patch = await app.request(profileUrl, {
      method: "PATCH", headers, body: JSON.stringify({ expectedVersion: 1, name: "Fuoco Lento actualizado" }),
    });
    expect(await patch.json()).toMatchObject({ name: "Fuoco Lento actualizado", version: 2 });
    const base = await app.request("/v1/sync/pull?businessId=" + businessId, { headers });
    const initial = await base.json() as { cursor: string };
    const rule = await app.request(profileUrl + "/rules", {
      method: "POST", headers, body: JSON.stringify({ text: "Mantener el sonido ambiente." }),
    });
    expect(rule.status).toBe(201);
    const delta = await app.request("/v1/sync/pull?businessId=" + businessId + "&since=" + encodeURIComponent(initial.cursor), { headers });
    expect(await delta.json()).toMatchObject({ changes: [{ entity: "preferences", version: 2 }] });
  } finally {
    await db.close();
  }
}, 30_000);

