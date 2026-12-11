import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { API_ROUTES, Job, newId } from "@mos/schemas";
import { createClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { PostgresRepo } from "../src/postgres-repo.ts";
import { SupabaseRepo } from "../src/supabase-repo.ts";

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
    for (const file of ["001_schema.sql", "002_queue.sql", "003_supabase_rpc.sql", "004_audit_backend.sql"]) {
      const sql = await readFile(new URL("../../../supabase/migrations/" + file, import.meta.url), "utf8");
      await db.exec(sql);
      await db.exec(sql);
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
    await expect(db.query("select public.mos_commit_ops('[]')")).rejects.toThrow("permission denied");
    await expect(db.query("select id from public.asset_uploads")).rejects.toThrow("permission denied");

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
    const initial = await base.json() as { cursor: string; changes: { entity: string; id: string }[] };
    expect(initial.changes.map(({ entity }) => entity)).toEqual([
      "business", "brand", "preferences", "campaign", "content", "content", "revision", "job", "calendar",
    ]);
    const pageUrl = "/v1/sync/pull?businessId=" + businessId + "&limit=2";
    const paged: typeof initial.changes = [];
    let page: string | undefined;
    let snapshot: string | undefined;
    do {
      const response = await app.request(pageUrl + (page ? "&page=" + page : ""), { headers });
      expect(response.status).toBe(200);
      const body = await response.json() as typeof initial & { nextPage?: string };
      snapshot ??= body.cursor;
      expect(body.cursor).toBe(snapshot);
      expect(body.changes.length).toBeLessThanOrEqual(2);
      paged.push(...body.changes);
      page = body.nextPage;
    } while (page);
    expect(paged.map(({ entity, id }) => entity + ":" + id).sort()).toEqual(initial.changes.map(({ entity, id }) => entity + ":" + id).sort());
    const rule = await app.request(profileUrl + "/rules", {
      method: "POST", headers, body: JSON.stringify({ text: "Mantener el sonido ambiente." }),
    });
    expect(rule.status).toBe(201);
    const delta = await app.request("/v1/sync/pull?businessId=" + businessId + "&since=" + encodeURIComponent(initial.cursor), { headers });
    expect(await delta.json()).toMatchObject({ changes: [{ entity: "preferences", version: 2 }] });

    const api = API_ROUTES;
    const link = await app.request(api.linkStart.path, {
      method: "POST", headers, body: JSON.stringify({ businessId }),
    });
    expect(link.status).toBe(200);
    const deviceLink = await app.request(api.linkComplete.path, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: api.linkStart.res.parse(await link.json()).code, deviceName: "AUD-01" }),
    });
    expect(deviceLink.status).toBe(200);
    const { deviceToken, businessIds } = api.linkComplete.res.parse(await deviceLink.json());
    expect(businessIds).toEqual([businessId]);
    const deviceHeaders = { ...headers, Authorization: "Bearer " + deviceToken };
    const firstPull = await app.request(api.syncPull.path + "?businessId=" + businessId, { headers: deviceHeaders });
    const pulled = api.syncPull.res.parse(await firstPull.json());
    const profile = pulled.changes.find(({ entity }) => entity === "business")!;
    expect(profile).toMatchObject({ version: 2, data: { name: "Fuoco Lento actualizado" } });
    expect(pulled.changes.find(({ entity }) => entity === "preferences")).toMatchObject({ version: 2, data: {
      rules: [{ text: "Conservar el sonido ambiente de la cocina." }, { text: "Mantener el sonido ambiente." }],
    } });
    const pushLocalName = async (expectedVersion: number | null) => {
      const response = await app.request(api.syncPush.path, {
        method: "POST", headers: deviceHeaders, body: JSON.stringify({ businessId, changes: [{
          entity: "business", id: businessId, expectedVersion, data: { ...profile.data, name: "Fuoco Lento local" },
        }] }),
      });
      return api.syncPush.res.parse(await response.json());
    };
    expect(await pushLocalName(null)).toMatchObject({
      applied: [], conflicts: [{ id: businessId, current: { version: 2, name: "Fuoco Lento actualizado" } }],
    });
    expect(await pushLocalName(profile.version)).toEqual({
      applied: [{ entity: "business", id: businessId, version: 3 }], conflicts: [],
    });
    const linkedDelta = await app.request(api.syncPull.path + "?businessId=" + businessId + "&since=" + encodeURIComponent(pulled.cursor),
      { headers: deviceHeaders });
    expect(api.syncPull.res.parse(await linkedDelta.json()).changes).toMatchObject([
      { entity: "business", version: 3, data: { name: "Fuoco Lento local", organizationId: profile.data.organizationId } },
    ]);

    // Exercise the HTTP repository against the SQL RPCs with a local PostgREST response fixture.
    const calls: string[] = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      const resource = url.pathname.split("/").at(-1)!;
      calls.push(resource);
      try {
        if (resource === "mos_clock") {
          const args = JSON.parse(String(init?.body));
          const result = await db.query("select public.mos_clock($1) as stamp", [args.p_pull]);
          return Response.json((result.rows[0] as { stamp: Date }).stamp);
        }
        if (resource === "mos_commit_ops") {
          const { p_ops } = JSON.parse(String(init?.body));
          await db.query("select public.mos_commit_ops($1::jsonb)", [JSON.stringify(p_ops)]);
          return new Response(null, { status: 204 });
        }
        if (resource === "members") {
          const user = url.searchParams.get("user_id")?.slice(3);
          const result = await db.query("select organization_id from public.members where user_id = $1", [user]);
          return Response.json(result.rows);
        }
        if (resource === "businesses") {
          const id = url.searchParams.get("id")?.slice(3);
          if (id) {
            const result = await db.query("select * from public.businesses where id = $1", [id]);
            return Response.json(result.rows);
          }
          const keys = url.searchParams.get("organization_id")?.slice(4, -1).split(",") ?? [];
          const result = await db.query("select * from public.businesses where organization_id = any($1)", [keys]);
          return Response.json(result.rows);
        }
        return Response.json({ code: "unsupported_fixture" }, { status: 500 });
      } catch (error) {
        const cause = error as { code?: string; message: string };
        return Response.json({ code: cause.code, message: cause.message }, { status: 400 });
      }
    };
    const cloud = createApp({
      repo: new SupabaseRepo(createClient("https://supabase.example.test", "test-key", {
        auth: { persistSession: false, autoRefreshToken: false }, global: { fetch },
      })),
      verifyUser: async () => "00000000-0000-4000-8000-000000000002",
    });
    const inserted = await cloud.request("/v1/businesses", {
      method: "POST", headers, body: JSON.stringify({ business: { slug: "cloud-business", name: "Brand cloud" } }),
    });
    expect(inserted.status).toBe(201);
    const { business: cloudBusiness } = await inserted.json() as { business: { id: string } };
    const patchCloud = (name: string) => cloud.request("/v1/businesses/" + cloudBusiness.id, {
      method: "PATCH", headers, body: JSON.stringify({ name, expectedVersion: 1 }),
    });
    const [one, two] = await Promise.all([patchCloud("Version A"), patchCloud("Version B")]);
    expect([one.status, two.status].sort()).toEqual([200, 409]);
    expect(calls).toContain("mos_commit_ops");
    const assetId = newId("asset");
    const reservation = { id: assetId, fileName: "clip.mov", sizeBytes: 120, mime: "video/quicktime", expiresAt: now };
    await db.query("select public.mos_commit_ops($1::jsonb)", [JSON.stringify([{
      op: "put", entity: "asset_upload", id: assetId, businessId: cloudBusiness.id, data: reservation, expected: null,
    }])]);
    expect((await db.query("select data from public.asset_uploads where id = $1", [assetId])).rows).toEqual([{ data: reservation }]);

    const linkHash = "a".repeat(64);
    const device = newId("device");
    await db.query("insert into public.link_codes(id,business_id,expires_at) values ($1,$2,clock_timestamp() + interval '10 minutes')", [linkHash, cloudBusiness.id]);
    const redeem = () => db.query("select public.mos_redeem_link($1,$2,$3,$4) as business", [linkHash, device, "Local", "b".repeat(64)]);
    expect((await redeem()).rows).toEqual([{ business: cloudBusiness.id }]);
    expect((await redeem()).rows).toEqual([{ business: null }]);
    const secondDevice = newId("device");
    await db.query("insert into public.devices(id,name,business_id,token_hash) values ($1,$2,$3,$4)", [
      secondDevice, "Segundo", cloudBusiness.id, "c".repeat(64),
    ]);
    const nextJob = Job.parse({ ...job, id: newId("job"), businessId: cloudBusiness.id });
    await db.query("insert into public.jobs(id,business_id,data) values ($1,$2,$3)", [nextJob.id, cloudBusiness.id, nextJob]);
    const claimDevice = (deviceId: string) => db.query<{ data: Job }>(
      "select data from public.mos_claim_device(array['proxy'], $1, 120, $2)", [deviceId, cloudBusiness.id],
    );
    expect((await claimDevice(device)).rows[0]?.data.attempts).toBe(1);
    await db.query("select * from public.mos_revoke_device($1,$2)", [device, cloudBusiness.id]);
    expect((await claimDevice(device)).rows).toHaveLength(0);
    expect((await claimDevice(secondDevice)).rows[0]?.data.attempts).toBe(2);
    await expect(db.query("select public.mos_commit_ops($1::jsonb)", [
      JSON.stringify([{ op: "active_device", id: device, businessId: cloudBusiness.id }]),
    ])).rejects.toMatchObject({ code: "40001" });
  } finally {
    await db.close();
  }
}, 30_000);
