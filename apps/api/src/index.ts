import { timingSafeEqual } from "node:crypto";
import { ObjectStorage, SupabaseStorageProvider } from "@mos/storage";
import { createClient } from "@supabase/supabase-js";
import { serve } from "@hono/node-server";
import { minimaxChat } from "./chat.ts";
import { minimaxOnboardingResearch } from "./onboarding-research.ts";
import { LocalWorkspaceAnalyticsStore } from "@mos/analytics";
import { Workspace, WorkspaceError } from "@mos/workspace";
import { createAnalyticsService } from "./analytics-service.ts";
import { PostgresAnalyticsStore, SupabaseAnalyticsStore } from "./analytics-store.ts";
import { createApp } from "./app.ts";
import { hash, supabaseVerifier } from "./auth.ts";
import { loadEnv } from "./env.ts";
import { MemoryRepo } from "./memory-repo.ts";
import { PostgresRepo } from "./postgres-repo.ts";
import { SupabaseRepo } from "./supabase-repo.ts";
import { minimaxRevisionPlanner } from "./revise-planner.ts";
import { modalExecutor } from "./compute-modal.ts";
import { createCompute, modalBusinessIds } from "./compute.ts";

loadEnv();
const connection = process.env.SUPABASE_DB_URL;
const supabaseUrl = process.env.SUPABASE_URL;
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = supabaseUrl && serviceRole ? createClient(supabaseUrl, serviceRole, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
}) : undefined;
const repo = supabase ? new SupabaseRepo(supabase) : connection ? new PostgresRepo(connection) : new MemoryRepo();
const analyticsStore = supabase
  ? new SupabaseAnalyticsStore(supabase)
  : connection
    ? new PostgresAnalyticsStore(connection)
    : undefined;
const localRoot = process.env.MOS_WORKSPACES_DIR;
const analyticsService = createAnalyticsService({
  repo, store: analyticsStore,
  storeForBusiness: !analyticsStore && localRoot ? async (businessId) => {
    try {
      return new LocalWorkspaceAnalyticsStore(await Workspace.open(businessId, localRoot));
    } catch (error) {
      if (error instanceof WorkspaceError && error.code === "not_found") return undefined;
      throw error;
    }
  } : undefined,
});
const port = Number(process.env.PORT || 8787);
const hostname = process.env.MOS_API_HOST || "127.0.0.1";
const devToken = process.env.MOS_DEV_TOKEN;
if (devToken && (supabase || connection || !["127.0.0.1", "::1"].includes(hostname) || devToken.length < 32)) {
  throw new Error("MOS_DEV_TOKEN requiere modo en memoria, servidor en loopback y un token de al menos 32 caracteres.");
}
if (!supabase && !connection) console.warn("Modo en memoria. Configura SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY para persistir los datos.");
const storageProvider = process.env.STORAGE_PROVIDER || "supabase";
if (storageProvider !== "supabase") throw new Error("STORAGE_PROVIDER debe ser supabase.");
const bucket = process.env.SUPABASE_STORAGE_BUCKET || "marketing-os";
const storage = supabase ? new ObjectStorage(new SupabaseStorageProvider(supabase, bucket)) : undefined;
const modalBusinesses = modalBusinessIds(process.env.MOS_MODAL_BUSINESS_IDS);
const modal = supabase && supabaseUrl && storage && modalBusinesses.size ? (() => {
  const isPrivate = async () => {
    const { data, error } = await supabase.storage.getBucket(bucket);
    return !error && data?.public === false;
  };
  const executor = modalExecutor(process.env, { origin: new URL(supabaseUrl).origin, bucket, isPrivate });
  return executor ? { executor, storage, businesses: modalBusinesses, isPrivate } : undefined;
})() : undefined;
const compute = createCompute(repo, modal);
const verifySupabase = supabaseVerifier(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);
const verifyUser = devToken
  ? async (token: string) => timingSafeEqual(Buffer.from(hash(token)), Buffer.from(hash(devToken)))
    ? "00000000-0000-4000-8000-000000000001"
    : null
  : verifySupabase;
const minimaxConfig = { apiKey: process.env.MINIMAX_API_KEY, baseURL: process.env.MINIMAX_BASE_URL, model: process.env.MINIMAX_MODEL };
const app = createApp({
  repo, verifyUser,
  databaseKind: supabase ? "supabase" : connection ? "postgres" : "memory",
  analyticsService,
  chat: minimaxChat({ ...minimaxConfig, label: process.env.MINIMAX_MODEL_LABEL }),
  onboardingResearch: minimaxOnboardingResearch(minimaxConfig),
  revisionPlanner: minimaxRevisionPlanner(minimaxConfig),
  storage, compute,
  webOrigin: process.env.MOS_WEB_ORIGIN || undefined,
  linkVerifyUrl: process.env.MOS_LINK_VERIFY_URL || undefined,
});
serve({ fetch: app.fetch, port, hostname }, (info) => console.log(`Marketing OS API en http://${hostname}:${info.port}`));
compute.start();
