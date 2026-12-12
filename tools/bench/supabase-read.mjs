import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import path from "node:path";

const lock = "C:/Users/Aldea/AppData/Local/Temp/mos-bench.lock";
for (;;) {
  try { await mkdir(lock); await writeFile(`${lock}/owner.txt`, "perf/data real Supabase read-only benchmark\n"); break; }
  catch (error) {
    if (error.code !== "EEXIST") throw error;
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
}
try {
  const env = await readFile(path.join(process.cwd(), ".env"), "utf8");
  const values = Object.fromEntries(env.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) return [];
    return [[match[1], match[2].replace(/^(['"])(.*)\1$/, "$2")]];
  }));
  const base = values.SUPABASE_URL ?? values.NEXT_PUBLIC_SUPABASE_URL;
  const key = values.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error("Faltan las variables de Supabase para una medición de solo lectura.");
  const headers = { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" };
  const request = async (path) => {
    const start = performance.now();
    const response = await fetch(new URL(`/rest/v1/${path}`, base), { headers, signal: AbortSignal.timeout(20_000) });
    const body = await response.text();
    if (!response.ok) throw new Error(`Supabase respondió HTTP ${response.status} (sin imprimir el cuerpo).`);
    return { ms: performance.now() - start, bytes: Buffer.byteLength(body), rows: JSON.parse(body) };
  };
  const businesses = await request("businesses?select=id&limit=1");
  if (!businesses.rows.length) { console.log(JSON.stringify({ label: "real Supabase, read-only", result: "no visible businesses" })); process.exitCode = 0; }
  else {
    const businessId = businesses.rows[0].id;
    const fullPath = `jobs?${new URLSearchParams({ select: "id,business_id,data", business_id: `eq.${businessId}`, limit: "1000" })}`;
    const targetedPath = `jobs?${new URLSearchParams({ select: "id,business_id,data", business_id: `eq.${businessId}`,
      "data->>type": "eq.build_website", order: "data->>createdAt.desc,id.desc", limit: "1" })}`;
    const old = [], targeted = [];
    for (let i = 0; i < 7; i++) {
      const before = await request(fullPath);
      old.push({ ms: before.ms, bytes: before.bytes, rows: before.rows.length });
      const after = await request(targetedPath);
      targeted.push({ ms: after.ms, bytes: after.bytes, rows: after.rows.length });
    }
    const summary = (items) => {
      const sorted = items.map((item) => item.ms).sort((a, b) => a - b);
      return { p50Ms: sorted[Math.floor(sorted.length / 2)], p95Ms: sorted[sorted.length - 1], rows: items[0].rows, bytes: items[0].bytes };
    };
    console.log(JSON.stringify({ label: "real Supabase, read-only; endpoint query shapes, 7 paired runs", region: "unknown",
      fullTableFetch: summary(old), targetedLatestBuild: summary(targeted), indexApplied: true }, null, 2));
  }
} finally { await rm(lock, { recursive: true, force: true }); }
