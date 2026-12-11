import { randomBytes } from "node:crypto";
import {
  AnalyticsProviderId,
  ConnectIntegrationBody,
  ConnectIntegrationResponse,
  ImportCsvBody,
  ImportCsvResponse,
  IntegrationSummary,
  OAuthCallbackResult,
  SaveUmamiConfigBody,
  SaveUmamiConfigResponse,
  SocialAnalyticsResponse,
  SyncAnalyticsResponse,
  UmamiWebsiteConfig,
  WebAnalyticsResponse,
  WebsiteSettings,
  newId,
  type AnalyticsProviderId as ProviderId,
  type Business,
  type ContentItem,
} from "@mos/schemas";
import {
  MemoryAnalyticsStore,
  UMAMI_CLOUD_API_BASE,
  aggregateSocialAnalytics,
  buildMetaConnectUrl,
  buildTikTokConnectUrl,
  createUmamiWebsite,
  defaultUmamiScriptUrl,
  exchangeMetaCode,
  exchangeTikTokCode,
  fetchUmamiWebAnalytics,
  loginUmamiSelfHosted,
  metaConfigStatus,
  normalizeSafeUmamiBaseUrl,
  parseNativeAnalyticsCsv,
  resolveUmamiApiBase,
  syncMetaInsights,
  syncTikTokDisplay,
  syncYouTubePublic,
  tiktokConfigStatus,
  toPublicIntegrationSummary,
  youtubeConfigStatus,
  type AnalyticsStore,
  type StoredIntegration,
} from "@mos/analytics";
import type { Actor } from "./auth.ts";
import { ApiFailure, invalid } from "./errors.ts";
import { compareAndPut, getRow, requireScope } from "./operations.ts";
import type { Repo } from "./repo.ts";
import { buildWebsite } from "./website.ts";

interface PendingOAuthState {
  businessId: string;
  provider: "meta" | "tiktok";
  redirectUri: string;
  expiresAt: number;
}

const STATE_TTL_MS = 10 * 60_000;

function resolveLegacyEnvUmami(
  env: NodeJS.ProcessEnv,
  businessId: string,
): { websiteId: string; apiBaseUrl: string; token: string; mode: "cloud" | "self_hosted" } | undefined {
  try {
    const map = JSON.parse(env.MOS_ANALYTICS_UMAMI_SITES?.trim() || "{}") as Record<string, unknown>;
    const raw = map[businessId];
    if (!raw || typeof raw !== "object") return undefined;
    const entry = raw as { websiteId?: unknown; apiBaseUrl?: unknown; tokenEnv?: unknown };
    if (typeof entry.websiteId !== "string" || typeof entry.apiBaseUrl !== "string" || typeof entry.tokenEnv !== "string") {
      return undefined;
    }
    if (!/^MOS_UMAMI_READ_TOKEN_[A-Z0-9_]+$/.test(entry.tokenEnv)) return undefined;
    const token = env[entry.tokenEnv]?.trim();
    const base = normalizeSafeUmamiBaseUrl(entry.apiBaseUrl);
    if (!token || !base) return undefined;
    const mode = base.includes("api.umami.is") ? "cloud" : "self_hosted";
    return { websiteId: entry.websiteId, apiBaseUrl: base, token, mode };
  } catch {
    return undefined;
  }
}

export interface AnalyticsServiceOptions {
  repo: Repo;
  store?: AnalyticsStore;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export function createAnalyticsService(options: AnalyticsServiceOptions) {
  const { repo } = options;
  const store = options.store ?? new MemoryAnalyticsStore();
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const getNow = options.now ?? (() => new Date());
  const oauthStates = new Map<string, PendingOAuthState>();

  function pruneStates(nowMs: number) {
    for (const [key, item] of oauthStates) {
      if (item.expiresAt <= nowMs) oauthStates.delete(key);
    }
  }

  async function loadBusinessAndContents(
    businessId: string,
    actor: Actor,
  ): Promise<{ business: Business; contents: ContentItem[] }> {
    return repo.run(async (tx) => {
      const { data: business } = await getRow(tx, actor, "business", businessId);
      const contents = (await tx.list("content", [businessId])).map((row) => row.data);
      return { business, contents };
    });
  }

  async function buildIntegrationSummaries(business: Business): Promise<IntegrationSummary[]> {
    const stored = await store.listIntegrations(business.id);
    const byProvider = new Map<ProviderId, StoredIntegration>(stored.map((item) => [item.provider, item]));
    const links = business.socialLinks ?? {};
    const metaCfg = metaConfigStatus(env);
    const tiktokCfg = tiktokConfigStatus(env);
    const ytCfg = youtubeConfigStatus(env);
    const metaStored = byProvider.get("meta");
    const igStored = byProvider.get("instagram") ?? metaStored;
    const fbStored = byProvider.get("facebook") ?? metaStored;
    const ttStored = byProvider.get("tiktok");
    const ytStored = byProvider.get("youtube");
    const umamiStored = byProvider.get("umami");
    const legacyUmami = resolveLegacyEnvUmami(env, business.id);
    const umamiWebsite = business.website?.umami;

    const umamiSummary: IntegrationSummary = (() => {
      if (umamiStored) {
        return toPublicIntegrationSummary(umamiStored, {
          provider: "umami",
          mode: umamiStored.mode,
          configuredOnServer: true,
          missingEnv: [],
          profileUrl: links.website ?? business.website?.siteUrl,
        });
      }
      if (legacyUmami) {
        return {
          provider: "umami",
          status: "connected",
          mode: legacyUmami.mode === "cloud" ? "umami_cloud" : "umami_self_hosted",
          configuredOnServer: true,
          missingEnv: [],
          websiteId: legacyUmami.websiteId,
          apiBaseUrl: legacyUmami.apiBaseUrl,
          scriptUrl: defaultUmamiScriptUrl(legacyUmami.mode, legacyUmami.apiBaseUrl),
          hasCredentials: true,
          profileUrl: links.website ?? business.website?.siteUrl,
        };
      }
      return {
        provider: "umami",
        status: umamiWebsite?.enabled && umamiWebsite.websiteId ? "connected" : "disconnected",
        mode: umamiWebsite?.mode === "self_hosted" ? "umami_self_hosted" : "umami_cloud",
        configuredOnServer: true,
        missingEnv: [],
        websiteId: umamiWebsite?.websiteId,
        scriptUrl: umamiWebsite?.scriptUrl,
        apiBaseUrl: umamiWebsite?.apiBaseUrl,
        domain: umamiWebsite?.domain,
        hasCredentials: false,
        profileUrl: links.website ?? business.website?.siteUrl,
        note: "Activa Umami Cloud (plan Hobby gratis) o una instancia autoalojada desde Website Studio.",
      };
    })();

    return [
      toPublicIntegrationSummary(igStored, {
        provider: "instagram",
        mode: "oauth",
        configuredOnServer: metaCfg.configured,
        missingEnv: metaCfg.missingEnv,
        profileUrl: links.instagram,
        note: metaCfg.configured
          ? "Requiere cuenta profesional de Instagram (Empresa o Creador). También admite importación CSV de Meta Business Suite."
          : "Falta configurar la app de Meta (META_APP_ID y META_APP_SECRET). Puedes importar CSV de Meta Business Suite gratis.",
      }),
      toPublicIntegrationSummary(fbStored, {
        provider: "facebook",
        mode: "oauth",
        configuredOnServer: metaCfg.configured,
        missingEnv: metaCfg.missingEnv,
        profileUrl: links.facebook,
        note: metaCfg.configured
          ? "Conecta tu Página de Facebook mediante Meta Graph API o importa el CSV de Meta Business Suite."
          : "Falta configurar la app de Meta (META_APP_ID y META_APP_SECRET). Puedes importar CSV de Meta Business Suite gratis.",
      }),
      toPublicIntegrationSummary(ttStored, {
        provider: "tiktok",
        mode: "oauth",
        configuredOnServer: tiktokCfg.configured,
        missingEnv: tiktokCfg.missingEnv,
        profileUrl: links.tiktok,
        note: tiktokCfg.configured
          ? "Conecta TikTok con Login Kit + Display API v2 o importa el CSV de TikTok Studio para retención."
          : "Falta configurar la app de TikTok (TIKTOK_CLIENT_KEY y TIKTOK_CLIENT_SECRET). Puedes importar CSV de TikTok Studio gratis.",
      }),
      toPublicIntegrationSummary(ytStored, {
        provider: "youtube",
        mode: "public_api_key",
        configuredOnServer: ytCfg.configured,
        missingEnv: ytCfg.missingEnv,
        profileUrl: links.youtube,
        note: ytCfg.configured
          ? "Estadísticas públicas gratuitas vía YouTube Data API v3 (10.000 unidades/día). Para retención y CTR importa el CSV de YouTube Studio."
          : "Configura YOUTUBE_API_KEY (gratis en Google Cloud) o importa el CSV de YouTube Studio.",
      }),
      toPublicIntegrationSummary(byProvider.get("google_business"), {
        provider: "google_business",
        mode: "none",
        configuredOnServer: false,
        missingEnv: [],
        profileUrl: links.googleBusiness,
        note: "Google Business Profile Performance API es gratuita pero requiere solicitud de acceso aprobada en Google Cloud.",
      }),
      toPublicIntegrationSummary(byProvider.get("x"), {
        provider: "x",
        mode: "none",
        configuredOnServer: false,
        missingEnv: [],
        profileUrl: links.x,
        note: "X no ofrece lectura gratuita de analíticas (solo créditos de pago). Se conserva el enlace público del perfil.",
      }),
      toPublicIntegrationSummary(byProvider.get("linkedin"), {
        provider: "linkedin",
        mode: "none",
        configuredOnServer: false,
        missingEnv: [],
        profileUrl: links.linkedin,
        note: "LinkedIn Community Management API requiere aprobación comercial para Páginas de Empresa.",
      }),
      umamiSummary,
    ];
  }

  return {
    async listIntegrations(businessId: string, actor: Actor): Promise<IntegrationSummary[]> {
      const { business } = await loadBusinessAndContents(businessId, actor);
      return buildIntegrationSummaries(business);
    },

    async connectIntegration(
      businessId: string,
      actor: Actor,
      rawProvider: string,
      body: ConnectIntegrationBody,
      requestOrigin: string,
    ): Promise<ConnectIntegrationResponse> {
      const provider = AnalyticsProviderId.parse(rawProvider);
      const { business, contents } = await loadBusinessAndContents(businessId, actor);

      if (provider === "meta" || provider === "instagram" || provider === "facebook") {
        const canonicalProvider = "meta" as const;
        const redirectUri =
          body.redirectUri ??
          env.META_REDIRECT_URI?.trim() ??
          `${requestOrigin}/v1/businesses/${businessId}/integrations/meta/callback`;
        const state = randomBytes(24).toString("hex");
        const result = buildMetaConnectUrl({ env, redirectUri, state });
        if (result.authUrl) {
          pruneStates(getNow().getTime());
          oauthStates.set(state, {
            businessId,
            provider: canonicalProvider,
            redirectUri,
            expiresAt: getNow().getTime() + STATE_TTL_MS,
          });
        }
        return ConnectIntegrationResponse.parse({
          provider,
          status: result.status,
          authUrl: result.authUrl,
          state: result.authUrl ? state : undefined,
          missingEnv: result.missingEnv,
          message: result.message,
        });
      }

      if (provider === "tiktok") {
        const redirectUri =
          body.redirectUri ??
          env.TIKTOK_REDIRECT_URI?.trim() ??
          `${requestOrigin}/v1/businesses/${businessId}/integrations/tiktok/callback`;
        const state = randomBytes(24).toString("hex");
        const result = buildTikTokConnectUrl({ env, redirectUri, state });
        if (result.authUrl) {
          pruneStates(getNow().getTime());
          oauthStates.set(state, {
            businessId,
            provider: "tiktok",
            redirectUri,
            expiresAt: getNow().getTime() + STATE_TTL_MS,
          });
        }
        return ConnectIntegrationResponse.parse({
          provider: "tiktok",
          status: result.status,
          authUrl: result.authUrl,
          state: result.authUrl ? state : undefined,
          missingEnv: result.missingEnv,
          message: result.message,
        });
      }

      if (provider === "youtube") {
        const cfg = youtubeConfigStatus(env);
        if (!cfg.configured) {
          return ConnectIntegrationResponse.parse({
            provider: "youtube",
            status: "not_configured",
            missingEnv: cfg.missingEnv,
            message: cfg.message,
          });
        }
        const now = getNow();
        const synced = await syncYouTubePublic({
          env,
          business,
          channelRef: body.channelHandleOrUrl,
          contents,
          fetchImpl,
          now,
        });
        await store.upsertDailySnapshots(synced.daily);
        await store.upsertPostSnapshots(synced.posts);
        const saved = await store.upsertIntegration({
          id: newId("integration"),
          businessId,
          provider: "youtube",
          status: "public_only",
          mode: "public_api_key",
          accountId: synced.accountId,
          accountHandle: synced.accountHandle,
          accountName: synced.accountName,
          config: {},
          secrets: {},
          lastSyncAt: now.toISOString(),
        });
        const summary = toPublicIntegrationSummary(saved, {
          provider: "youtube",
          mode: "public_api_key",
          configuredOnServer: true,
          missingEnv: [],
          profileUrl: business.socialLinks?.youtube,
        });
        return ConnectIntegrationResponse.parse({
          provider: "youtube",
          status: "public_only",
          missingEnv: [],
          message: `Canal ${synced.accountHandle ?? synced.accountName ?? synced.accountId} sincronizado con estadísticas públicas.`,
          integration: summary,
        });
      }

      return ConnectIntegrationResponse.parse({
        provider,
        status: "disconnected",
        missingEnv: [],
        message: "Esta plataforma no dispone de conexión OAuth gratuita inmediata. Usa el enlace público o importa un CSV nativo.",
      });
    },

    async handleOAuthCallback(
      businessId: string,
      rawProvider: string,
      query: { code?: string; state?: string; error?: string },
    ): Promise<OAuthCallbackResult> {
      const provider = AnalyticsProviderId.parse(rawProvider);
      if (provider !== "meta" && provider !== "tiktok" && provider !== "instagram" && provider !== "facebook") {
        throw invalid("Proveedor OAuth no compatible.");
      }
      if (query.error) {
        throw new ApiFailure(400, "oauth_denied", "La autorización fue cancelada o rechazada por la plataforma.");
      }
      if (!query.code || !query.state) {
        throw invalid("Faltan los parámetros code o state del retorno OAuth.");
      }
      pruneStates(getNow().getTime());
      const pending = oauthStates.get(query.state);
      const canonical: "meta" | "tiktok" = provider === "tiktok" ? "tiktok" : "meta";
      if (!pending || pending.businessId !== businessId || pending.provider !== canonical) {
        throw new ApiFailure(400, "invalid_oauth_state", "El estado OAuth no es válido o ha caducado. Vuelve a iniciar la conexión.");
      }
      oauthStates.delete(query.state);

      const exchanged =
        canonical === "meta"
          ? await exchangeMetaCode({ env, code: query.code, redirectUri: pending.redirectUri, fetchImpl })
          : await exchangeTikTokCode({ env, code: query.code, redirectUri: pending.redirectUri, fetchImpl });

      const now = getNow().toISOString();
      const saved = await store.upsertIntegration({
        id: newId("integration"),
        businessId,
        provider: canonical,
        status: "connected",
        mode: "oauth",
        accountId: exchanged.accountId,
        accountHandle: exchanged.accountHandle,
        accountName: exchanged.accountName,
        config: {},
        secrets: exchanged.secrets as unknown as Record<string, unknown>,
        lastSyncAt: now,
      });

      const summary = toPublicIntegrationSummary(saved, {
        provider: canonical,
        mode: "oauth",
        configuredOnServer: true,
        missingEnv: [],
      });

      return OAuthCallbackResult.parse({
        provider: canonical,
        status: "connected",
        message: `Cuenta ${exchanged.accountHandle ?? exchanged.accountName ?? canonical} conectada correctamente.`,
        integration: summary,
      });
    },

    async disconnectIntegration(
      businessId: string,
      actor: Actor,
      rawProvider: string,
    ): Promise<IntegrationSummary> {
      const provider = AnalyticsProviderId.parse(rawProvider);
      await repo.run(async (tx) => {
        await requireScope(tx, actor, businessId);
        if (provider === "umami") {
          const row = await getRow(tx, actor, "business", businessId, true);
          if (row.data.website?.umami) {
            await compareAndPut(tx, "business", row, {
              ...row.data,
              website: {
                ...row.data.website,
                umami: { ...row.data.website.umami, enabled: false },
              },
              updatedAt: await tx.now(),
            });
          }
        }
      });
      await store.deleteIntegration(businessId, provider);
      if (provider === "instagram" || provider === "facebook") {
        await store.deleteIntegration(businessId, "meta");
      }
      return toPublicIntegrationSummary(undefined, {
        provider,
        mode: provider === "umami" ? "umami_cloud" : "none",
        configuredOnServer: true,
        missingEnv: [],
      });
    },

    async importCsv(
      businessId: string,
      actor: Actor,
      body: ImportCsvBody,
    ): Promise<ImportCsvResponse> {
      const { contents } = await loadBusinessAndContents(businessId, actor);
      const now = getNow();
      let parsed;
      try {
        parsed = parseNativeAnalyticsCsv({
          businessId,
          provider: body.provider,
          csv: body.csv,
          contents,
          now,
        });
      } catch (err) {
        throw invalid(err instanceof Error ? err.message : "No se pudo procesar el archivo CSV.");
      }

      await store.upsertDailySnapshots(parsed.daily);
      await store.upsertPostSnapshots(parsed.posts);

      const touchedProviders = new Set<ProviderId>(parsed.daily.map((d) => d.provider));
      for (const p of touchedProviders) {
        const existing = await store.getIntegration(businessId, p);
        if (!existing || existing.mode === "csv_import" || existing.status === "disconnected") {
          await store.upsertIntegration({
            id: existing?.id ?? newId("integration"),
            businessId,
            provider: p,
            status: "connected",
            mode: "csv_import",
            accountId: existing?.accountId,
            accountHandle: existing?.accountHandle,
            accountName: existing?.accountName,
            config: existing?.config ?? {},
            secrets: existing?.secrets ?? {},
            lastSyncAt: now.toISOString(),
          });
        }
      }

      return ImportCsvResponse.parse({
        provider: body.provider,
        importedDaily: parsed.daily.length,
        importedPosts: parsed.posts.length,
        matchedContentCount: parsed.matchedContentCount,
        warnings: parsed.warnings,
      });
    },

    async syncAnalytics(
      businessId: string,
      actor: Actor,
      requestedProviders?: ProviderId[],
    ): Promise<SyncAnalyticsResponse> {
      const { business, contents } = await loadBusinessAndContents(businessId, actor);
      const now = getNow();
      const stored = await store.listIntegrations(businessId);
      const byProvider = new Map(stored.map((item) => [item.provider, item]));
      const results: SyncAnalyticsResponse["results"] = [];
      const shouldSync = (p: ProviderId) => !requestedProviders?.length || requestedProviders.includes(p);

      // 1. YouTube public API key
      if (shouldSync("youtube") && youtubeConfigStatus(env).configured && (business.socialLinks?.youtube || byProvider.has("youtube"))) {
        try {
          const out = await syncYouTubePublic({
            env,
            business,
            channelRef: byProvider.get("youtube")?.accountId ?? business.socialLinks?.youtube,
            contents,
            fetchImpl,
            now,
          });
          await store.upsertDailySnapshots(out.daily);
          await store.upsertPostSnapshots(out.posts);
          await store.upsertIntegration({
            id: byProvider.get("youtube")?.id ?? newId("integration"),
            businessId,
            provider: "youtube",
            status: "public_only",
            mode: "public_api_key",
            accountId: out.accountId,
            accountHandle: out.accountHandle,
            accountName: out.accountName,
            config: {},
            secrets: {},
            lastSyncAt: now.toISOString(),
          });
          results.push({ provider: "youtube", status: "public_only", importedDaily: out.daily.length, importedPosts: out.posts.length });
        } catch (err) {
          results.push({
            provider: "youtube",
            status: "error",
            importedDaily: 0,
            importedPosts: 0,
            message: err instanceof Error ? err.message : "Error al sincronizar YouTube.",
          });
        }
      }

      // 2. Meta OAuth
      const metaInt = byProvider.get("meta");
      if ((shouldSync("meta") || shouldSync("instagram") || shouldSync("facebook")) && metaInt?.mode === "oauth" && metaInt.secrets.accessToken) {
        try {
          const out = await syncMetaInsights({ business, integration: metaInt, contents, fetchImpl, now });
          await store.upsertDailySnapshots(out.daily);
          await store.upsertPostSnapshots(out.posts);
          await store.upsertIntegration({
            ...metaInt,
            status: "connected",
            accountId: out.accountId,
            accountHandle: out.accountHandle,
            accountName: out.accountName,
            lastSyncAt: now.toISOString(),
            lastError: undefined,
          });
          results.push({ provider: "meta", status: "connected", importedDaily: out.daily.length, importedPosts: out.posts.length });
        } catch (err) {
          results.push({
            provider: "meta",
            status: "error",
            importedDaily: 0,
            importedPosts: 0,
            message: err instanceof Error ? err.message : "Error al sincronizar Meta.",
          });
        }
      }

      // 3. TikTok OAuth
      const ttInt = byProvider.get("tiktok");
      if (shouldSync("tiktok") && ttInt?.mode === "oauth" && ttInt.secrets.accessToken) {
        try {
          const out = await syncTikTokDisplay({ business, integration: ttInt, contents, fetchImpl, now });
          await store.upsertDailySnapshots(out.daily);
          await store.upsertPostSnapshots(out.posts);
          await store.upsertIntegration({
            ...ttInt,
            status: "connected",
            accountId: out.accountId,
            accountHandle: out.accountHandle,
            accountName: out.accountName,
            lastSyncAt: now.toISOString(),
            lastError: undefined,
          });
          results.push({ provider: "tiktok", status: "connected", importedDaily: out.daily.length, importedPosts: out.posts.length });
        } catch (err) {
          results.push({
            provider: "tiktok",
            status: "error",
            importedDaily: 0,
            importedPosts: 0,
            message: err instanceof Error ? err.message : "Error al sincronizar TikTok.",
          });
        }
      }

      return SyncAnalyticsResponse.parse({ syncedAt: now.toISOString(), results });
    },

    async getSocialAnalytics(businessId: string, actor: Actor, days: number): Promise<SocialAnalyticsResponse> {
      const { business } = await loadBusinessAndContents(businessId, actor);
      const [integrations, daily, posts] = await Promise.all([
        buildIntegrationSummaries(business),
        store.listDailySnapshots(businessId),
        store.listPostSnapshots(businessId),
      ]);
      return aggregateSocialAnalytics({
        business,
        days,
        integrations,
        daily,
        posts,
        now: getNow(),
      });
    },

    async saveUmamiConfig(
      businessId: string,
      actor: Actor,
      body: SaveUmamiConfigBody,
    ): Promise<SaveUmamiConfigResponse> {
      const { business } = await loadBusinessAndContents(businessId, actor);
      const existing = await store.getIntegration(businessId, "umami");
      const mode = body.mode;

      let apiBaseUrl =
        mode === "cloud"
          ? UMAMI_CLOUD_API_BASE
          : resolveUmamiApiBase("self_hosted", body.apiBaseUrl ?? (existing?.config.apiBaseUrl as string | undefined));

      if (mode === "self_hosted" && body.enabled && !apiBaseUrl) {
        throw invalid("Indica una URL válida para tu instancia autoalojada de Umami (https://…).");
      }

      let apiKey = body.apiKey ?? (typeof existing?.secrets.apiKey === "string" ? existing.secrets.apiKey : undefined);
      let token = body.token ?? (typeof existing?.secrets.token === "string" ? existing.secrets.token : undefined);

      // Exchange self-hosted username/password for a Bearer token on the server; password is never stored.
      if (mode === "self_hosted" && body.username && body.password && !body.token) {
        if (!apiBaseUrl) throw invalid("Indica la URL de tu instancia Umami antes de iniciar sesión.");
        try {
          const auth = await loginUmamiSelfHosted({
            apiBaseUrl,
            username: body.username,
            password: body.password,
            fetchImpl,
          });
          token = auth.token;
        } catch (err) {
          throw new ApiFailure(400, "umami_auth_failed", err instanceof Error ? err.message : "Error de autenticación en Umami.");
        }
      }

      let websiteId = body.websiteId ?? business.website?.umami?.websiteId ?? (existing?.config.websiteId as string | undefined);
      const domain =
        body.domain ??
        business.website?.umami?.domain ??
        business.website?.siteUrl ??
        business.socialLinks?.website ??
        business.contact.website;

      if (body.enabled && body.createWebsite && !websiteId) {
        if (!domain) {
          throw invalid("Indica el dominio del sitio para crearlo automáticamente en Umami.");
        }
        try {
          const created = await createUmamiWebsite({
            mode,
            apiBaseUrl,
            apiKey,
            token,
            name: business.name,
            domain,
            fetchImpl,
          });
          websiteId = created.websiteId;
        } catch (err) {
          throw new ApiFailure(400, "umami_create_failed", err instanceof Error ? err.message : "No se pudo crear el sitio en Umami.");
        }
      }

      if (body.enabled && !websiteId) {
        throw invalid("Introduce el Website ID (UUID) de Umami o activa la creación automática del sitio.");
      }

      const scriptUrl =
        body.scriptUrl ??
        defaultUmamiScriptUrl(mode, apiBaseUrl) ??
        business.website?.umami?.scriptUrl;

      const umamiPublic = UmamiWebsiteConfig.parse({
        enabled: body.enabled,
        mode,
        websiteId,
        scriptUrl,
        apiBaseUrl,
        domain: domain ? domain.replace(/^https?:\/\//i, "").replace(/\/.*$/, "") : undefined,
      });

      const secrets: Record<string, unknown> = {};
      if (apiKey) secrets.apiKey = apiKey;
      if (token) secrets.token = token;

      const savedIntegration = await store.upsertIntegration({
        id: existing?.id ?? newId("integration"),
        businessId,
        provider: "umami",
        status: umamiPublic.enabled ? "connected" : "disconnected",
        mode: mode === "cloud" ? "umami_cloud" : "umami_self_hosted",
        config: umamiPublic as unknown as Record<string, unknown>,
        secrets,
        lastSyncAt: getNow().toISOString(),
      });

      const buildJob = await repo.run(async (tx) => {
        const row = await getRow(tx, actor, "business", businessId, true);
        const nextWebsite = WebsiteSettings.parse({
          ...(row.data.website ?? {}),
          umami: umamiPublic,
        });
        await compareAndPut(tx, "business", row, {
          ...row.data,
          website: nextWebsite,
          updatedAt: await tx.now(),
        });
        if (body.rebuild) {
          return buildWebsite(tx, actor, businessId, { umami: umamiPublic });
        }
        return undefined;
      });

      const summary = toPublicIntegrationSummary(savedIntegration, {
        provider: "umami",
        mode: mode === "cloud" ? "umami_cloud" : "umami_self_hosted",
        configuredOnServer: true,
        missingEnv: [],
        profileUrl: business.socialLinks?.website ?? business.website?.siteUrl,
      });

      return SaveUmamiConfigResponse.parse({
        umami: umamiPublic,
        integration: summary,
        buildJob,
        message: umamiPublic.enabled
          ? body.rebuild
            ? "Umami activado y recompilación del sitio enviada a cola."
            : "Configuración de Umami guardada correctamente."
          : body.rebuild
            ? "Umami desactivado y recompilación enviada a cola sin script de seguimiento."
            : "Umami desactivado.",
      });
    },

    async getWebAnalytics(businessId: string, actor: Actor, days: number): Promise<WebAnalyticsResponse> {
      const { business } = await loadBusinessAndContents(businessId, actor);
      const now = getNow();
      const endMs = now.getTime();
      const startMs = endMs - days * 86_400_000;
      const period = { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), days };

      const stored = await store.getIntegration(businessId, "umami");
      const umamiWebsite = business.website?.umami;

      if (stored && stored.status === "connected") {
        const mode = stored.mode === "umami_self_hosted" ? "self_hosted" : "cloud";
        const websiteId =
          (typeof stored.config.websiteId === "string" ? stored.config.websiteId : undefined) ??
          umamiWebsite?.websiteId;
        const apiBaseUrl =
          (typeof stored.config.apiBaseUrl === "string" ? stored.config.apiBaseUrl : undefined) ??
          umamiWebsite?.apiBaseUrl;
        const scriptUrl =
          (typeof stored.config.scriptUrl === "string" ? stored.config.scriptUrl : undefined) ??
          umamiWebsite?.scriptUrl;
        const apiKey = typeof stored.secrets.apiKey === "string" ? stored.secrets.apiKey : undefined;
        const token = typeof stored.secrets.token === "string" ? stored.secrets.token : undefined;

        if (websiteId && (apiKey || token)) {
          return fetchUmamiWebAnalytics({
            businessId,
            config: { mode, websiteId, apiBaseUrl, scriptUrl, apiKey, token },
            days,
            now,
            fetchImpl,
          });
        }
      }

      const legacy = resolveLegacyEnvUmami(env, businessId);
      if (legacy) {
        return fetchUmamiWebAnalytics({
          businessId,
          config:
            legacy.mode === "cloud"
              ? { mode: "cloud", websiteId: legacy.websiteId, apiBaseUrl: legacy.apiBaseUrl, apiKey: legacy.token }
              : { mode: "self_hosted", websiteId: legacy.websiteId, apiBaseUrl: legacy.apiBaseUrl, token: legacy.token },
          days,
          now,
          fetchImpl,
        });
      }

      return WebAnalyticsResponse.parse({
        businessId,
        generatedAt: now.toISOString(),
        isExample: business.isExample,
        source: "Umami",
        period,
        status: "disconnected",
        mode: umamiWebsite?.mode,
        siteId: umamiWebsite?.websiteId,
        scriptUrl: umamiWebsite?.scriptUrl,
        timeseries: [],
        topPages: [],
        referrers: [],
        countries: [],
        devices: [],
      });
    },
  };
}

export type AnalyticsService = ReturnType<typeof createAnalyticsService>;
