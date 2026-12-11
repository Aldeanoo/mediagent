import { storageFromEnv } from "@mos/storage";
import { serve } from "@hono/node-server";
import { minimaxChat } from "./chat.ts";
import { createApp } from "./app.ts";
import { supabaseVerifier } from "./auth.ts";
import { loadEnv } from "./env.ts";
import { MemoryRepo } from "./memory-repo.ts";
import { PostgresRepo } from "./postgres-repo.ts";

loadEnv();
const connection = process.env.SUPABASE_DB_URL;
const repo = connection ? new PostgresRepo(connection) : new MemoryRepo();
if (!connection) console.warn("Modo en memoria. Los datos se pierden al reiniciar. Configura SUPABASE_DB_URL para persistirlos.");
const app = createApp({
  repo, verifyUser: supabaseVerifier(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY),
  chat: minimaxChat({ apiKey: process.env.MINIMAX_API_KEY, baseURL: process.env.MINIMAX_BASE_URL, model: process.env.MINIMAX_MODEL }),
  storage: storageFromEnv(process.env),
  webOrigin: process.env.MOS_WEB_ORIGIN || undefined,
});
const port = Number(process.env.PORT || 8787);
const hostname = process.env.MOS_API_HOST || "127.0.0.1";
serve({ fetch: app.fetch, port, hostname }, (info) => console.log(`Marketing OS API en http://${hostname}:${info.port}`));

