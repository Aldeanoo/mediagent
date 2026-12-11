import { z } from "zod";
import { Brand, Business, Preferences, StyleRule, WebsiteSettings } from "./business.ts";
import { Calendar, Campaign, ContentItem, Revision } from "./content.ts";
import { BusinessId, DeviceId, IsoDate, RevisionId } from "./ids.ts";
import { Device, Job, JobHandle, JobType, Notification, WebsiteBuildResult } from "./jobs.ts";
import { MediaAsset } from "./media.ts";

/**
 * REST contract of apps/api (Hono). apps/web and apps/cli consume ONLY this.
 * Base path: /v1. Auth: `Authorization: Bearer <supabase access token | device token>`.
 * Errors: { error: { code, message } } with proper HTTP status.
 * Writes on versioned entities send `expectedVersion`; mismatch ⇒ 409 { code: "version_conflict", current }.
 */
export const ApiError = z.object({ error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }) });

export const BusinessBundle = z.object({ business: Business, brand: Brand, preferences: Preferences });
export type BusinessBundle = z.infer<typeof BusinessBundle>;

export const CreateBusinessBody = z.object({
  business: Business.omit({ id: true, createdAt: true, updatedAt: true, version: true }),
  brand: Brand.omit({ businessId: true, version: true }).partial().optional(),
  preferences: Preferences.omit({ businessId: true, version: true }).partial().optional(),
});

export const FeedbackBody = z.object({
  revisionId: RevisionId,
  feedback: z.string().min(1).max(2000),
  /** Q21: turn this correction into a persistent business rule */
  learnRule: z.boolean().default(true),
  /** optional normalized rule text; otherwise the agent/API model proposes one */
  ruleText: z.string().max(300).optional(),
});

export const UploadRequestBody = z.object({ fileName: z.string(), sizeBytes: z.number().int().positive().max(4 * 1024 ** 3), mime: z.string() });
export const UploadTicket = z.object({ objectKey: z.string(), uploadUrl: z.string().url(), expiresAt: IsoDate });
export const CompleteAssetUploadBody = z.object({ objectKey: z.string().min(1).max(512) }).strict();

export const SignedUrl = z.discriminatedUnion("location", [
  z.object({ location: z.literal("remote"), url: z.string().url(), expiresAt: IsoDate }),
  /** the file only exists on the user's computer: UI shows "solo local", never a broken link */
  z.object({ location: z.literal("local"), deviceId: DeviceId.optional() }),
]);

export const MAX_UPLOAD_BYTES = 50 * 1024 ** 2;
export const BuildWebsiteBody = WebsiteSettings.pick({ siteUrl: true, themeVariant: true, locale: true }).strict();
export type BuildWebsiteBody = z.infer<typeof BuildWebsiteBody>;
export const WebsiteJobInput = z.object({ settings: WebsiteSettings.optional() }).strict();
export const websiteArchive = (attempt: number) => "website-" + attempt + ".zip";
export const LatestWebsiteBuild = JobHandle.extend({
  progress: Job.shape.progress,
  progressLabel: Job.shape.progressLabel,
  error: Job.shape.error,
  result: WebsiteBuildResult.optional(),
  zip: SignedUrl.optional(),
}).nullable();
export type LatestWebsiteBuild = z.infer<typeof LatestWebsiteBuild>;

export const LinkStartResponse = z.object({ code: z.string().length(8), expiresAt: IsoDate, verifyUrl: z.string() });
export const LinkCompleteBody = z.object({ code: z.string().length(8), deviceName: z.string().max(80) });
export const LinkCompleteResponse = z.object({ deviceId: DeviceId, deviceToken: z.string(), businessIds: z.array(BusinessId) });

export const SyncChange = z.object({
  entity: z.enum(["business", "brand", "preferences", "asset", "campaign", "content", "revision", "deliverable", "job", "calendar", "rule"]),
  id: z.string(),
  expectedVersion: z.number().int().nonnegative().nullable(),
  data: z.record(z.string(), z.unknown()),
});
export const SyncPushBody = z.object({ businessId: BusinessId, changes: z.array(SyncChange).max(500) });
export const SyncPushResponse = z.object({
  applied: z.array(z.object({ entity: z.string(), id: z.string(), version: z.number().int() })),
  conflicts: z.array(z.object({ entity: z.string(), id: z.string(), current: z.unknown() })),
});
export const SyncPullResponse = z.object({
  cursor: IsoDate,
  changes: z.array(SyncChange.omit({ expectedVersion: true }).extend({ version: z.number().int() })),
  nextPage: z.string().optional(),
});

export const CreateJobBody = z.object({ businessId: BusinessId, type: JobType, input: z.record(z.string(), z.unknown()), idempotencyKey: z.string(), compute: z.enum(["local", "modal"]).default("local") });
export const WorkerClaimBody = z.object({ deviceId: DeviceId.optional(), types: z.array(JobType), leaseSeconds: z.number().int().min(30).max(3600).default(300) });
export const JobProgressBody = z.object({ progress: z.number().min(0).max(1), label: z.string().optional() });

export const UpdateBusinessBody = Business.omit({ id: true, slug: true, createdAt: true, updatedAt: true, version: true }).partial().extend({ expectedVersion: z.number().int().nonnegative() });
export const UpdateBrandBody = Brand.omit({ businessId: true, version: true }).partial();
export const AddRuleBody = z.object({ text: z.string().min(3).max(300), scope: StyleRule.shape.scope, active: z.boolean().default(true) });

export type CreateBusinessBody = z.infer<typeof CreateBusinessBody>;
export type UpdateBusinessBody = z.infer<typeof UpdateBusinessBody>;
export type UpdateBrandBody = z.infer<typeof UpdateBrandBody>;
export type AddRuleBody = z.infer<typeof AddRuleBody>;
export type FeedbackBody = z.infer<typeof FeedbackBody>;
export type UploadRequestBody = z.infer<typeof UploadRequestBody>;
export type UploadTicket = z.infer<typeof UploadTicket>;
export type SignedUrl = z.infer<typeof SignedUrl>;
export type LinkStartResponse = z.infer<typeof LinkStartResponse>;
export type LinkCompleteBody = z.infer<typeof LinkCompleteBody>;
export type LinkCompleteResponse = z.infer<typeof LinkCompleteResponse>;
export type SyncChange = z.infer<typeof SyncChange>;
export type SyncPushBody = z.infer<typeof SyncPushBody>;
export type SyncPushResponse = z.infer<typeof SyncPushResponse>;
export type SyncPullResponse = z.infer<typeof SyncPullResponse>;
export type CreateJobBody = z.infer<typeof CreateJobBody>;
export type WorkerClaimBody = z.infer<typeof WorkerClaimBody>;

/**
 * Route table — single source of truth for api + web + cli.
 * List routes accept `?businessId=` and MUST filter server-side (jobs, notifications).
 */
export const API_ROUTES = {
  health: { method: "GET", path: "/v1/health" },
  listBusinesses: { method: "GET", path: "/v1/businesses", res: z.array(Business) },
  createBusiness: { method: "POST", path: "/v1/businesses", body: CreateBusinessBody, res: BusinessBundle },
  getBusiness: { method: "GET", path: "/v1/businesses/:businessId", res: BusinessBundle },
  updateBusiness: { method: "PATCH", path: "/v1/businesses/:businessId", body: UpdateBusinessBody, res: Business },
  updateBrand: { method: "PATCH", path: "/v1/businesses/:businessId/brand", body: UpdateBrandBody, res: Brand },
  updatePreferences: { method: "PUT", path: "/v1/businesses/:businessId/preferences", body: Preferences, res: Preferences },
  buildWebsite: { method: "POST", path: "/v1/businesses/:businessId/website/build", body: BuildWebsiteBody.optional(), res: JobHandle },
  latestWebsiteBuild: { method: "GET", path: "/v1/businesses/:businessId/website/build", res: LatestWebsiteBuild },
  websiteZipUrl: { method: "GET", path: "/v1/businesses/:businessId/website/builds/:jobId/zip-url", res: SignedUrl },
  addRule: { method: "POST", path: "/v1/businesses/:businessId/rules", body: AddRuleBody, res: StyleRule },
  setRuleActive: { method: "PATCH", path: "/v1/businesses/:businessId/rules/:ruleId", body: z.object({ active: z.boolean() }), res: StyleRule },
  listAssets: { method: "GET", path: "/v1/businesses/:businessId/assets", res: z.array(MediaAsset) },
  requestUpload: { method: "POST", path: "/v1/businesses/:businessId/uploads", body: UploadRequestBody, res: UploadTicket },
  completeAssetUpload: { method: "POST", path: "/v1/businesses/:businessId/uploads/complete", body: CompleteAssetUploadBody, res: MediaAsset },
  listCampaigns: { method: "GET", path: "/v1/businesses/:businessId/campaigns", res: z.array(Campaign) },
  getCampaign: { method: "GET", path: "/v1/campaigns/:campaignId", res: z.object({ campaign: Campaign, contents: z.array(ContentItem) }) },
  getContent: { method: "GET", path: "/v1/contents/:contentId", res: z.object({ content: ContentItem, revisions: z.array(Revision) }) },
  sendFeedback: { method: "POST", path: "/v1/contents/:contentId/feedback", body: FeedbackBody, res: z.object({ job: JobHandle.optional(), rule: StyleRule.optional() }) },
  approve: { method: "POST", path: "/v1/contents/:contentId/approve", body: z.object({ revisionId: RevisionId }), res: ContentItem },
  renderFinal: { method: "POST", path: "/v1/revisions/:revisionId/render-final", res: JobHandle },
  deliverableUrl: { method: "GET", path: "/v1/deliverables/:deliverableId/url", res: SignedUrl },
  /** poster / storyboard / contact sheet of an asset or revision; `?file=poster|storyboard-01..10` */
  assetPosterUrl: { method: "GET", path: "/v1/assets/:assetId/poster-url", res: SignedUrl },
  revisionImageUrl: { method: "GET", path: "/v1/revisions/:revisionId/image-url", res: SignedUrl },
  getCalendar: { method: "GET", path: "/v1/businesses/:businessId/calendar", res: Calendar },
  listJobs: { method: "GET", path: "/v1/jobs", res: z.array(Job) },
  getJob: { method: "GET", path: "/v1/jobs/:jobId", res: Job },
  createJob: { method: "POST", path: "/v1/jobs", body: CreateJobBody, res: JobHandle },
  workerClaim: { method: "POST", path: "/v1/worker/claim", body: WorkerClaimBody, res: z.object({ job: Job.nullable() }) },
  workerAssetSource: { method: "GET", path: "/v1/jobs/:jobId/assets/:assetId/source", res: z.object({ asset: MediaAsset, source: SignedUrl }) },
  jobProgress: { method: "POST", path: "/v1/jobs/:jobId/progress", body: JobProgressBody, res: Job },
  jobComplete: { method: "POST", path: "/v1/jobs/:jobId/complete", res: Job },
  jobFail: { method: "POST", path: "/v1/jobs/:jobId/fail", res: Job },
  listNotifications: { method: "GET", path: "/v1/notifications", res: z.array(Notification) },
  markNotificationRead: { method: "PATCH", path: "/v1/notifications/:notificationId/read", res: Notification },
  listDevices: { method: "GET", path: "/v1/businesses/:businessId/devices", res: z.array(Device) },
  revokeDevice: { method: "POST", path: "/v1/devices/:deviceId/revoke", res: Device },
  linkStart: { method: "POST", path: "/v1/link/start", body: z.object({ businessId: BusinessId }), res: LinkStartResponse },
  linkComplete: { method: "POST", path: "/v1/link/complete", body: LinkCompleteBody, res: LinkCompleteResponse },
  syncPull: { method: "GET", path: "/v1/sync/pull", res: SyncPullResponse },
  syncPush: { method: "POST", path: "/v1/sync/push", body: SyncPushBody, res: SyncPushResponse },
  /** AI SDK UI-message stream; body { businessId, messages } */
  chat: { method: "POST", path: "/v1/chat" },
} as const;

