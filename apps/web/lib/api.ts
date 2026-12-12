import {
  API_ROUTES,
  AnalyticsDailySnapshot,
  AnalyticsPostSnapshot,
  AnalyticsFileImportResult,
  type AnalyticsFileImportBody,
  ApiError,
  LinkStartResponse,
  MediaAsset,
  SignedUrl,
  UploadTicket,
  type AnalyticsProviderId,
  type AnalyticsReport,
  type Brand,
  type BuildWebsiteBody,
  type Business,
  type BusinessBundle,
  type Calendar,
  type Campaign,
  type ComputeCapabilities,
  type ContentItem,
  type CreatePieceRequest,
  type CreateCampaignBody,
  type ConfirmManualPreparationBody,
  type CreateBusinessBody,
  type CreateJobBody,
  type Device,
  type ExtensionStatusResponse,
  type FeedbackBody,
  type ImportCsvBody,
  type ImportCsvResponse,
  type IntegrationSummary,
  type Job,
  type JobHandle,
  type LatestWebsiteBuild,
  type ManualPreparationReceipt,
  type Notification,
  type Preferences,
  type RequestRuleAttachmentUploadBody,
  type RenderStyle,
  type Revision,
  ReviseContentBody,
  type ReviseContentResult,
  type RuleAttachment,
  type RuleAttachmentKind,
  type SearchResponse,
  type SaveUmamiConfigBody,
  type SaveUmamiConfigResponse,
  type SocialAnalyticsResponse,
  type UseRevisionResult,
  type UploadVersionResult,
  type RequestVersionUploadBody,
  type StyleReferenceMedia,
  type StyleRule,
  type SystemStatusResponse,
  type UpdateBusinessBody,
  type UpdateRuleAttachmentBody,
  type UploadRequestBody,
  type WebAnalyticsFilters,
  type WebAnalyticsResponse,
} from "@mos/schemas";
import { z } from "zod";
import { getApiBaseUrl, isMockMode } from "./env.ts";
import { HttpUrl } from "./signed-media.ts";
import { mockStore } from "./mock-store.ts";
import { ApiClientError } from "./api-error.ts";

export { ApiClientError };
import { getBrowserAccessToken } from "./supabase/client.ts";

export type SignedUrlResult = z.infer<typeof SignedUrl>;
export type UploadTicketResult = z.infer<typeof UploadTicket>;
export type LinkStartResult = z.infer<typeof LinkStartResponse>;

const routes = API_ROUTES;
const remoteMediaSchema = SignedUrl.refine(
  (media) => media.location === "local" || HttpUrl.safeParse(media.url).success
);
const remoteReferenceMediaSchema = z.object({
  video: remoteMediaSchema,
  contactSheet: remoteMediaSchema.optional(),
  keyframes: z.array(z.object({
    path: z.string().min(1).max(300),
    media: remoteMediaSchema,
  })).max(330).default([]),
});

function requireVersion(expected: number | undefined, current: number) {
  if (expected !== undefined && expected !== current) {
    throw new ApiClientError(409, "version_conflict", "Los datos cambiaron. Carga la versión actual.");
  }
}

const expectedVersion = z.number().int().nonnegative();
const versionedBrandPatch = API_ROUTES.updateBrand.body.extend({ expectedVersion });
const versionedPreferences = API_ROUTES.updatePreferences.body.extend({ expectedVersion: expectedVersion.optional() });
const versionedAddRule = API_ROUTES.addRule.body.extend({ expectedVersion: expectedVersion.optional() });
const versionedRuleToggle = API_ROUTES.setRuleActive.body.extend({ expectedVersion: expectedVersion.optional() });

export type RouteKey = keyof typeof routes;

export function buildRoutePath(
  routeKey: RouteKey,
  params?: Record<string, string>,
  query?: Record<string, string | undefined>
): string {
  let path: string = routes[routeKey].path;
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      path = path.replace(`:${key}`, encodeURIComponent(value));
    }
  }
  if (query) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== "") {
        search.set(key, value);
      }
    }
    const qs = search.toString();
    if (qs) path = `${path}?${qs}`;
  }
  return path;
}

export interface ApiClientOptions {
  baseUrl?: string;
  mockMode?: boolean;
  getAccessToken?: () => Promise<string | null> | string | null;
  fetchImpl?: typeof fetch;
}

export type CreateBusinessInput = z.input<typeof CreateBusinessBody>;
export type UpdateBusinessInput = z.input<typeof UpdateBusinessBody>;
export type UpdateBrandInput = z.input<typeof versionedBrandPatch>;
export type AddRuleInput = z.input<typeof versionedAddRule>;
export type FeedbackInput = z.input<typeof FeedbackBody>;
export type UploadRequestInput = z.input<typeof UploadRequestBody>;
export type CreateJobInput = z.input<typeof CreateJobBody>;

export function createApiClient(options: ApiClientOptions = {}) {
  const resolveBaseUrl = () => (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, "");
  const resolveMockMode = () => options.mockMode ?? isMockMode();
  const resolveFetch = () => options.fetchImpl ?? fetch;

  async function request<T>(
    routeKey: RouteKey,
    opts: {
      params?: Record<string, string>;
      query?: Record<string, string | undefined>;
      body?: unknown;
      resSchema?: z.ZodType<T>;
      bodySchema?: z.ZodType<unknown>;
      idempotencyKey?: string;
    } = {}
  ): Promise<T> {
    const route = routes[routeKey];
    const url = `${resolveBaseUrl()}${buildRoutePath(routeKey, opts.params, opts.query)}`;

    let payload = opts.body;
    if (opts.bodySchema && payload !== undefined) {
      const validation = opts.bodySchema.safeParse(payload);
      if (!validation.success) {
        throw new ApiClientError(400, "invalid_input", "Revisa los datos introducidos antes de continuar.");
      }
      payload = validation.data;
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (opts.idempotencyKey) {
      headers["Idempotency-Key"] = opts.idempotencyKey;
    }

    const token = options.getAccessToken
      ? await options.getAccessToken()
      : await getBrowserAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let response: Response;
    try {
      response = await resolveFetch()(url, {
        method: route.method,
        cache: "no-store",
        headers,
        body: payload !== undefined ? JSON.stringify(payload) : undefined,
      });
    } catch (err) {
      throw new ApiClientError(
        0,
        "network_error",
        `No se pudo conectar con la API en ${resolveBaseUrl()}. Comprueba que el servidor de la API esté en marcha.`,
        err
      );
    }

    const rawText = await response.text();
    let json: unknown = undefined;
    if (rawText) {
      try {
        json = JSON.parse(rawText);
      } catch {
        // A proxy may return HTML instead of the API error contract.
      }
    }

    if (!response.ok) {
      const parsedError = ApiError.safeParse(json);
      if (parsedError.success) {
        throw new ApiClientError(
          response.status,
          parsedError.data.error.code,
          parsedError.data.error.message,
          parsedError.data.error.details
        );
      }
      throw new ApiClientError(
        response.status,
        "http_error",
        `Error ${response.status} al consultar ${route.path}`,
        json
      );
    }

    if (opts.resSchema) {
      const validation = opts.resSchema.safeParse(json);
      if (!validation.success) {
        throw new ApiClientError(502, "invalid_response", "La API devolvió una respuesta inesperada.");
      }
      return validation.data;
    }
    return json as T;
  }

  type StyleBody<K extends keyof typeof routes> = (typeof routes)[K] extends { body: infer S extends z.ZodType } ? z.input<S> : never;

  return {
    async createStyleReferenceLink(businessId: string, body: StyleBody<"createStyleReferenceLink">) {
      if (resolveMockMode()) return mockStore.createStyleReferenceLink(businessId, routes.createStyleReferenceLink.body.parse(body));
      return request("createStyleReferenceLink", { params: { businessId }, body,
        bodySchema: routes.createStyleReferenceLink.body, resSchema: routes.createStyleReferenceLink.res });
    },
    async requestStyleReferenceUpload(businessId: string, body: StyleBody<"requestStyleReferenceUpload">) {
      if (resolveMockMode()) return mockStore.requestStyleReferenceUpload(businessId, routes.requestStyleReferenceUpload.body.parse(body));
      return request("requestStyleReferenceUpload", { params: { businessId }, body,
        bodySchema: routes.requestStyleReferenceUpload.body, resSchema: routes.requestStyleReferenceUpload.res });
    },
    async completeStyleReferenceUpload(businessId: string, body: StyleBody<"completeStyleReferenceUpload">) {
      if (resolveMockMode()) return mockStore.completeStyleReferenceUpload(businessId, routes.completeStyleReferenceUpload.body.parse(body));
      return request("completeStyleReferenceUpload", { params: { businessId }, body,
        bodySchema: routes.completeStyleReferenceUpload.body, resSchema: routes.completeStyleReferenceUpload.res });
    },
    async listStyleReferences(businessId: string) {
      if (resolveMockMode()) return mockStore.listStyleReferences(businessId);
      return request("listStyleReferences", { params: { businessId }, resSchema: routes.listStyleReferences.res });
    },
    async getStyleReference(businessId: string, referenceId: string) {
      if (resolveMockMode()) return mockStore.getStyleReference(businessId, referenceId);
      return request("getStyleReference", { params: { businessId, referenceId }, resSchema: routes.getStyleReference.res });
    },
    async recordStyleAnalysis(businessId: string, referenceId: string, body: StyleBody<"recordStyleAnalysis">) {
      if (resolveMockMode()) {
        const current = mockStore.getStyleReference(businessId, referenceId);
        requireVersion(body.expectedVersion, current.version);
        return mockStore.recordStyleAnalysis(businessId, referenceId, routes.recordStyleAnalysis.body.parse(body));
      }
      return request("recordStyleAnalysis", { params: { businessId, referenceId }, body,
        bodySchema: routes.recordStyleAnalysis.body, resSchema: routes.recordStyleAnalysis.res });
    },
    async updateStyleReference(businessId: string, referenceId: string, body: StyleBody<"updateStyleReference">) {
      if (resolveMockMode()) {
        const current = mockStore.getStyleReference(businessId, referenceId);
        requireVersion(body.expectedVersion, current.version);
        return mockStore.updateStyleReference(businessId, referenceId, routes.updateStyleReference.body.parse(body));
      }
      return request("updateStyleReference", { params: { businessId, referenceId }, body,
        bodySchema: routes.updateStyleReference.body, resSchema: routes.updateStyleReference.res });
    },
    async deleteStyleReference(businessId: string, referenceId: string) {
      if (resolveMockMode()) return mockStore.deleteStyleReference(businessId, referenceId);
      return request("deleteStyleReference", { params: { businessId, referenceId }, resSchema: routes.deleteStyleReference.res });
    },
    async listBusinessStyles(businessId: string) {
      if (resolveMockMode()) return mockStore.listBusinessStyles(businessId);
      return request("listBusinessStyles", { params: { businessId }, resSchema: routes.listBusinessStyles.res });
    },
    async getBusinessStyle(businessId: string, styleId: string) {
      if (resolveMockMode()) return mockStore.getBusinessStyle(businessId, styleId);
      return request("getBusinessStyle", { params: { businessId, styleId }, resSchema: routes.getBusinessStyle.res });
    },
    async saveBusinessStyle(businessId: string, body: StyleBody<"saveBusinessStyle">) {
      if (resolveMockMode()) return mockStore.saveBusinessStyle(businessId, routes.saveBusinessStyle.body.parse(body));
      return request("saveBusinessStyle", { params: { businessId }, body,
        bodySchema: routes.saveBusinessStyle.body, resSchema: routes.saveBusinessStyle.res });
    },
    async updateBusinessStyle(businessId: string, styleId: string, body: StyleBody<"updateBusinessStyle">) {
      if (resolveMockMode()) {
        const current = mockStore.getBusinessStyle(businessId, styleId);
        requireVersion(body.expectedVersion, current.version);
        return mockStore.updateBusinessStyle(businessId, styleId, routes.updateBusinessStyle.body.parse(body));
      }
      return request("updateBusinessStyle", { params: { businessId, styleId }, body,
        bodySchema: routes.updateBusinessStyle.body, resSchema: routes.updateBusinessStyle.res });
    },
    async deleteBusinessStyle(businessId: string, styleId: string) {
      if (resolveMockMode()) return mockStore.deleteBusinessStyle(businessId, styleId);
      return request("deleteBusinessStyle", { params: { businessId, styleId }, resSchema: routes.deleteBusinessStyle.res });
    },
    async attachStyleToContent(businessId: string, contentId: string, body: StyleBody<"attachStyleToContent">) {
      if (resolveMockMode()) return mockStore.attachStyleToContent(businessId, contentId, body);
      return request("attachStyleToContent", { params: { businessId, contentId }, body,
        bodySchema: routes.attachStyleToContent.body, resSchema: routes.attachStyleToContent.res });
    },
    async styleReferenceMedia(businessId: string, referenceId: string): Promise<StyleReferenceMedia> {
      if (resolveMockMode()) return mockStore.styleReferenceMedia(businessId, referenceId);
      return request("styleReferenceMedia", {
        params: { businessId, referenceId },
        resSchema: remoteReferenceMediaSchema,
      });
    },
    async styleReferenceVideoUrl(businessId: string, referenceId: string): Promise<SignedUrlResult> {
      const media = await this.styleReferenceMedia(businessId, referenceId);
      return media.video;
    },

    get isMock(): boolean {
      return resolveMockMode();
    },

    async getAuthHeaders(): Promise<Record<string, string>> {
      if (resolveMockMode()) return {};
      const token = options.getAccessToken
        ? await options.getAccessToken()
        : await getBrowserAccessToken();
      return token ? { Authorization: `Bearer ${token}` } : {};
    },

    async health(): Promise<{ ok: boolean }> {
      if (resolveMockMode()) return { ok: true };
      return request<{ ok: boolean }>("health");
    },

    async systemStatus(): Promise<SystemStatusResponse> {
      if (resolveMockMode()) return mockStore.systemStatus();
      return request("systemStatus", { resSchema: API_ROUTES.systemStatus.res });
    },

    async chatStatus(): Promise<{ available: boolean; label: string; maxInputChars: number }> {
      if (resolveMockMode()) return { available: true, label: "MiniMax M4", maxInputChars: 4000 };
      const url = `${resolveBaseUrl()}/v1/chat/status`;
      let response: Response;
      try {
        response = await resolveFetch()(url, { cache: "no-store", headers: { Accept: "application/json" } });
      } catch (err) {
        throw new ApiClientError(0, "network_error", `No se pudo consultar MiniMax en ${resolveBaseUrl()}.`, err);
      }
      if (!response.ok) {
        throw new ApiClientError(response.status, "http_error", `Error ${response.status} al consultar MiniMax.`);
      }
      const parsed = z.object({
        available: z.boolean(),
        label: z.string(),
        maxInputChars: z.number().int().positive(),
      }).safeParse(await response.json().catch(() => undefined));
      if (!parsed.success) {
        throw new ApiClientError(502, "invalid_response", "Respuesta inesperada del estado de MiniMax.");
      }
      return parsed.data;
    },

    async listBusinesses(): Promise<Business[]> {
      if (resolveMockMode()) return mockStore.listBusinesses();
      return request("listBusinesses", { resSchema: API_ROUTES.listBusinesses.res });
    },

    async createBusiness(body: CreateBusinessInput): Promise<BusinessBundle> {
      if (resolveMockMode()) return mockStore.createBusiness(body);
      return request("createBusiness", {
        body,
        bodySchema: API_ROUTES.createBusiness.body,
        resSchema: API_ROUTES.createBusiness.res,
      });
    },

    async getBusiness(businessId: string): Promise<BusinessBundle> {
      if (resolveMockMode()) return mockStore.getBusiness(businessId);
      return request("getBusiness", {
        params: { businessId },
        resSchema: API_ROUTES.getBusiness.res,
      });
    },

    async searchBusiness(businessId: string, q: string, limit = 30): Promise<SearchResponse> {
      if (resolveMockMode()) return mockStore.searchBusiness(businessId, q, limit);
      return request("searchBusiness", {
        params: { businessId },
        query: { q, limit: String(limit) },
        resSchema: API_ROUTES.searchBusiness.res,
      });
    },

    async latestWebsiteBuild(businessId: string): Promise<LatestWebsiteBuild> {
      if (resolveMockMode()) return mockStore.latestWebsiteBuild(businessId);
      return request("latestWebsiteBuild", {
        params: { businessId },
        resSchema: API_ROUTES.latestWebsiteBuild.res,
      });
    },

    async computeCapabilities(businessId: string): Promise<ComputeCapabilities> {
      if (resolveMockMode()) {
        return {
          local: { available: false },
          modal: { available: false, types: [] },
          colab: { available: false, types: [] },
        };
      }
      return request("computeCapabilities", { params: { businessId }, resSchema: API_ROUTES.computeCapabilities.res });
    },

    async websiteZipUrl(businessId: string, jobId: string): Promise<SignedUrlResult> {
      if (resolveMockMode()) return { location: "local" };
      return request("websiteZipUrl", {
        params: { businessId, jobId },
        resSchema: remoteMediaSchema,
      });
    },

    async analyticsReport(businessId: string, days: string): Promise<AnalyticsReport> {
      if (resolveMockMode()) return mockStore.analyticsReport(businessId, Number(days) || 30);
      return request("analyticsReport", { params: { businessId }, query: { days }, resSchema: API_ROUTES.analyticsReport.res });
    },

    async socialAnalytics(businessId: string, days: string): Promise<SocialAnalyticsResponse> {
      if (resolveMockMode()) return mockStore.socialAnalytics(businessId, Number(days) || 30);
      return request("socialAnalytics", { params: { businessId }, query: { days }, resSchema: API_ROUTES.socialAnalytics.res });
    },

    async webAnalytics(businessId: string, daysOrQuery: string | WebAnalyticsFilters): Promise<WebAnalyticsResponse> {
      if (typeof daysOrQuery === "string") {
        if (resolveMockMode()) return mockStore.webAnalytics(businessId, Number(daysOrQuery) || 30);
        return request("webAnalytics", { params: { businessId }, query: { days: daysOrQuery }, resSchema: API_ROUTES.webAnalytics.res });
      }
      if (resolveMockMode()) return mockStore.webAnalytics(businessId, daysOrQuery);
      const query: Record<string, string | undefined> = {};
      for (const [key, val] of Object.entries(daysOrQuery)) {
        if (typeof val === "string" && val.trim()) query[key] = val.trim();
      }
      return request("webAnalytics", { params: { businessId }, query, resSchema: API_ROUTES.webAnalytics.res });
    },

    async listIntegrations(businessId: string): Promise<IntegrationSummary[]> {
      if (resolveMockMode()) return mockStore.listIntegrations(businessId);
      return request("listIntegrations", { params: { businessId }, resSchema: API_ROUTES.listIntegrations.res });
    },

    async disconnectIntegration(
      businessId: string,
      provider: AnalyticsProviderId,
    ): Promise<IntegrationSummary> {
      if (resolveMockMode()) return mockStore.disconnectIntegration(businessId, provider);
      return request("disconnectIntegration", {
        params: { businessId, provider },
        resSchema: API_ROUTES.disconnectIntegration.res,
      });
    },

    async importAnalyticsFiles(businessId: string, body: AnalyticsFileImportBody): Promise<AnalyticsFileImportResult> {
      if (resolveMockMode()) {
        const response = await fetch("/api/demo/analytics-import?businessId=" + encodeURIComponent(businessId), {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error("No se pudieron leer los archivos de ejemplo.");
        const parsed = AnalyticsFileImportResult.omit({ saved: true }).extend({
          daily: z.array(AnalyticsDailySnapshot), posts: z.array(AnalyticsPostSnapshot),
        }).parse(await response.json());
        const saved = body.confirm && Boolean(parsed.daily.length || parsed.posts.length);
        if (saved) mockStore.saveAnalyticsFiles(businessId, parsed.daily, parsed.posts);
        return { files: parsed.files, saved };
      }
      return request("importAnalyticsFiles", {
        params: { businessId }, body,
        bodySchema: API_ROUTES.importAnalyticsFiles.body, resSchema: API_ROUTES.importAnalyticsFiles.res,
      });
    },

    async refreshPublicAnalytics(businessId: string): Promise<z.infer<typeof API_ROUTES.refreshPublicAnalytics.res>> {
      if (resolveMockMode()) return { message: "Ejemplo · El respaldo se ejecuta en un espacio con trabajador local." };
      return request("refreshPublicAnalytics", { params: { businessId }, resSchema: API_ROUTES.refreshPublicAnalytics.res });
    },

    async extensionLinkStart(businessId: string): Promise<LinkStartResult> {
      if (resolveMockMode()) return mockStore.linkStart(businessId);
      return request("extensionLinkStart", { params: { businessId }, resSchema: API_ROUTES.extensionLinkStart.res });
    },

    async extensionStatus(businessId?: string): Promise<ExtensionStatusResponse> {
      if (resolveMockMode()) return mockStore.extensionStatus(businessId);
      return request("extensionStatus", {
        query: { businessId },
        resSchema: API_ROUTES.extensionStatus.res,
      });
    },

    async importAnalyticsCsv(
      businessId: string,
      body: ImportCsvBody,
    ): Promise<ImportCsvResponse> {
      if (resolveMockMode()) return mockStore.importAnalyticsCsv(businessId, body);
      return request("importAnalyticsCsv", {
        params: { businessId },
        body,
        bodySchema: API_ROUTES.importAnalyticsCsv.body,
        resSchema: API_ROUTES.importAnalyticsCsv.res,
      });
    },

    async saveUmamiConfig(
      businessId: string,
      body: SaveUmamiConfigBody,
    ): Promise<SaveUmamiConfigResponse> {
      if (resolveMockMode()) return mockStore.saveUmamiConfig(businessId, body);
      return request("saveUmamiConfig", {
        params: { businessId },
        body,
        bodySchema: API_ROUTES.saveUmamiConfig.body,
        resSchema: API_ROUTES.saveUmamiConfig.res,
      });
    },

    async confirmManualPreparation(businessId: string, body: ConfirmManualPreparationBody): Promise<ManualPreparationReceipt> {
      if (resolveMockMode()) throw new ApiClientError(503, "demo_only", "Conecta la API para confirmar una preparación manual.");
      return request("confirmManualPreparation", {
        params: { businessId }, body,
        bodySchema: API_ROUTES.confirmManualPreparation.body, resSchema: API_ROUTES.confirmManualPreparation.res,
      });
    },

    async buildWebsite(businessId: string, body: BuildWebsiteBody, idempotencyKey: string): Promise<JobHandle> {
      if (resolveMockMode()) {
        throw new ApiClientError(503, "demo_only", "Conecta la API para generar el sitio web.");
      }
      return request("buildWebsite", {
        params: { businessId },
        body,
        idempotencyKey,
        bodySchema: API_ROUTES.buildWebsite.body,
        resSchema: API_ROUTES.buildWebsite.res,
      });
    },

    async updateBusiness(businessId: string, body: UpdateBusinessInput): Promise<Business> {
      if (resolveMockMode()) {
        requireVersion(body.expectedVersion, mockStore.getBusiness(businessId).business.version);
        return mockStore.updateBusiness(businessId, body);
      }
      return request("updateBusiness", {
        params: { businessId },
        body,
        bodySchema: API_ROUTES.updateBusiness.body,
        resSchema: API_ROUTES.updateBusiness.res,
      });
    },

    async updateBrand(businessId: string, body: UpdateBrandInput): Promise<Brand> {
      if (resolveMockMode()) {
        requireVersion(body.expectedVersion, mockStore.getBusiness(businessId).brand.version);
        return mockStore.updateBrand(businessId, body);
      }
      return request("updateBrand", {
        params: { businessId },
        body,
        bodySchema: versionedBrandPatch,
        resSchema: API_ROUTES.updateBrand.res,
      });
    },

    /** A full PUT: send the whole object (merge from the bundle) and the version it was read at. */
    async updatePreferences(businessId: string, preferences: Preferences, expectedVersion?: number): Promise<Preferences> {
      if (resolveMockMode()) {
        requireVersion(expectedVersion, mockStore.getBusiness(businessId).preferences.version);
        return mockStore.updatePreferences(businessId, preferences);
      }
      return request("updatePreferences", {
        params: { businessId },
        body: expectedVersion === undefined ? preferences : { ...preferences, expectedVersion },
        bodySchema: versionedPreferences,
        resSchema: API_ROUTES.updatePreferences.res,
      });
    },

    async addRule(businessId: string, body: AddRuleInput): Promise<StyleRule> {
      if (resolveMockMode()) {
        requireVersion(body.expectedVersion, mockStore.getBusiness(businessId).preferences.version);
        return mockStore.addRule(businessId, body);
      }
      return request("addRule", {
        params: { businessId },
        body,
        bodySchema: versionedAddRule,
        resSchema: API_ROUTES.addRule.res,
      });
    },

    async setRuleActive(businessId: string, ruleId: string, active: boolean, version?: number): Promise<StyleRule> {
      if (resolveMockMode()) {
        requireVersion(version, mockStore.getBusiness(businessId).preferences.version);
        return mockStore.setRuleActive(businessId, ruleId, active);
      }
      return request("setRuleActive", {
        params: { businessId, ruleId },
        body: { active, expectedVersion: version },
        bodySchema: versionedRuleToggle,
        resSchema: API_ROUTES.setRuleActive.res,
      });
    },

    async requestRuleAttachmentUpload(
      businessId: string,
      ruleId: string,
      body: RequestRuleAttachmentUploadBody
    ): Promise<UploadTicketResult> {
      return request("requestRuleAttachmentUpload", {
        params: { businessId, ruleId },
        body,
        bodySchema: API_ROUTES.requestRuleAttachmentUpload.body,
        resSchema: UploadTicket.extend({ uploadUrl: HttpUrl }),
      });
    },

    async completeRuleAttachmentUpload(
      businessId: string,
      ruleId: string,
      body: { objectKey: string; kind?: RuleAttachmentKind; caption?: string; width?: number; height?: number }
    ): Promise<RuleAttachment> {
      return request("completeRuleAttachmentUpload", {
        params: { businessId, ruleId },
        body,
        bodySchema: API_ROUTES.completeRuleAttachmentUpload.body,
        resSchema: API_ROUTES.completeRuleAttachmentUpload.res,
      });
    },

    async addMockRuleAttachment(
      businessId: string,
      ruleId: string,
      input: {
        kind: RuleAttachmentKind;
        caption?: string;
        mime: RuleAttachment["mime"];
        width?: number;
        height?: number;
        sizeBytes?: number;
        previewUrl: string;
      }
    ): Promise<RuleAttachment> {
      return mockStore.addRuleAttachment(businessId, ruleId, input);
    },

    async updateRuleAttachment(
      businessId: string,
      ruleId: string,
      attachmentId: string,
      body: UpdateRuleAttachmentBody
    ): Promise<RuleAttachment> {
      if (resolveMockMode()) {
        requireVersion(body.expectedVersion, mockStore.getBusiness(businessId).preferences.version);
        return mockStore.updateRuleAttachment(businessId, ruleId, attachmentId, body);
      }
      return request("updateRuleAttachment", {
        params: { businessId, ruleId, attachmentId },
        body,
        bodySchema: API_ROUTES.updateRuleAttachment.body,
        resSchema: API_ROUTES.updateRuleAttachment.res,
      });
    },

    async deleteRuleAttachment(
      businessId: string,
      ruleId: string,
      attachmentId: string,
      expectedVersion?: number
    ): Promise<StyleRule> {
      if (resolveMockMode()) {
        requireVersion(expectedVersion, mockStore.getBusiness(businessId).preferences.version);
        return mockStore.deleteRuleAttachment(businessId, ruleId, attachmentId);
      }
      return request("deleteRuleAttachment", {
        params: { businessId, ruleId, attachmentId },
        query: expectedVersion !== undefined ? { expectedVersion: String(expectedVersion) } : undefined,
        resSchema: API_ROUTES.deleteRuleAttachment.res,
      });
    },

    async ruleAttachmentUrl(
      businessId: string,
      ruleId: string,
      attachmentId: string
    ): Promise<SignedUrlResult | { location: "data"; url: string }> {
      if (resolveMockMode()) {
        const mapped = mockStore.ruleAttachmentUrl(businessId, ruleId, attachmentId);
        if (!mapped) return { location: "local" };
        if (mapped.startsWith("data:")) return { location: "data", url: mapped };
        const absoluteUrl =
          mapped.startsWith("http://") || mapped.startsWith("https://")
            ? mapped
            : typeof window !== "undefined"
              ? `${window.location.origin}${mapped}`
              : `http://localhost:3000${mapped}`;
        return {
          location: "remote",
          url: absoluteUrl,
          expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
        };
      }
      return request("ruleAttachmentUrl", {
        params: { businessId, ruleId, attachmentId },
        resSchema: remoteMediaSchema,
      });
    },

    async listAssets(businessId: string): Promise<MediaAsset[]> {
      if (resolveMockMode()) return mockStore.listAssets(businessId);
      return request("listAssets", {
        params: { businessId },
        resSchema: API_ROUTES.listAssets.res,
      });
    },

    async requestUpload(businessId: string, body: UploadRequestInput): Promise<UploadTicketResult> {
      if (resolveMockMode()) return mockStore.requestUpload(businessId, body);
      return request("requestUpload", {
        params: { businessId },
        body,
        bodySchema: API_ROUTES.requestUpload.body,
        resSchema: UploadTicket.extend({ uploadUrl: HttpUrl }),
      });
    },

    async completeAssetUpload(businessId: string, objectKey: string): Promise<MediaAsset> {
      if (resolveMockMode()) throw new ApiClientError(503, "demo_only", "Conecta la API real para subir material.");
      const asset = await request("completeAssetUpload", {
        params: { businessId },
        body: { objectKey },
        bodySchema: routes.completeAssetUpload.body,
        resSchema: routes.completeAssetUpload.res,
      });
      if (asset.businessId !== businessId || asset.objectKey !== objectKey) {
        throw new ApiClientError(502, "invalid_response", "La API no confirmó el registro del archivo subido.");
      }
      return asset;
    },

    demoIntakeUpload(businessId: string, file: File) {
      return mockStore.addIntakeFile(businessId, file);
    },

    async previewPath(businessId: string, body: z.input<typeof routes.previewPath.body>) {
      if (resolveMockMode()) return mockStore.previewIntakePath(businessId, routes.previewPath.body.parse(body));
      return request("previewPath", { params: { businessId }, body, bodySchema: routes.previewPath.body, resSchema: routes.previewPath.res });
    },

    async importPath(businessId: string, body: z.input<typeof routes.importPath.body>) {
      if (resolveMockMode()) return mockStore.importIntakePath(businessId, body.previewJobId);
      return request("importPath", { params: { businessId }, body, bodySchema: routes.importPath.body, resSchema: routes.importPath.res });
    },

    async saveBrowserBatch(businessId: string, body: z.input<typeof routes.saveBrowserBatch.body>) {
      if (resolveMockMode()) return mockStore.saveIntakeBatch(businessId, body);
      return request("saveBrowserBatch", { params: { businessId }, body, bodySchema: routes.saveBrowserBatch.body, resSchema: routes.saveBrowserBatch.res });
    },

    async createPiece(businessId: string, body: CreatePieceRequest) {
      if (resolveMockMode()) return mockStore.createIntakePiece(businessId, routes.createPiece.body.parse(body));
      return request("createPiece", { params: { businessId }, body, bodySchema: routes.createPiece.body, resSchema: routes.createPiece.res });
    },

    async listCampaigns(businessId: string): Promise<Campaign[]> {
      if (resolveMockMode()) return mockStore.listCampaigns(businessId);
      return request("listCampaigns", {
        params: { businessId },
        resSchema: API_ROUTES.listCampaigns.res,
      });
    },

    async createCampaign(businessId: string, body: CreateCampaignBody): Promise<Campaign> {
      if (resolveMockMode()) return mockStore.createCampaign(businessId, API_ROUTES.createCampaign.body.parse(body));
      return request("createCampaign", {
        params: { businessId },
        body,
        bodySchema: API_ROUTES.createCampaign.body,
        resSchema: API_ROUTES.createCampaign.res,
      });
    },

    async getCampaign(campaignId: string): Promise<{ campaign: Campaign; contents: ContentItem[] }> {
      if (resolveMockMode()) return mockStore.getCampaign(campaignId);
      return request("getCampaign", {
        params: { campaignId },
        resSchema: API_ROUTES.getCampaign.res,
      });
    },

    async getContent(contentId: string): Promise<{ content: ContentItem; revisions: Revision[]; style?: RenderStyle }> {
      if (resolveMockMode()) return mockStore.getContent(contentId);
      return request("getContent", {
        params: { contentId },
        resSchema: API_ROUTES.getContent.res,
      });
    },

    async sendFeedback(
      contentId: string,
      body: FeedbackInput
    ): Promise<{ job?: JobHandle; rule?: StyleRule }> {
      if (resolveMockMode()) return mockStore.sendFeedback(contentId, body);
      return request("sendFeedback", {
        params: { contentId },
        body,
        bodySchema: API_ROUTES.sendFeedback.body,
        resSchema: API_ROUTES.sendFeedback.res,
      });
    },

    /** Puts a version in use, or leaves it pending while `job` prepares its high quality file. */
    async useRevision(contentId: string, revisionId: string): Promise<UseRevisionResult> {
      if (resolveMockMode()) return mockStore.useRevision(contentId, revisionId);
      return request("useRevision", {
        params: { contentId },
        body: { revisionId },
        bodySchema: API_ROUTES.useRevision.body,
        resSchema: API_ROUTES.useRevision.res,
      });
    },

    async reviseContent(contentId: string, body: z.input<typeof ReviseContentBody>): Promise<ReviseContentResult> {
      if (resolveMockMode()) return mockStore.reviseContent(contentId, body);
      return request("reviseContent", {
        params: { contentId }, body,
        bodySchema: API_ROUTES.reviseContent.body,
        resSchema: API_ROUTES.reviseContent.res,
      });
    },

    /** Ticket to PUT a finished video (MP4 or MOV, within the configured storage cap) that becomes the next version of this content. */
    async requestVersionUpload(contentId: string, body: RequestVersionUploadBody): Promise<UploadTicketResult> {
      if (resolveMockMode()) throw new ApiClientError(503, "demo_only", "Conecta la API real para subir un vídeo.");
      return request("requestVersionUpload", {
        params: { contentId }, body,
        bodySchema: routes.requestVersionUpload.body,
        resSchema: UploadTicket.extend({ uploadUrl: HttpUrl }),
      });
    },

    /** Confirms the uploaded video: the API refuses it on a blocker or queues the `import_version` job that makes the version. */
    async completeVersionUpload(contentId: string, objectKey: string): Promise<UploadVersionResult> {
      if (resolveMockMode()) throw new ApiClientError(503, "demo_only", "Conecta la API real para subir un vídeo.");
      return request("completeVersionUpload", {
        params: { contentId }, body: { objectKey },
        bodySchema: routes.completeVersionUpload.body,
        resSchema: routes.completeVersionUpload.res,
      });
    },

    /** The demo keeps no file: it simulates the processing of the video with the same rules. */
    demoVersionUpload(contentId: string, file: File): UploadVersionResult {
      return mockStore.uploadVersion(contentId, { fileName: file.name, sizeBytes: file.size, mime: file.type || "application/octet-stream" });
    },

    async deliverableUrl(deliverableId: string): Promise<SignedUrlResult> {
      if (resolveMockMode()) return mockStore.deliverableUrl(deliverableId);
      return request("deliverableUrl", {
        params: { deliverableId },
        resSchema: remoteMediaSchema,
      });
    },

    async assetPosterUrl(assetId: string): Promise<SignedUrlResult> {
      if (resolveMockMode()) return mockStore.assetPosterUrl(assetId);
      return request("assetPosterUrl", {
        params: { assetId },
        resSchema: remoteMediaSchema,
      });
    },

    async revisionImageUrl(revisionId: string, file = "poster"): Promise<SignedUrlResult> {
      if (resolveMockMode()) return mockStore.revisionImageUrl(revisionId, file);
      return request("revisionImageUrl", {
        params: { revisionId },
        query: { file },
        resSchema: remoteMediaSchema,
      });
    },

    async saveCalendar(input: Calendar): Promise<Calendar> {
      const calendar = API_ROUTES.getCalendar.res.parse(input);
      if (resolveMockMode()) {
        requireVersion(calendar.version, mockStore.getCalendar(calendar.businessId).version);
        return mockStore.saveCalendar(calendar);
      }
      const { businessId, version } = calendar;
      const save = (expectedVersion: number | null) => request("syncPush", {
        body: { businessId, changes: [{ entity: "calendar", id: businessId, expectedVersion, data: calendar }] },
        bodySchema: API_ROUTES.syncPush.body,
        resSchema: API_ROUTES.syncPush.res,
      });
      let result = await save(version);
      // The GET endpoint also returns an empty version-one calendar for older workspaces without a row.
      if (version === 1 && result.conflicts[0]?.current === null) result = await save(null);
      const applied = result.applied.find((entry) => entry.id === businessId && entry.entity === "calendar");
      // The API refuses a calendar it cannot accept (a confirmed date without a version in use) with its reason.
      const refused = result.conflicts.find((entry) => entry.id === businessId && entry.entity === "calendar")?.reason;
      if (!applied && refused) throw new ApiClientError(400, refused.code, refused.message);
      if (!applied) throw new ApiClientError(409, "version_conflict", "El calendario cambió. Actualiza la vista y vuelve a intentarlo.");
      return { ...calendar, version: applied.version };
    },

    async getCalendar(businessId: string): Promise<Calendar> {
      if (resolveMockMode()) return mockStore.getCalendar(businessId);
      return request("getCalendar", {
        params: { businessId },
        resSchema: API_ROUTES.getCalendar.res,
      });
    },

    async listJobs(businessId?: string): Promise<Job[]> {
      if (resolveMockMode()) return mockStore.listJobs(businessId);
      const all = await request("listJobs", {
        query: { businessId },
        resSchema: API_ROUTES.listJobs.res,
      });
      return businessId ? all.filter((j) => j.businessId === businessId) : all;
    },

    async getJob(jobId: string): Promise<Job> {
      if (resolveMockMode()) return mockStore.getJob(jobId);
      return request("getJob", {
        params: { jobId },
        resSchema: API_ROUTES.getJob.res,
      });
    },

    async createJob(body: CreateJobInput): Promise<JobHandle> {
      if (resolveMockMode()) return mockStore.createJob(body);
      return request("createJob", {
        body,
        bodySchema: API_ROUTES.createJob.body,
        resSchema: API_ROUTES.createJob.res,
      });
    },

    async listNotifications(businessId?: string): Promise<Notification[]> {
      if (resolveMockMode()) return mockStore.listNotifications(businessId);
      const list = await request("listNotifications", {
        query: { businessId },
        resSchema: API_ROUTES.listNotifications.res,
      });
      return businessId ? list.filter((n) => n.businessId === businessId) : list;
    },

    async markNotificationRead(notificationId: string): Promise<Notification> {
      if (resolveMockMode()) return mockStore.markNotificationRead(notificationId);
      return request("markNotificationRead", {
        params: { notificationId },
        resSchema: API_ROUTES.markNotificationRead.res,
      });
    },

    async linkStart(businessId: string): Promise<LinkStartResult> {
      if (resolveMockMode()) return mockStore.linkStart(businessId);
      return request("linkStart", {
        body: { businessId },
        bodySchema: API_ROUTES.linkStart.body,
        resSchema: API_ROUTES.linkStart.res,
      });
    },

    async listDevices(businessId: string): Promise<Device[]> {
      if (resolveMockMode()) return mockStore.listDevices(businessId);
      return request("listDevices", {
        params: { businessId },
        resSchema: API_ROUTES.listDevices.res,
      });
    },

    async revokeDevice(deviceId: string): Promise<Device> {
      if (resolveMockMode()) return mockStore.revokeDevice(deviceId);
      return request("revokeDevice", {
        params: { deviceId },
        resSchema: API_ROUTES.revokeDevice.res,
      });
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
export const api = createApiClient();
