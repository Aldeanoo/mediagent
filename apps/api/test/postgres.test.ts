import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { API_ROUTES, Job, MediaAsset, newId } from "@mos/schemas";
import { createClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { PostgresRepo } from "../src/postgres-repo.ts";
import { SupabaseRepo } from "../src/supabase-repo.ts";

const migrations = [
  "001_schema.sql",
  "002_queue.sql",
  "003_supabase_rpc.sql",
  "004_audit_backend.sql",
  "005_audit_hardening.sql",
  "006_analytics.sql",
  "007_rule_attachments.sql",
  "008_analytics_ingest.sql",
  "009_content_intake.sql",
  "010_device_capabilities.sql",
  "011_device_extension_metadata.sql",
  "012_data_read_indexes.sql",
  "013_version_uploads.sql",
  "014_style_references.sql",
];

async function applyMigrationsTwice(db: PGlite, bundleUpgrade = false) {
  const scripts = await Promise.all(migrations.map((file) =>
    readFile(new URL("../../../supabase/migrations/" + file, import.meta.url), "utf8")));
  const styles = scripts.pop()!;
  const batches = bundleUpgrade
    ? [...scripts.slice(0, 3), scripts.slice(3).join("\n\n")]
    : scripts;
  const dispatcher = () => db.query<{ definition: string }>(
    "select pg_get_functiondef('public.mos_commit_ops(jsonb)'::regprocedure) as definition");
  for (let pass = 0; pass < 2; pass++) {
    for (const sql of batches) await db.exec(sql);
    const before = (await dispatcher()).rows;
    expect(before[0]?.definition).toContain("'version_upload'");
    await db.exec(styles);
    await db.exec(styles);
    expect((await dispatcher()).rows).toEqual(before);
  }
}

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
    await applyMigrationsTwice(db);
    expect((await db.query<{ indexname: string }>(
      "select indexname from pg_indexes where schemaname='public' and indexname = any($1::text[]) order by indexname",
      [["assets_business_updated_id", "jobs_business_updated_id", "jobs_website_build_latest"]])).rows)
      .toEqual([
        { indexname: "assets_business_updated_id" },
        { indexname: "jobs_business_updated_id" },
        { indexname: "jobs_website_build_latest" },
      ]);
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
    expect((await db.query("select id from public.style_references")).rows).toHaveLength(0);
    await db.exec("set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001'");
    expect((await db.query("select id from public.jobs")).rows).toEqual([{ id }]);
    await expect(db.query("select token_hash from public.devices")).rejects.toThrow("permission denied");
    await expect(claim([businessId])).rejects.toThrow("permission denied");
    await expect(db.query("select public.mos_commit_ops('[]')")).rejects.toThrow("permission denied");
    await expect(db.query("select id from public.asset_uploads")).rejects.toThrow("permission denied");

    await db.exec("reset role");
    const app = createApp({
      repo: new PostgresRepo("postgres://unused"),
      verifyUser: async (token) => token === "other"
        ? "00000000-0000-4000-8000-000000000002"
        : "00000000-0000-4000-8000-000000000001",
    });
    const headers = { Authorization: "Bearer user", "Content-Type": "application/json" };
    const profileUrl = "/v1/businesses/" + businessId;
    const pageAssets = [0, 1].map((n) => MediaAsset.parse({
      id: newId("asset"), businessId, sha256: String(n + 1).repeat(64), kind: "video", fileName: `page-${n}.mov`,
      sizeBytes: 1200, probe: {}, importedAt: now,
    }));
    for (const asset of pageAssets) await db.query("insert into public.assets(id,business_id,data) values ($1,$2,$3)", [asset.id, businessId, asset]);
    const assetPage = await app.request(profileUrl + "/assets?limit=1", { headers });
    const firstAssetPage = await assetPage.json() as Array<{ id: string }>;
    const nextAssetCursor = assetPage.headers.get("X-Next-Cursor");
    expect(firstAssetPage).toHaveLength(1);
    expect(nextAssetCursor).toBeTruthy();
    const nextAssetPage = await app.request(profileUrl + "/assets?limit=1&cursor=" + encodeURIComponent(nextAssetCursor!), { headers });
    expect((await nextAssetPage.json() as Array<{ id: string }>)).toHaveLength(1);
    expect(nextAssetPage.headers.get("X-Next-Cursor")).toBeNull();
    const build = await app.request(profileUrl + "/website/build", {
      method: "POST", headers, body: JSON.stringify({}),
    });
    expect(build.status).toBe(202);
    const latestBuild = await app.request(profileUrl + "/website/build", { headers });
    expect(await latestBuild.json()).toMatchObject({ jobId: (await build.json() as { jobId: string }).jobId, status: "queued" });
    expect((await app.request(profileUrl + "/website/build", {
      headers: { ...headers, Authorization: "Bearer other" },
    })).status).toBe(404);
    const patch = await app.request(profileUrl, {
      method: "PATCH", headers, body: JSON.stringify({ expectedVersion: 1, name: "Fuoco Lento actualizado" }),
    });
    expect(await patch.json()).toMatchObject({ name: "Fuoco Lento actualizado", version: 2 });
    const base = await app.request("/v1/sync/pull?businessId=" + businessId, { headers });
    const initial = await base.json() as { cursor: string; changes: { entity: string; id: string }[] };
    expect(initial.changes.map(({ entity }) => entity)).toEqual([
      "business", "brand", "preferences", "asset", "asset", "campaign", "content", "content", "revision", "job", "job", "calendar",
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
    const sampleCaps = {
      ffmpegVersion: "ffmpeg version 7.1",
      gpus: ["NVIDIA GeForce RTX 4070"],
      encoders: [{ name: "h264_nvenc", kind: "gpu" as const, verified: true, testEncodeMs: 120 }],
      preferred: "h264_nvenc",
      hasWhisper: true,
      hasCudaWhisper: true,
      checkedAt: now,
    };
    const deviceLink = await app.request(api.linkComplete.path, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: api.linkStart.res.parse(await link.json()).code, deviceName: "AUD-01", capabilities: sampleCaps }),
    });
    expect(deviceLink.status).toBe(200);
    const { deviceId, deviceToken, businessIds } = api.linkComplete.res.parse(await deviceLink.json());
    expect(businessIds).toEqual([businessId]);
    const listedDevices = api.listDevices.res.parse(await (await app.request(`/v1/businesses/${businessId}/devices`, { headers })).json());
    expect(listedDevices.find((d) => d.id === deviceId)?.capabilities).toEqual(sampleCaps);
    const updatedCaps = { ...sampleCaps, hasCudaWhisper: false, preferred: "libx264" };
    const claimResp = await app.request(api.workerClaim.path, {
      method: "POST",
      headers: { ...headers, Authorization: "Bearer " + deviceToken },
      body: JSON.stringify({ deviceId, types: ["proxy"], leaseSeconds: 120, capabilities: updatedCaps }),
    });
    expect(claimResp.status).toBe(200);
    const refreshedDevices = api.listDevices.res.parse(await (await app.request(`/v1/businesses/${businessId}/devices`, { headers })).json());
    expect(refreshedDevices.find((d) => d.id === deviceId)?.capabilities).toEqual(updatedCaps);

    // Exercise extension pairing + metadata persistence + /v1/extension/status on PostgreSQL.
    const extLink = await app.request(`/v1/businesses/${businessId}/extension/link`, { method: "POST", headers });
    expect(extLink.status).toBe(201);
    const extPair = await app.request(api.extensionPair.path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: api.extensionLinkStart.res.parse(await extLink.json()).code,
        client: { browser: "Microsoft Edge", browserVersion: "131", os: "Windows", extensionVersion: "1.0.0" },
      }),
    });
    expect(extPair.status).toBe(200);
    const { token: extToken } = api.extensionPair.res.parse(await extPair.json());
    const extCfg = await app.request(api.extensionConfig.path, {
      headers: { Authorization: "Bearer " + extToken },
    });
    expect(extCfg.status).toBe(200);
    const extStatusResp = await app.request(`${api.extensionStatus.path}?businessId=${businessId}`, { headers });
    expect(extStatusResp.status).toBe(200);
    const extStatus = api.extensionStatus.res.parse(await extStatusResp.json());
    expect(extStatus).toMatchObject({
      paired: true,
      connected: true,
      browser: "Microsoft Edge",
      os: "Windows",
      extensionVersion: "1.0.0",
    });
    const devicesWithExt = api.listDevices.res.parse(await (await app.request(`/v1/businesses/${businessId}/devices`, { headers })).json());
    expect(devicesWithExt.find((d) => d.kind === "extension")).toMatchObject({
      kind: "extension",
      workerOnline: true,
      metadata: { browser: "Microsoft Edge", os: "Windows", extensionVersion: "1.0.0" },
    });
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
    const uploadId = newId("deliverable");
    const ticket = { id: uploadId, contentId: newId("content"), fileName: "reel.mp4", sizeBytes: 120, mime: "video/mp4", expiresAt: now };
    const referenceId = newId("styleReference");
    await db.query("select public.mos_commit_style_ops($1::jsonb)", [JSON.stringify([
      { op: "put", entity: "style_reference", id: referenceId, businessId: cloudBusiness.id, data: { id: referenceId }, expected: null },
      { op: "put", entity: "version_upload", id: uploadId, businessId: cloudBusiness.id, data: ticket, expected: null },
    ])]);
    expect((await db.query("select id from public.style_references where id = $1", [referenceId])).rows)
      .toEqual([{ id: referenceId }]);
    expect((await db.query("select data, content_id from public.version_uploads where id = $1", [uploadId])).rows)
      .toEqual([{ data: ticket, content_id: ticket.contentId }]);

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

test("enforces cross-tenant RLS across all tables, indexes all foreign keys and hardens SECURITY DEFINER exposure", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create publication supabase_realtime;
      insert into auth.users values
        ('00000000-0000-4000-8000-000000000001'),
        ('00000000-0000-4000-8000-000000000002');
    `);
    await applyMigrationsTwice(db, true);
    await db.exec("set mos.seed_user_id = '00000000-0000-4000-8000-000000000001'");
    await db.exec(await readFile(new URL("../../../supabase/seed.sql", import.meta.url), "utf8"));

    const businessId = "biz_01M9HQREN1GJXM6N4VYRP7N9XB";
    const deviceId = newId("device");
    await db.query("insert into public.devices(id,business_id,name,token_hash) values ($1,$2,$3,$4)", [
      deviceId, businessId, "Mac-01", "d".repeat(64),
    ]);
    await db.query("insert into public.link_codes(id,business_id,expires_at) values ($1,$2,clock_timestamp() + interval '10 minutes')", [
      "e".repeat(64), businessId,
    ]);
    const jobId = newId("job");
    const now = new Date().toISOString();
    await db.query("insert into public.jobs(id,business_id,data) values ($1,$2,$3)", [
      jobId, businessId, Job.parse({
        id: jobId, businessId, type: "proxy", status: "completed", createdAt: now, updatedAt: now,
        input: {}, idempotencyKey: "rls-audit-job",
      }),
    ]);
    const intId = newId("integration");
    const snpDayId = newId("snapshot");
    const snpPostId = newId("snapshot");
    const attachmentId = newId("attachment");
    const referenceId = newId("styleReference");
    const reservation = newId("styleReference");
    await db.query("select public.mos_commit_style_ops($1::jsonb)", [JSON.stringify([
      { op: "put", entity: "style_reference", id: referenceId, businessId, expected: null,
        data: { id: referenceId, reference: { id: referenceId, businessId } } },
      { op: "put", entity: "style_reference", id: reservation, businessId, expected: null, data: { id: reservation } },
    ])]);
    await expect(db.query("select public.mos_commit_style_ops($1::jsonb)", [JSON.stringify([{ op: "check", entity: "style_reference", id: referenceId, expected: 0 }])])).rejects.toThrow(/version conflict/i);
    const { rows: [piece] } = await db.query<{ id: string }>(`
      select c.id from public.contents c
      where c.business_id = $1 and not exists (
        select from public.revisions r where r.business_id = c.business_id and r.content_id = c.id
      ) limit 1
    `, [businessId]);
    const contentId = piece!.id;
    await db.query("insert into public.rule_attachments(id,business_id,data) values ($1,$2,$3)", [
      attachmentId, businessId, { id: attachmentId, ruleId: newId("rule"), objectKey: "test.webp" },
    ]);
    await db.query(
      "insert into public.analytics_integrations(id,business_id,provider,status,mode,secrets) values ($1,$2,'meta','connected','oauth',$3::jsonb)",
      [intId, businessId, JSON.stringify({ accessToken: "top-secret-token" })],
    );
    await db.query(
      "insert into public.analytics_daily_snapshots(id,business_id,provider,source,snapshot_date,views,interactions) values ($1,$2,'instagram','csv_import','2026-12-10',1200,90)",
      [snpDayId, businessId],
    );
    await db.query(
      "insert into public.analytics_post_snapshots(id,business_id,content_id,provider,source,external_id,title,views) values ($1,$2,$3,'instagram','csv_import','ext_1','Reel prueba',1200)",
      [snpPostId, businessId, contentId],
    );

    // 1. Every foreign key in public must have a valid prefix index.
    const unindexedFks = await db.query<{ tbl: string; conname: string }>(`
      select c.conrelid::regclass::text as tbl, c.conname
      from pg_constraint c
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and not exists (
          select 1 from pg_index i
          where i.indrelid = c.conrelid and i.indisvalid
            and (string_to_array(i.indkey::text, ' '))[1:array_length(c.conkey,1)] = (
              select array_agg(x::text order by o) from unnest(c.conkey) with ordinality as u(x,o)
            )
        )
    `);
    expect(unindexedFks.rows).toEqual([]);

    // 2. Partial indexes for multi-tenant job claim and processing device revocation exist.
    const partialIndexes = await db.query<{ indexname: string }>(
      "select indexname from pg_indexes where schemaname = 'public' and tablename = 'jobs' and indexname in ('jobs_business_claim_idx','jobs_processing_claimed_by_idx') order by indexname",
    );
    expect(partialIndexes.rows.map((r) => r.indexname)).toEqual([
      "jobs_business_claim_idx",
      "jobs_processing_claimed_by_idx",
    ]);

    // 3. asset_uploads has touch_updated_at trigger and non-negative version check.
    const uploadTriggers = await db.query<{ tgname: string }>(
      "select tgname from pg_trigger where tgrelid = 'public.asset_uploads'::regclass and tgname = 'touch_updated_at'",
    );
    expect(uploadTriggers.rows).toHaveLength(1);
    const badAsset = newId("asset");
    await expect(db.query(
      "insert into public.asset_uploads(id,business_id,version,data) values ($1,$2,-1,$3)",
      [badAsset, businessId, { id: badAsset }],
    )).rejects.toThrow(/check constraint/i);

    // 4. Least privilege on public functions: no SECURITY DEFINER or trigger helper executable by anon/authenticated.
    const exposedFns = await db.query<{ proname: string }>(`
      select proname from pg_proc
      where pronamespace = 'public'::regnamespace
        and (has_function_privilege('anon', oid, 'EXECUTE') or has_function_privilege('authenticated', oid, 'EXECUTE'))
      order by proname
    `);
    expect(exposedFns.rows).toEqual([]);

    // 5. RLS plan does not double-evaluate mos_is_member per row.
    await db.exec("set role authenticated; set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001'");
    const plan = await db.query<{ "QUERY PLAN": string }>(
      "explain select * from public.jobs where business_id = $1", [businessId],
    );
    const planText = plan.rows.map((r) => r["QUERY PLAN"]).join("\n");
    expect(planText).not.toContain("mos_is_member");

    // 6. User 1 sees their own rows across readable tables, never sensitive columns or write access.
    expect((await db.query("select id from public.organizations")).rows).toHaveLength(1);
    expect((await db.query("select organization_id from public.members")).rows).toHaveLength(1);
    expect((await db.query("select id from public.businesses")).rows).toHaveLength(1);
    expect((await db.query("select id from public.campaigns")).rows).toHaveLength(1);
    expect((await db.query("select id from public.contents")).rows).toHaveLength(2);
    expect((await db.query("select id from public.revisions")).rows).toHaveLength(1);
    expect((await db.query("select id from public.calendar")).rows).toHaveLength(1);
    expect((await db.query("select id from public.jobs")).rows).toHaveLength(1);
    expect((await db.query("select id from public.style_references")).rows).toEqual([{ id: referenceId }]);
    expect((await db.query("select id from public.notifications")).rows).toHaveLength(1);
    expect((await db.query("select id, name, kind, paired_at, last_seen_at, capabilities, metadata from public.devices")).rows).toHaveLength(1);
    expect((await db.query("select business_id, expires_at from public.link_codes")).rows).toHaveLength(1);
    expect((await db.query("select id, provider, status from public.analytics_integrations")).rows).toHaveLength(1);
    expect((await db.query("select id, views from public.analytics_daily_snapshots")).rows).toHaveLength(1);
    expect((await db.query("select id, title from public.analytics_post_snapshots")).rows).toHaveLength(1);
    expect((await db.query("select id from public.rule_attachments")).rows).toEqual([{ id: attachmentId }]);
    await expect(db.query("select secrets from public.analytics_integrations")).rejects.toThrow("permission denied");
    await expect(db.query("select token_hash from public.devices")).rejects.toThrow("permission denied");
    await expect(db.query("select id from public.link_codes")).rejects.toThrow("permission denied");
    await expect(db.query("select id from public.asset_uploads")).rejects.toThrow("permission denied");
    await expect(db.query("select public.mos_is_member('org_00000000000000000000000001')")).rejects.toThrow("permission denied");
    await expect(db.query("delete from public.jobs where id = $1", [jobId])).rejects.toThrow("permission denied");
    await expect(db.query("update public.businesses set version = 99 where id = $1", [businessId])).rejects.toThrow("permission denied");

    // 7. User 2 sees 0 rows across every readable table (strict multi-tenant isolation).
    await db.exec("set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002'");
    for (const [table, col] of [
      ["organizations", "id"], ["members", "organization_id"], ["businesses", "id"],
      ["assets", "id"], ["campaigns", "id"], ["contents", "id"], ["revisions", "id"],
      ["deliverables", "id"], ["jobs", "id"], ["notifications", "id"], ["publications", "id"],
      ["reports", "id"], ["calendar", "id"], ["devices", "id"], ["link_codes", "business_id"],
      ["analytics_integrations", "id"], ["analytics_daily_snapshots", "id"], ["analytics_post_snapshots", "id"],
      ["rule_attachments", "id"],
    ] as const) {
      expect((await db.query(`select ${col} from public.${table}`)).rows, `user 2 must not see ${table}`).toHaveLength(0);
    }

    // 8. anon cannot read any table or execute any RPC.
    await db.exec("reset role; set role anon");
    for (const table of [
      "organizations", "members", "businesses", "assets", "campaigns", "contents", "revisions",
      "deliverables", "jobs", "notifications", "publications", "reports", "calendar",
      "devices", "link_codes", "asset_uploads", "version_uploads",
      "analytics_integrations", "analytics_daily_snapshots", "analytics_post_snapshots", "rule_attachments",
    ]) {
      await expect(db.query(`select 1 from public.${table}`)).rejects.toThrow("permission denied");
    }
    await expect(db.query("select mos_internal.user_business_ids()")).rejects.toThrow("permission denied");
    await expect(db.query("select public.mos_clock(false)")).rejects.toThrow("permission denied");

    // 9. service_role retains access to RPCs, triggers and all tables including publications/reports.
    await db.exec("reset role; set role service_role");
    expect((await db.query("select id from public.publications")).rows).toEqual([]);
    expect((await db.query("select id from public.reports")).rows).toEqual([]);
    await db.exec("reset role");
    await db.query("delete from public.contents where id = $1", [contentId]);
    expect((await db.query("select business_id, content_id from public.analytics_post_snapshots")).rows)
      .toEqual([{ business_id: businessId, content_id: null }]);
  } finally {
    await db.close();
  }
}, 30_000);
