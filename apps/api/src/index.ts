import { timingSafeEqual } from "node:crypto";
import { storageFromEnv } from "@mos/storage";
import { serve } from "@hono/node-server";
import { minimaxChat } from "./chat.ts";
import { createApp } from "./app.ts";
import { hash, supabaseVerifier } from "./auth.ts";
import { loadEnv } from "./env.ts";
import { MemoryRepo } from "./memory-repo.ts";
import { PostgresRepo } from "./postgres-repo.ts";

loadEnv();
const connection = process.env.SUPABASE_DB_URL;
const repo = connection ? new PostgresRepo(connection) : new MemoryRepo();
const port = Number(process.env.PORT || 8787);
const hostname = process.env.MOS_API_HOST || "127.0.0.1";
const devToken = process.env.MOS_DEV_TOKEN;
if (devToken && (connection || !["127.0.0.1", "::1"].includes(hostname) || devToken.length < 32)) {
  throw new Error("MOS_DEV_TOKEN requiere modo en memoria, servidor en loopback y un token de al menos 32 caracteres.");
}
if (!connection) console.warn("Modo en memoria. Los datos se pierden al reiniciar. Configura SUPABASE_DB_URL para persistirlos.");
const verifySupabase = supabaseVerifier(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);
const verifyUser = devToken
  ? async (token: string) => timingSafeEqual(Buffer.from(hash(token)), Buffer.from(hash(devToken)))
    ? "00000000-0000-4000-8000-000000000001"
    : null
  : verifySupabase;
const app = createApp({
  repo, verifyUser,
  chat: minimaxChat({ apiKey: process.env.MINIMAX_API_KEY, baseURL: process.env.MINIMAX_BASE_URL, model: process.env.MINIMAX_MODEL }),
  storage: storageFromEnv(process.env),
  webOrigin: process.env.MOS_WEB_ORIGIN || undefined,
  linkVerifyUrl: process.env.MOS_LINK_VERIFY_URL || undefined,
});
serve({ fetch: app.fetch, port, hostname }, (info) => console.log(`Marketing OS API en http://${hostname}:${info.port}`));

