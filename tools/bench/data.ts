import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const { PGlite } = require("@electric-sql/pglite") as typeof import("@electric-sql/pglite");

const lock = "C:/Users/Aldea/AppData/Local/Temp/mos-bench.lock";
for (;;) {
  try {
    await mkdir(lock);
    await writeFile(`${lock}/owner.txt`, "perf/data latestWebsiteBuild synthetic benchmark\n");
    break;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
}

const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1]!;
const db = new PGlite();
try {
  await db.exec(`create table jobs(id text primary key, business_id text not null, data jsonb not null);
    create index jobs_website_build_latest on jobs (business_id, (data->>'createdAt') desc, id desc)
      where data->>'type' = 'build_website';`);
  const businesses = ["biz_a", "biz_b", "biz_c"];
  for (const businessId of businesses) {
    for (let base = 0; base < 2000; base += 100) {
      const values: string[] = [];
      const params: unknown[] = [];
      for (let offset = 0; offset < 100; offset++) {
        const n = base + offset;
        const id = `job_${businessId}_${String(n).padStart(5, "0")}`;
        const data = { id, type: n % 10 === 0 ? "build_website" : "proxy", createdAt: new Date(1_700_000_000_000 + n * 1000).toISOString(), status: "completed", result: { bytes: 4096 } };
        params.push(id, businessId, data);
        values.push(`($${params.length - 2}, $${params.length - 1}, $${params.length})`);
      }
      await db.query(`insert into jobs values ${values.join(",")}`, params);
    }
  }
  const timings = { scan: [] as number[], indexed: [] as number[] };
  let scanBytes = 0;
  let indexedBytes = 0;
  for (let i = 0; i < 30; i++) {
    const businessId = businesses[i % businesses.length]!;
    let start = performance.now();
    const full = await db.query<{ id: string; data: { type: string; createdAt: string } }>("select id,data from jobs where business_id=$1", [businessId]);
    const latest = full.rows.filter(({ data }) => data.type === "build_website")
      .sort((a, b) => b.data.createdAt.localeCompare(a.data.createdAt) || b.id.localeCompare(a.id))[0];
    timings.scan.push(performance.now() - start);
    scanBytes += Buffer.byteLength(JSON.stringify(full.rows));
    if (!latest) throw new Error("Synthetic fixture has no website build");

    start = performance.now();
    const result = await db.query<{ id: string; data: unknown }>(
      "select id,data from jobs where business_id=$1 and data->>'type'='build_website' order by data->>'createdAt' desc,id desc limit 1", [businessId]);
    timings.indexed.push(performance.now() - start);
    indexedBytes += Buffer.byteLength(JSON.stringify(result.rows));
  }
  const plan = await db.query("explain (analyze, buffers, format json) select id,data from jobs where business_id='biz_a' and data->>'type'='build_website' order by data->>'createdAt' desc,id desc limit 1");
  console.log(JSON.stringify({ label: "synthetic-volume only", setup: { businesses: 3, jobsPerBusiness: 2000, websiteBuildsPerBusiness: 200 }, iterations: 30,
    scan: { p50Ms: percentile(timings.scan, .5), p95Ms: percentile(timings.scan, .95), averageRows: 2000, averageBytes: Math.round(scanBytes / 30) },
    indexed: { p50Ms: percentile(timings.indexed, .5), p95Ms: percentile(timings.indexed, .95), averageRows: 1, averageBytes: Math.round(indexedBytes / 30) }, plan: plan.rows[0] }, null, 2));
} finally {
  await db.close();
  await rm(lock, { recursive: true, force: true });
}
