import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const { PGlite } = require("@electric-sql/pglite") as typeof import("@electric-sql/pglite");

const lock = "C:/Users/Aldea/AppData/Local/Temp/mos-bench.lock";
for (;;) {
  try {
    await mkdir(lock);
    await writeFile(`${lock}/owner.txt`, "perf/data assets-jobs-search synthetic benchmark\n");
    break;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
}

const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1]!;
const db = new PGlite();
const businesses = ["biz_a", "biz_b", "biz_c"];
const detail = "Italiano auténtico, horno de leña y mozzarella fresca. ".repeat(12);
const payload = (kind: string, id: string, n: number) => ({
  id, kind, fileName: n === 42 ? "only-match-asset-42.mov" : `clip-${n}.mov`, location: "remote-only", objectKey: `biz/${id}/original.mov`,
  originalPath: `D:/media/${id}/original.mov`, mime: "video/quicktime", sizeBytes: 120_000_000,
  durationSeconds: 38.5, createdAt: new Date(1_700_000_000_000 + n * 1000).toISOString(),
  analysis: { description: detail, tags: ["pizza", "forno", "impasto"], people: ["chef"], moments: Array.from({ length: 8 }, (_, j) => ({ at: j * 2, label: detail.slice(0, 60) })), suggestedUses: ["reel", "story"], quality: "good" },
  derived: { proxy: `workspaces/biz/proxy-${n}.mp4`, poster: `workspaces/biz/poster-${n}.jpg` },
});

try {
  await db.exec(`create table assets(id text primary key,business_id text not null,updated_at timestamptz not null,data jsonb not null);
    create table jobs(id text primary key,business_id text not null,updated_at timestamptz not null,data jsonb not null);
    create index assets_business_updated on assets(business_id,updated_at,id);
    create index jobs_business_updated on jobs(business_id,updated_at,id);`);
  for (const businessId of businesses) {
    for (const [table, count] of [["assets", 5000], ["jobs", 2000]] as const) {
      for (let base = 0; base < count; base += 500) {
        const rows: unknown[] = [];
        for (let offset = 0; offset < Math.min(500, count - base); offset++) {
          const n = base + offset;
          const stamp = new Date(1_700_000_000_000 + n * 1000).toISOString();
          const entityId = `${table === "assets" ? "ast" : "job"}_${businessId}_${String(n).padStart(5, "0")}`;
          const data = table === "assets" ? payload(n % 3 ? "video" : "photo", entityId, n) : {
            id: entityId, businessId, type: n % 10 ? "proxy" : "build_website", status: "completed", createdAt: stamp, updatedAt: stamp,
            progress: 100, result: { summary: detail, files: Array.from({ length: 5 }, (_, j) => `exports/${j}.mp4`) }, input: { assetId: `ast_${businessId}_${String(n).padStart(5, "0")}`, options: { notes: detail } },
          };
          rows.push([entityId, businessId, stamp, data]);
        }
        const params = rows.flat();
        const values = rows.map((_, i) => `($${i * 4 + 1},$${i * 4 + 2},$${i * 4 + 3},$${i * 4 + 4})`).join(",");
        await db.query(`insert into ${table} values ${values}`, params);
      }
    }
  }
  const report: Record<string, unknown> = { label: "synthetic-volume only", setup: { businesses: 3, assetsPerBusiness: 5000, jobsPerBusiness: 2000, iterationsPerCase: 5 } };
  for (const table of ["assets", "jobs"] as const) {
    const times: number[] = [];
    let bytes = 0;
    let rows = 0;
    for (let i = 0; i < 5; i++) {
      const businessId = businesses[i % 3]!;
      const start = performance.now();
      const result = await db.query(`select id,business_id,updated_at,data from ${table} where business_id=$1 order by updated_at desc,id desc`, [businessId]);
      times.push(performance.now() - start);
      rows += result.rows.length;
      bytes += Buffer.byteLength(JSON.stringify(result.rows));
    }
    const plan = await db.query(`explain (analyze,buffers,format json) select id,business_id,updated_at,data from ${table} where business_id='biz_a' order by updated_at desc,id desc`);
    report[`${table}Before`] = { p50Ms: percentile(times, .5), p95Ms: percentile(times, .95), averageRows: rows / 5, averageBytes: Math.round(bytes / 5), plan: plan.rows[0] };

    await db.exec(`create index ${table}_business_updated_id on ${table}(business_id,updated_at desc,id desc)`);

    const pageTimes: number[] = [];
    let pageBytes = 0;
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      const page = await db.query(`select id,business_id,updated_at,data from ${table} where business_id=$1 order by updated_at desc,id desc limit 100`, [businesses[i % 3]]);
      pageTimes.push(performance.now() - start);
      pageBytes += Buffer.byteLength(JSON.stringify(page.rows));
    }
    const pagePlan = await db.query(`explain (analyze,buffers,format json) select id,business_id,updated_at,data from ${table} where business_id='biz_a' order by updated_at desc,id desc limit 100`);
    report[`${table}AfterPage`] = { p50Ms: percentile(pageTimes, .5), p95Ms: percentile(pageTimes, .95), averageRows: 100, averageBytes: Math.round(pageBytes / 5), plan: pagePlan.rows[0] };
  }
  const searchTimes: number[] = [];
  let searchBytes = 0;
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    const result = await db.query("select id,data from assets where business_id=$1", [businesses[i % 3]]);
    const matching = result.rows.filter((row) => JSON.stringify(row.data).toLocaleLowerCase().includes("only-match-asset-42"));
    searchTimes.push(performance.now() - start);
    searchBytes += Buffer.byteLength(JSON.stringify(result.rows));
    if (matching.length !== 1) throw new Error("Synthetic search fixture mismatch");
  }
  const searchPlan = await db.query("explain (analyze,buffers,format json) select id,data from assets where business_id='biz_a'");
  report.searchBefore = { p50Ms: percentile(searchTimes, .5), p95Ms: percentile(searchTimes, .95), averageRows: 5000, averageBytes: Math.round(searchBytes / 5), plan: searchPlan.rows[0] };
  const searchAfterTimes: number[] = [];
  let searchAfterBytes = 0;
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    const searchText = "concat_ws(' ',data->>'fileName',data->>'kind',(data->'analysis')::text)";
    const predicate = `(${searchText} ilike $2 or ${searchText} ~* $3)`;
    const count = await db.query(`select count(*)::int as total from assets where business_id=$1 and ${predicate}`,
      [businesses[i % 3], "%only-match-asset-42%", "o.*n.*l.*y.*-.*m.*a.*t.*c.*h.*-.*a.*s.*s.*e.*t.*-.*4.*2"]);
    if (count.rows[0]?.total !== 1) throw new Error("Synthetic SQL search count mismatch");
    const result = await db.query(
      `select id,business_id,updated_at,data from assets where business_id=$1 and ${predicate}
       order by updated_at desc,id desc limit 500`, [businesses[i % 3], "%only-match-asset-42%", "o.*n.*l.*y.*-.*m.*a.*t.*c.*h.*-.*a.*s.*s.*e.*t.*-.*4.*2"]);
    searchAfterTimes.push(performance.now() - start);
    searchAfterBytes += Buffer.byteLength(JSON.stringify(result.rows));
    if (result.rows.length !== 1) throw new Error("Synthetic SQL search fixture mismatch");
  }
  const searchAfterPlan = await db.query(`explain (analyze,buffers,format json) select id,business_id,updated_at,data from assets
    where business_id='biz_a' and (concat_ws(' ',data->>'fileName',data->>'kind',(data->'analysis')::text) ilike '%only-match-asset-42%'
    or concat_ws(' ',data->>'fileName',data->>'kind',(data->'analysis')::text) ~* 'o.*n.*l.*y.*-.*m.*a.*t.*c.*h.*-.*a.*s.*s.*e.*t.*-.*4.*2')
    order by updated_at desc,id desc limit 500`);
  report.searchAfterSqlCandidates = { p50Ms: percentile(searchAfterTimes, .5), p95Ms: percentile(searchAfterTimes, .95), averageRows: 1, averageBytes: Math.round(searchAfterBytes / 5), plan: searchAfterPlan.rows[0] };
  console.log(JSON.stringify(report, null, 2));
} finally {
  await db.close();
  await rm(lock, { recursive: true, force: true });
}
