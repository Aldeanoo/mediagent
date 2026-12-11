import { readdir, readFile } from "node:fs/promises";
import pg from "pg";
import { loadEnv, root } from "./env.ts";

loadEnv();
const connectionString = process.env.SUPABASE_DB_URL;
if (!connectionString) {
  console.error("Aplica los archivos de supabase/migrations en orden desde el SQL Editor de Supabase. Para aplicarlos desde la CLI, define SUPABASE_DB_URL y vuelve a ejecutar pnpm --filter @mos/api db:migrate.");
  process.exitCode = 1;
} else {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 10_000 });
  try {
    const directory = new URL("supabase/migrations/", root);
    const files = (await readdir(directory)).filter((name) => /^\d+_.*\.sql$/.test(name)).sort();
    await client.connect();
    await client.query("select pg_advisory_lock(813743291)");
    await client.query("create schema if not exists mos_internal");
    await client.query("create table if not exists mos_internal.migrations(name text primary key, applied_at timestamptz not null default now())");
    for (const name of files) {
      if ((await client.query("select 1 from mos_internal.migrations where name = $1", [name])).rowCount) continue;
      await client.query("begin");
      try {
        await client.query(await readFile(new URL(name, directory), "utf8"));
        await client.query("insert into mos_internal.migrations(name) values ($1)", [name]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
      console.log("Migración aplicada", name);
    }
    console.log("Migraciones al día.");
  } catch (error) {
    console.error("No se pudieron aplicar las migraciones.", (error as { code?: string }).code ?? "Error de conexión");
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}
