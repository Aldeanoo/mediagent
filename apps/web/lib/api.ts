import {
  API_ROUTES,
  ApiError,
  LinkStartResponse,
  SignedUrl,
  UploadTicket,
  type AnalyticsReport,
  type AddRuleBody,
  type Brand,
  type BuildWebsiteBody,
  type Business,
  type BusinessBundle,
  type Calendar,
  type Campaign,
  type ContentItem,
  type ConfirmManualPreparationBody,
  type CreateBusinessBody,
  type CreateJobBody,
  type Device,
  type FeedbackBody,
  type Job,
  type JobHandle,
  type LatestWebsiteBuild,
  type ManualPreparationReceipt,
  type MediaAsset,
  type Notification,
  type Preferences,
  type Revision,
  type ReviseContentBody,
  type ReviseContentResult,
  type StyleRule,
  type UpdateBrandBody,
  type UpdateBusinessBody,
  type UploadRequestBody,
} from "@mos/schemas";
import type { z } from "zod";
import { getApiBaseUrl, isMockMode } from "./env.ts";
import { mockStore } from "./mock-store.ts";
import { getBrowserAccessToken } from "./supabase/client.ts";

export type SignedUrlResult = z.infer<typeof SignedUrl>;
export type UploadTicketResult = z.infer<typeof UploadTicket>;
export type LinkStartResult = z.infer<typeof LinkStartResponse>;

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isVersionConflict(): boolean {
    return this.status === 409 || this.code === "version_conflict";
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

export type RouteKey = keyof typeof API_ROUTES;

export function buildRoutePath(
  routeKey: RouteKey,
  params?: Record<string, string>,
  query?: Record<string, string | undefined>
): string {
  let path: string = API_ROUTES[routeKey].path;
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
export type UpdateBrandInput = z.input<typeof UpdateBrandBody>;
export type AddRuleInput = z.input<typeof AddRuleBody>;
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
    const route = API_ROUTES[routeKey];
    const url = `${resolveBaseUrl()}${buildRoutePath(routeKey, opts.params, opts.query)}`;

    let payload = opts.body;
    if (opts.bodySchema && payload !== undefined) {
      payload = opts.bodySchema.parse(payload);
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
        if (!response.ok) {
          throw new ApiClientError(response.status, "http_error", rawText);
        }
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
      return opts.resSchema.parse(json);
    }
    return json as T;
  }

  return {
    get isMock(): boolean {
      return resolveMockMode();
    },

    get chatEndpoint(): string {
      return resolveMockMode()
        ? "/api/mock-chat"
        : `${resolveBaseUrl()}${API_ROUTES.chat.path}`;
    },

    async getAuthHeaders(): Promise<Record<string, string>> {
      const token = options.getAccessToken
        ? await options.getAccessToken()
        : await getBrowserAccessToken();
      return token ? { Authorization: `Bearer ${token}` } : {};
    },

    async health(): Promise<{ ok: boolean }> {
      if (resolveMockMode()) return { ok: true };
      return request<{ ok: boolean }>("health");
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

    async latestWebsiteBuild(businessId: string): Promise<LatestWebsiteBuild> {
      if (resolveMockMode()) return null;
      return request("latestWebsiteBuild", {
        params: { businessId },
        resSchema: API_ROUTES.latestWebsiteBuild.res,
      });
    },

    async analyticsReport(businessId: string, days: string): Promise<AnalyticsReport> {
      if (resolveMockMode()) throw new ApiClientError(503, "demo_only", "Conecta la API para consultar datos verificados.");
      return request("analyticsReport", { params: { businessId }, query: { days }, resSchema: API_ROUTES.analyticsReport.res });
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
      if (resolveMockMode()) return mockStore.updateBusiness(businessId, body);
      return request("updateBusiness", {
        params: { businessId },
        body,
        bodySchema: API_ROUTES.updateBusiness.body,
        resSchema: API_ROUTES.updateBusiness.res,
      });
    },

    async updateBrand(businessId: string, body: UpdateBrandInput): Promise<Brand> {
      if (resolveMockMode()) return mockStore.updateBrand(businessId, body);
      return request("updateBrand", {
        params: { businessId },
        body,
        bodySchema: API_ROUTES.updateBrand.body,
        resSchema: API_ROUTES.updateBrand.res,
      });
    },

    async updatePreferences(businessId: string, preferences: Preferences): Promise<Preferences> {
      if (resolveMockMode()) return mockStore.updatePreferences(businessId, preferences);
      return request("updatePreferences", {
        params: { businessId },
        body: preferences,
        bodySchema: API_ROUTES.updatePreferences.body,
        resSchema: API_ROUTES.updatePreferences.res,
      });
    },

    async addRule(businessId: string, body: AddRuleInput): Promise<StyleRule> {
      if (resolveMockMode()) return mockStore.addRule(businessId, body);
      return request("addRule", {
        params: { businessId },
        body,
        bodySchema: API_ROUTES.addRule.body,
        resSchema: API_ROUTES.addRule.res,
      });
    },

    async setRuleActive(businessId: string, ruleId: string, active: boolean): Promise<StyleRule> {
      if (resolveMockMode()) return mockStore.setRuleActive(businessId, ruleId, active);
      return request("setRuleActive", {
        params: { businessId, ruleId },
        body: { active },
        bodySchema: API_ROUTES.setRuleActive.body,
        resSchema: API_ROUTES.setRuleActive.res,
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
        resSchema: API_ROUTES.requestUpload.res,
      });
    },

    async listCampaigns(businessId: string): Promise<Campaign[]> {
      if (resolveMockMode()) return mockStore.listCampaigns(businessId);
      return request("listCampaigns", {
        params: { businessId },
        resSchema: API_ROUTES.listCampaigns.res,
      });
    },

    async getCampaign(campaignId: string): Promise<{ campaign: Campaign; contents: ContentItem[] }> {
      if (resolveMockMode()) return mockStore.getCampaign(campaignId);
      return request("getCampaign", {
        params: { campaignId },
        resSchema: API_ROUTES.getCampaign.res,
      });
    },

    async getContent(contentId: string): Promise<{ content: ContentItem; revisions: Revision[] }> {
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

    async approve(contentId: string, revisionId: string): Promise<ContentItem> {
      if (resolveMockMode()) return mockStore.approve(contentId, revisionId);
      return request("approve", {
        params: { contentId },
        body: { revisionId },
        bodySchema: API_ROUTES.approve.body,
        resSchema: API_ROUTES.approve.res,
      });
    },

    async reviseContent(contentId: string, body: ReviseContentBody): Promise<ReviseContentResult> {
      if (resolveMockMode()) throw new ApiClientError(503, "demo_only", "Conecta la API para generar otra revisión.");
      return request("reviseContent", {
        params: { contentId }, body,
        bodySchema: API_ROUTES.reviseContent.body,
        resSchema: API_ROUTES.reviseContent.res,
      });
    },

    async renderFinal(revisionId: string): Promise<JobHandle> {
      if (resolveMockMode()) return mockStore.renderFinal(revisionId);
      return request("renderFinal", {
        params: { revisionId },
        resSchema: API_ROUTES.renderFinal.res,
      });
    },

    async deliverableUrl(deliverableId: string): Promise<SignedUrlResult> {
      if (resolveMockMode()) return mockStore.deliverableUrl(deliverableId);
      return request("deliverableUrl", {
        params: { deliverableId },
        resSchema: API_ROUTES.deliverableUrl.res,
      });
    },

    async assetPosterUrl(assetId: string): Promise<SignedUrlResult> {
      if (resolveMockMode()) return mockStore.assetPosterUrl(assetId);
      return request("assetPosterUrl", {
        params: { assetId },
        resSchema: API_ROUTES.assetPosterUrl.res,
      });
    },

    async revisionImageUrl(revisionId: string, file = "poster"): Promise<SignedUrlResult> {
      if (resolveMockMode()) return mockStore.revisionImageUrl(revisionId, file);
      return request("revisionImageUrl", {
        params: { revisionId },
        query: { file },
        resSchema: API_ROUTES.revisionImageUrl.res,
      });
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
