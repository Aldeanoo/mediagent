import {
  AnalyticsProviderId,
  ImportCsvBody,
  ImportCsvResponse,
  IntegrationSummary,
  SaveUmamiConfigBody,
  SaveUmamiConfigResponse,
  SocialAnalyticsResponse,
  UmamiWebsiteConfig,
  WebAnalyticsFilters,
  WebAnalyticsResponse,
  WebsiteSettings,
  newId,
  type AnalyticsProviderId as ProviderId,
  type Business,
  type AnalyticsIngestBatch,
  type AnalyticsFileImportBody,
  type ContentItem,
} from "@mos/schemas";
import {
  MemoryAnalyticsStore,
  compareProfiles,
  ingestAnalytics,
  latestPosts,
  UMAMI_CLOUD_API_BASE,
  aggregateSocialAnalytics,
  createUmamiWebsite,
  defaultUmamiScriptUrl,
  fetchUmamiWebAnalytics,
  loginUmamiSelfHosted,
  normalizeSafeUmamiBaseUrl,
  parseNativeAnalyticsCsv,
  parseAnalyticsFiles,
  resolveUmamiApiBase,
  resolveUmamiDateRange,
  toPublicIntegrationSummary,
  type AnalyticsStore,
  type StoredIntegration,
} from "@mos/analytics";
import type { Actor } from "./auth.ts";
import { ApiFailure, invalid } from "./errors.ts";
import { compareAndPut, getRow, requireScope } from "./operations.ts";
import type { Repo } from "./repo.ts";
import { buildWebsite } from "./website.ts";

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
  storeForBusiness?: (businessId: string) => Promise<AnalyticsStore | undefined>;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export function createAnalyticsService(options: AnalyticsServiceOptions) {
  const { repo } = options;
  const fallbackStore = options.store ?? new MemoryAnalyticsStore();
  const storeFor = async (id: string) => await options.storeForBusiness?.(id) ?? fallbackStore;
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const getNow = options.now ?? (() => new Date());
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
    const store = await storeFor(business.id);
    const stored = await store.listIntegrations(business.id);
    const byProvider = new Map<ProviderId, StoredIntegration>(stored.map((item) => [item.provider, item]));
    const links = business.socialLinks ?? {};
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
      ...(["instagram", "facebook", "tiktok", "youtube"] as const).map((provider) =>
        toPublicIntegrationSummary(byProvider.get(provider)?.mode === "csv_import" ? byProvider.get(provider) : undefined, {
          provider, mode: "csv_import", configuredOnServer: true, missingEnv: [], profileUrl: links[provider],
        })),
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
    async ingest(business: Business, batch: AnalyticsIngestBatch) {
      return ingestAnalytics(await storeFor(business.id), business, batch);
    },
    async recentExtensionProfiles(businessId: string, now: string) {
      const store = await storeFor(businessId);
      const since = new Date(Date.parse(now) - 86_400_000).toISOString();
      const daily = await store.listDailySnapshots(businessId, since.slice(0, 10));
      return new Set(daily.flatMap(({ reading }) => reading?.source === "extension" && reading.status === "ok" && reading.collectedAt >= since
        ? [reading.profileUrl] : []));
    },
    async extensionSummary(businessId: string, now: string): Promise<{
      latestCollectedAt?: string;
      recentCount24h: number;
      totalReadings: number;
    }> {
      const store = await storeFor(businessId);
      const nowMs = Date.parse(now);
      const since24h = new Date(nowMs - 86_400_000).toISOString();
      const lookback = new Date(nowMs - 30 * 86_400_000).toISOString().slice(0, 10);
      const daily = await store.listDailySnapshots(businessId, lookback);
      const timestamps: string[] = [];
      let recentCount24h = 0;
      for (const snap of daily) {
        if (snap.source !== "extension" && snap.reading?.source !== "extension") continue;
        const stamp = snap.reading?.collectedAt ?? (snap.date ? `${snap.date}T00:00:00.000Z` : undefined);
        if (!stamp) continue;
        timestamps.push(stamp);
        if (stamp >= since24h) recentCount24h += 1;
      }
      timestamps.sort();
      return {
        latestCollectedAt: timestamps.at(-1),
        recentCount24h,
        totalReadings: timestamps.length,
      };
    },
    async listIntegrations(businessId: string, actor: Actor): Promise<IntegrationSummary[]> {
      const { business } = await loadBusinessAndContents(businessId, actor);
      return buildIntegrationSummaries(business);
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
      const store = await storeFor(businessId);
      await store.deleteIntegration(businessId, provider);
        return toPublicIntegrationSummary(undefined, {
        provider,
        mode: provider === "umami" ? "umami_cloud" : "none",
        configuredOnServer: true,
        missingEnv: [],
      });
    },

    async importFiles(businessId: string, actor: Actor, body: AnalyticsFileImportBody) {
      const { contents } = await loadBusinessAndContents(businessId, actor);
      const store = await storeFor(businessId);
      const parsed = await parseAnalyticsFiles(businessId, body, contents, getNow()).catch((error: unknown) => {
        throw invalid(error instanceof Error ? error.message : "No se pudieron leer los archivos.");
      });
      const saved = body.confirm && Boolean(parsed.daily.length || parsed.posts.length);
      if (saved) {
        await store.upsertPostSnapshots(parsed.posts);
        await store.upsertDailySnapshots(parsed.daily);
      }
      return { files: parsed.files, saved };
    },

    async importCsv(
      businessId: string,
      actor: Actor,
      body: ImportCsvBody,
    ): Promise<ImportCsvResponse> {
      const { contents } = await loadBusinessAndContents(businessId, actor);
      const store = await storeFor(businessId);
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

    async getSocialAnalytics(businessId: string, actor: Actor, days: number): Promise<SocialAnalyticsResponse> {
      const { business } = await loadBusinessAndContents(businessId, actor);
      const store = await storeFor(businessId);
      const [integrations, daily, posts] = await Promise.all([
        buildIntegrationSummaries(business),
        store.listDailySnapshots(businessId),
        store.listPostSnapshots(businessId),
      ]);
      const readings = daily.flatMap(({ reading }) => reading ? [reading] : [])
        .sort((a, b) => b.collectedAt.localeCompare(a.collectedAt));
      const aggregate = aggregateSocialAnalytics({
        business,
        days,
        integrations,
        daily: daily.filter(({ reading }) => !reading || reading.isOwn),
        posts: latestPosts(posts.filter((post) => post.isOwn !== false)),
        now: getNow(),
      });
      return { ...aggregate, readings: readings.slice(0, 100), comparison: compareProfiles(business, readings, posts, aggregate.period.start, days) };
    },

    async saveUmamiConfig(
      businessId: string,
      actor: Actor,
      body: SaveUmamiConfigBody,
    ): Promise<SaveUmamiConfigResponse> {
      const { business } = await loadBusinessAndContents(businessId, actor);
      const store = await storeFor(businessId);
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

    async getWebAnalytics(
      businessId: string,
      actor: Actor,
      queryOrDays: number | WebAnalyticsFilters,
    ): Promise<WebAnalyticsResponse> {
      const { business } = await loadBusinessAndContents(businessId, actor);
      const now = getNow();
      const query = typeof queryOrDays === "number" ? undefined : queryOrDays;
      const days = typeof queryOrDays === "number" ? queryOrDays : undefined;
      const { period, unit } = resolveUmamiDateRange({ days, query }, now);
      const compareEnabled = query?.compare !== "none";

      const store = await storeFor(businessId);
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
            query,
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
          query,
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
        unit,
        compareEnabled,
        appliedFilters: query,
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
