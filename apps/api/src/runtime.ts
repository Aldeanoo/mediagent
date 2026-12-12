import { timingSafeEqual } from "node:crypto";
import { LocalWorkspaceAnalyticsStore } from "@mos/analytics";
import { ObjectStorage, SupabaseStorageProvider } from "@mos/storage";
import { Workspace, WorkspaceError } from "@mos/workspace";
import { createClient } from "@supabase/supabase-js";
import { createAnalyticsService } from "./analytics-service.ts";
import { PostgresAnalyticsStore, SupabaseAnalyticsStore } from "./analytics-store.ts";
import { createApp } from "./app.ts";
import { hash, supabaseVerifier } from "./auth.ts";
import { minimaxChat } from "./chat.ts";
import { modalExecutor } from "./compute-modal.ts";
import { createCompute, modalBusinessIds } from "./compute.ts";
import { MemoryRepo } from "./memory-repo.ts";
import { minimaxOnboardingResearch } from "./onboarding-research.ts";
import { PostgresRepo } from "./postgres-repo.ts";
import { minimaxRevisionPlanner } from "./revise-planner.ts";
import { SupabaseRepo } from "./supabase-repo.ts";

export interface RuntimeAppOptions {
  serverless?: boolean;
}

export function createRuntimeApp(
  env: NodeJS.ProcessEnv = process.env,
  options: RuntimeAppOptions = {},
) {
  const serverless = options.serverless ?? env.VERCEL === "1";
  const connection = env.SUPABASE_DB_URL?.trim() || undefined;
  const supabaseUrl = env.SUPABASE_URL?.trim() || undefined;
  const serviceRole = env.SUPABASE_SERVICE_ROLE_KEY?.trim() || undefined;
  const supabase = supabaseUrl && serviceRole ? createClient(supabaseUrl, serviceRole, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  }) : undefined;
  const repo = supabase
    ? new SupabaseRepo(supabase)
    : connection
      ? new PostgresRepo(connection, { max: serverless ? 1 : 8 })
      : new MemoryRepo();
  const analyticsStore = supabase
    ? new SupabaseAnalyticsStore(supabase)
    : connection
      ? new PostgresAnalyticsStore(connection, { max: serverless ? 1 : 4 })
      : undefined;
  const localRoot = serverless ? undefined : env.MOS_WORKSPACES_DIR;
  const analyticsService = createAnalyticsService({
    repo,
    store: analyticsStore,
    env,
    storeForBusiness: !analyticsStore && localRoot ? async (businessId) => {
      try {
        return new LocalWorkspaceAnalyticsStore(await Workspace.open(businessId, localRoot));
      } catch (error) {
        if (error instanceof WorkspaceError && error.code === "not_found") return undefined;
        throw error;
      }
    } : undefined,
  });
  const port = Number(env.PORT || 8787);
  const hostname = env.MOS_API_HOST || "127.0.0.1";
  const devToken = env.MOS_DEV_TOKEN;
  if (devToken && (serverless || supabase || connection || !["127.0.0.1", "::1"].includes(hostname) || devToken.length < 32)) {
    throw new Error("MOS_DEV_TOKEN requiere modo en memoria, servidor en loopback y un token de al menos 32 caracteres.");
  }
  if (!supabase && !connection && env.NODE_ENV !== "test") {
    console.warn(
      serverless
        ? "Modo en memoria en serverless: los datos no persisten entre invocaciones. Configura SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY."
        : "Modo en memoria. Configura SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY para persistir los datos.",
    );
  }
  const storageProvider = env.STORAGE_PROVIDER || "supabase";
  if (storageProvider !== "supabase") throw new Error("STORAGE_PROVIDER debe ser supabase.");
  const bucket = env.SUPABASE_STORAGE_BUCKET || "marketing-os";
  const storage = supabase ? new ObjectStorage(new SupabaseStorageProvider(supabase, bucket)) : undefined;
  const modalBusinesses = modalBusinessIds(env.MOS_MODAL_BUSINESS_IDS);
  const modal = supabase && supabaseUrl && storage && modalBusinesses.size ? (() => {
    const isPrivate = async () => {
      const { data, error } = await supabase.storage.getBucket(bucket);
      return !error && data?.public === false;
    };
    const executor = modalExecutor(env, { origin: new URL(supabaseUrl).origin, bucket, isPrivate });
    return executor ? { executor, storage, businesses: modalBusinesses, isPrivate } : undefined;
  })() : undefined;
  const compute = createCompute(repo, modal);
  const verifySupabase = supabaseVerifier(supabaseUrl, env.SUPABASE_ANON_KEY?.trim() || undefined);
  const verifyUser = devToken
    ? async (token: string) => timingSafeEqual(Buffer.from(hash(token)), Buffer.from(hash(devToken)))
      ? "00000000-0000-4000-8000-000000000001"
      : null
    : verifySupabase;
  const minimaxConfig = { apiKey: env.MINIMAX_API_KEY, baseURL: env.MINIMAX_BASE_URL, model: env.MINIMAX_MODEL };
  const databaseKind = supabase ? "supabase" as const : connection ? "postgres" as const : "memory" as const;
  const app = createApp({
    repo,
    verifyUser,
    databaseKind,
    analyticsService,
    chat: minimaxChat({ ...minimaxConfig, label: env.MINIMAX_MODEL_LABEL, env }),
    onboardingResearch: minimaxOnboardingResearch({ ...minimaxConfig, env }),
    revisionPlanner: minimaxRevisionPlanner(minimaxConfig),
    storage,
    compute,
    webOrigin: env.MOS_WEB_ORIGIN || undefined,
    linkVerifyUrl: env.MOS_LINK_VERIFY_URL || undefined,
  });

  return { app, compute, port, hostname, databaseKind };
}
