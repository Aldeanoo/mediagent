import {
  API_ROUTES,
  ApiError,
  LinkStartResponse,
  SignedUrl,
  UploadTicket,
  type Business,
  type BusinessBundle,
  type Calendar,
  type Campaign,
  type ContentItem,
  type CreateBusinessBody,
  type CreateJobBody,
  type Device,
  type FeedbackBody,
  type Job,
  type JobHandle,
  type MediaAsset,
  type Notification,
  type Preferences,
  type Revision,
  type StyleRule,
  type UploadRequestBody,
} from "@mos/schemas";
import type { z } from "zod";

export type SignedUrlResult = z.infer<typeof SignedUrl>;
export type UploadTicketResult = z.infer<typeof UploadTicket>;
export type LinkStartResult = z.infer<typeof LinkStartResponse>;
import { getApiBaseUrl, isMockMode } from "./env.ts";
import { mockStore } from "./mock-store.ts";
import { getBrowserAccessToken } from "./supabase/client.ts";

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
export type FeedbackInput = z.input<typeof FeedbackBody>;
export type UploadRequestInput = z.input<typeof UploadRequestBody>;
export type CreateJobInput = z.input<typeof CreateJobBody>;

export interface AddRuleInput {
  text: string;
  scope?: StyleRule["scope"];
  active?: boolean;
}

export interface UpdateBusinessInput extends Partial<Business> {
  expectedVersion?: number;
}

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
        `No se pudo conectar con la API en ${resolveBaseUrl()}. Comprueba que apps/api está en marcha o activa NEXT_PUBLIC_API_MOCK=1.`,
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

    async updateBusiness(businessId: string, body: UpdateBusinessInput): Promise<Business> {
      if (resolveMockMode()) return mockStore.updateBusiness(businessId, body);
      return request("updateBusiness", {
        params: { businessId },
        body,
        resSchema: API_ROUTES.updateBusiness.res,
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
        body: {
          text: body.text,
          scope: body.scope ?? "all",
          source: { kind: "manual" },
          active: body.active ?? true,
        },
        resSchema: API_ROUTES.addRule.res,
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

    async linkStart(businessId: string): Promise<LinkStartResult> {
      if (resolveMockMode()) return mockStore.linkStart(businessId);
      return request("linkStart", {
        body: { businessId },
        bodySchema: API_ROUTES.linkStart.body,
        resSchema: API_ROUTES.linkStart.res,
      });
    },

    /**
     * Local adapter until `GET /v1/businesses/:businessId/devices` is added to API_ROUTES
     * (requested in docs/requests/web.md). Returns empty array in real mode if unsupported.
     */
    async listDevices(businessId: string): Promise<{ devices: Device[]; supported: boolean }> {
      if (resolveMockMode()) {
        return { devices: mockStore.listDevices(businessId), supported: true };
      }
      return { devices: [], supported: false };
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
export const api = createApiClient();
