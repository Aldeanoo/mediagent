import { AnalyticsIngestBatch, AnalyticsIngestResponse, ExtensionConfig, ExtensionPairRequest, ExtensionPairResponse, ExtensionStatusResponse } from "./analytics-ingest.ts";
import { z } from "zod";
import {
  AnalyticsFileImportBody,
  AnalyticsFileImportResult,
  ImportCsvBody,
  ImportCsvResponse,
  IntegrationSummary,
  SaveUmamiConfigBody,
  SaveUmamiConfigResponse,
  SocialAnalyticsResponse,
  WebAnalyticsResponse,
} from "./analytics.ts";
import { Brand, Business, MAX_RULE_ATTACHMENT_BYTES, Preferences, RULE_ATTACHMENT_MIMES, RuleAttachment, RuleAttachmentKind, StyleRule, WebsiteSettings } from "./business.ts";
import { Calendar, Campaign, ContentItem, ContentItemFields, Deliverable, Publication, QaReport, Revision } from "./content.ts";
import { EditPlan, RevisionMode } from "./edit-plan.ts";
import { HardwareReport } from "./engine.ts";
import { BusinessId, ContentId, DeviceId, IsoDate, JobId, RevisionId, StyleReferenceId, Sha256 } from "./ids.ts";
import { Device, DeviceMetadata, Job, JobHandle, JobType, Notification, WebsiteBuildResult } from "./jobs.ts";
import { MediaAsset } from "./media.ts";
import { UploadIssue } from "./version-upload.ts";
import { BrowserBatchRequest, CreatePieceRequest, PathImportRequest, PathPreviewRequest } from "./intake.ts";
import { BusinessStyle, StyleProfile, StyleReference, ReferenceBrief, ReferenceFileName, ReferenceUploadMime, StyleSelection, StyleVisualAnalysis, RenderStyle } from "./style-reference.ts";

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

export const ReviseContentBody = z.object({
  revisionId: RevisionId,
  editPlan: EditPlan.optional(),
  /** "replace" reworks the current version; it fails with `version_in_use` when that version is in use or pending */
  mode: RevisionMode.default("new"),
}).strict();
export const ReviseContentResult = z.object({ revision: Revision, job: JobHandle });
export type ReviseContentBody = z.infer<typeof ReviseContentBody>;
export type ReviseContentResult = z.infer<typeof ReviseContentResult>;

export const UseRevisionBody = z.object({ revisionId: RevisionId }).strict();
/** `job` is the HQ render the version waits for; without it the version is already in use. */
export const UseRevisionResult = z.object({ content: ContentItem, job: JobHandle.optional() });
export type UseRevisionBody = z.infer<typeof UseRevisionBody>;
export type UseRevisionResult = z.infer<typeof UseRevisionResult>;

/**
 * Browser upload of a finished video as the next version of a content. The server refuses it with the Spanish message of
 * `uploadSizeBlocker` above `MAX_VERSION_UPLOAD_BYTES`, so the size has no bound here.
 */
export const RequestVersionUploadBody = z.object({ fileName: z.string().min(1).max(255), sizeBytes: z.number().int().positive(), mime: z.string() }).strict();
export const CompleteVersionUploadBody = z.object({ objectKey: z.string().min(1).max(512) }).strict();
/** `job` (type `import_version`) checks the video and creates the version; `warnings` come from the probe made on upload. */
export const UploadVersionResult = z.object({ job: JobHandle, warnings: z.array(UploadIssue) });
export type RequestVersionUploadBody = z.infer<typeof RequestVersionUploadBody>;
export type CompleteVersionUploadBody = z.infer<typeof CompleteVersionUploadBody>;
export type UploadVersionResult = z.infer<typeof UploadVersionResult>;

export const UploadRequestBody = z.object({ fileName: z.string(), sizeBytes: z.number().int().positive().max(4 * 1024 ** 3), mime: z.string() });
export const UploadTicket = z.object({ objectKey: z.string(), uploadUrl: z.string().url(), expiresAt: IsoDate });
export const CompleteAssetUploadBody = z.object({ objectKey: z.string().min(1).max(512) }).strict();

export const SignedUrl = z.discriminatedUnion("location", [
  z.object({ location: z.literal("remote"), url: z.string().url(), expiresAt: IsoDate }),
  /** the file only exists on the user's computer: UI shows "solo local", never a broken link */
  z.object({ location: z.literal("local"), deviceId: DeviceId.optional() }),
]);

export const StyleReferenceMedia = z.object({
  video: SignedUrl,
  contactSheet: SignedUrl.optional(),
  keyframes: z.array(z.object({
    path: z.string().min(1).max(300),
    media: SignedUrl,
  })).max(330).default([]),
});
export type StyleReferenceMedia = z.infer<typeof StyleReferenceMedia>;

export const MAX_UPLOAD_BYTES = 50 * 1024 ** 2;
export const BuildWebsiteBody = WebsiteSettings.pick({ siteUrl: true, themeVariant: true, locale: true, umami: true }).strict();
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

const RemoteComputeCapability = z.object({ available: z.boolean(), types: z.array(JobType), reason: z.string().optional() });
export const ComputeCapabilities = z.object({
  local: z.object({ available: z.boolean() }),
  modal: RemoteComputeCapability,
  colab: RemoteComputeCapability,
});
export type ComputeCapabilities = z.infer<typeof ComputeCapabilities>;

const Count = z.int().nonnegative();
export const WebsiteTrafficMetrics = z.object({
  pageviews: Count, visitors: Count, visits: Count, bounces: Count, totaltime: z.number().nonnegative(),
});
const UmamiReading = z.object({ source: z.literal("Umami"), checkedAt: IsoDate });
const UmamiTraffic = z.discriminatedUnion("status", [
  UmamiReading.extend({ status: z.literal("disconnected") }),
  UmamiReading.extend({
    status: z.literal("error"), reason: z.enum(["configuration", "access", "unavailable", "invalid_response"]),
  }),
  UmamiReading.extend({ status: z.literal("empty"), siteId: z.uuid() }),
  UmamiReading.extend({ status: z.literal("ready"), siteId: z.uuid(), metrics: WebsiteTrafficMetrics }),
]);
const EditorialPiece = ContentItemFields.pick({ id: true, campaignId: true, title: true, kind: true, status: true, createdAt: true, updatedAt: true });
const EditorialRender = Deliverable.pick({ id: true, revisionId: true, kind: true, createdAt: true, sha256: true, renderSeconds: true })
  .extend({ contentId: ContentId, qa: QaReport.pick({ passed: true, at: true, fileSha256: true }).optional() });
const EditorialJob = Job.pick({ id: true, type: true, status: true, attempts: true, createdAt: true, finishedAt: true }).extend({
  type: JobType.exclude(["analyze_reference", "delete_reference"]).transform((type) => type === "import_path" || type === "intake_batch" ? "import" : type),
  contentId: ContentId.optional(), revisionId: RevisionId.optional(), elapsedSeconds: z.number().nonnegative().optional(),
  errorCode: Job.shape.error.unwrap().shape.code.optional(),
});
export const AnalyticsQuery = z.object({ days: z.enum(["7", "30", "90"]).default("30") }).strict();
export const AnalyticsReport = z.object({
  businessId: BusinessId, businessName: Business.shape.name, generatedAt: IsoDate,
  period: z.object({ start: IsoDate, end: IsoDate }),
  traffic: UmamiTraffic,
  operations: z.object({
    source: z.literal("Marketing OS"), pieces: z.array(EditorialPiece), renders: z.array(EditorialRender),
    jobs: z.array(EditorialJob),
  }),
  social: z.object({ status: z.literal("disabled") }),
  manualPreparation: z.discriminatedUnion("status", [
    z.object({ status: z.literal("disabled") }),
    z.object({
      status: z.literal("ready"), language: Business.shape.languages.unwrap().shape.content.unwrap(),
      inUseRevisions: z.array(z.object({ contentId: ContentId, revisionId: RevisionId, title: ContentItem.shape.title, number: Revision.shape.number })),
    }),
  ]),
});
export type AnalyticsReport = z.infer<typeof AnalyticsReport>;

export const ConfirmManualPreparationBody = Publication.pick({ contentId: true, revisionId: true, platform: true, scheduledFor: true })
  .extend({ copy: z.string().trim().min(1).max(5000), confirmed: z.literal(true) }).strict();
export type ConfirmManualPreparationBody = z.infer<typeof ConfirmManualPreparationBody>;
export const ManualPreparationReceipt = Publication.pick({ id: true, contentId: true, revisionId: true, platform: true, scheduledFor: true })
  .extend({
    status: z.literal("prepared"), businessId: BusinessId, copy: ConfirmManualPreparationBody.shape.copy,
    confirmedAt: IsoDate, confirmedBy: z.string().min(1), contentVersion: ContentItem.shape.version,
  });
export type ManualPreparationReceipt = z.infer<typeof ManualPreparationReceipt>;

export const LinkStartResponse = z.object({ code: z.string().length(8), expiresAt: IsoDate, verifyUrl: z.string() });
export const LinkCompleteBody = z.object({
  code: z.string().length(8),
  deviceName: z.string().max(80),
  capabilities: HardwareReport.optional(),
  metadata: DeviceMetadata.optional(),
});
export const LinkCompleteResponse = z.object({ deviceId: DeviceId, deviceToken: z.string(), businessIds: z.array(BusinessId) });

export const SystemStatusResponse = z.object({
  apiOk: z.boolean(),
  database: z.enum(["supabase", "postgres", "memory"]),
  supabaseConnected: z.boolean(),
  storageConfigured: z.boolean(),
  minimaxAvailable: z.boolean(),
  minimaxLabel: z.string(),
  checkedAt: IsoDate,
});
export type SystemStatusResponse = z.infer<typeof SystemStatusResponse>;

export const SyncChange = z.object({
  entity: z.enum(["business", "brand", "preferences", "asset", "campaign", "content", "revision", "deliverable", "job", "calendar", "rule"]),
  id: z.string(),
  expectedVersion: z.number().int().nonnegative().nullable(),
  data: z.record(z.string(), z.unknown()),
});
export const SyncPushBody = z.object({ businessId: BusinessId, changes: z.array(SyncChange).max(500) });
export const SyncPushResponse = z.object({
  applied: z.array(z.object({ entity: z.string(), id: z.string(), version: z.number().int() })),
  conflicts: z.array(z.object({
    entity: z.string(), id: z.string(), current: z.unknown(),
    /** Set when the server refused this change on its own and applied the rest: the change stays pending. */
    reason: z.object({ code: z.string(), message: z.string() }).optional(),
  })),
});
export const SyncPullResponse = z.object({
  cursor: IsoDate,
  changes: z.array(SyncChange.omit({ expectedVersion: true }).extend({ version: z.number().int() })),
  nextPage: z.string().optional(),
});

export const CreateJobBody = z.object({ businessId: BusinessId, type: JobType, input: z.record(z.string(), z.unknown()), idempotencyKey: z.string(), compute: z.enum(["local", "modal"]).default("local") });
export const WorkerClaimBody = z.object({
  deviceId: DeviceId.optional(),
  types: z.array(JobType),
  leaseSeconds: z.number().int().min(30).max(3600).default(300),
  capabilities: HardwareReport.optional(),
  metadata: DeviceMetadata.optional(),
});
export const JobProgressBody = z.object({ progress: z.number().min(0).max(1), label: z.string().optional() });

export const UpdateBusinessBody = Business.omit({ id: true, slug: true, createdAt: true, updatedAt: true, version: true }).partial().extend({ expectedVersion: z.number().int().nonnegative() });
export const UpdateBrandBody = Brand.omit({ businessId: true, version: true }).partial();
export const AddRuleBody = z.object({
  text: z.string().min(3).max(300),
  scope: StyleRule.shape.scope,
  active: z.boolean().default(true),
  attachments: z.array(RuleAttachment).max(20).optional(),
});

/**
 * Single owner of the input rules to open a campaign (API body, core and MCP). Only the input is
 * constrained: `Campaign.title`/`objective` stay lax so stored data keeps parsing.
 */
export const CampaignInputFields = {
  title: Campaign.shape.title.trim().min(1).max(120),
  objective: Campaign.shape.objective.trim().min(1).max(1000),
};

/** Minimum fields to open a campaign; id, status, timestamps and version are set by the API. */
export const CreateCampaignBody = z.object(CampaignInputFields).strict();

/** Core/MCP input: the API fields plus the optional source assets. */
export const CreateCampaignInput = z.object({
  ...CampaignInputFields,
  sourceAssetIds: Campaign.shape.sourceAssetIds.optional(),
}).strict();
export type CreateCampaignInput = z.input<typeof CreateCampaignInput>;

export const RequestRuleAttachmentUploadBody = z.object({
  fileName: z.string().min(1).max(255),
  sizeBytes: z.number().int().positive().max(MAX_RULE_ATTACHMENT_BYTES),
  mime: z.enum(RULE_ATTACHMENT_MIMES),
  kind: RuleAttachmentKind.default("reference"),
  caption: z.string().max(300).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});
export type RequestRuleAttachmentUploadBody = z.infer<typeof RequestRuleAttachmentUploadBody>;

export const CompleteRuleAttachmentUploadBody = z.object({
  objectKey: z.string().min(1).max(512),
  kind: RuleAttachmentKind.optional(),
  caption: z.string().max(300).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
}).strict();
export type CompleteRuleAttachmentUploadBody = z.infer<typeof CompleteRuleAttachmentUploadBody>;

export const UpdateRuleAttachmentBody = z.object({
  kind: RuleAttachmentKind.optional(),
  caption: z.string().max(300).optional(),
  expectedVersion: z.number().int().nonnegative().optional(),
}).strict();
export type UpdateRuleAttachmentBody = z.infer<typeof UpdateRuleAttachmentBody>;

export const SearchResultKind = z.enum(["content", "revision", "rule", "asset", "campaign", "calendar", "analytics"]);
export type SearchResultKind = z.infer<typeof SearchResultKind>;
export const SearchResultItem = z.object({
  id: z.string().min(1),
  kind: SearchResultKind,
  title: z.string(),
  subtitle: z.string().optional(),
  snippet: z.string().optional(),
  href: z.string(),
  status: z.string().optional(),
  score: z.number().nonnegative(),
});
export type SearchResultItem = z.infer<typeof SearchResultItem>;
export const SearchResponse = z.object({
  query: z.string(),
  results: z.array(SearchResultItem),
  total: z.number().int().nonnegative(),
});
export type SearchResponse = z.infer<typeof SearchResponse>;

export type CreateBusinessBody = z.infer<typeof CreateBusinessBody>;
export type UpdateBusinessBody = z.infer<typeof UpdateBusinessBody>;
export type UpdateBrandBody = z.infer<typeof UpdateBrandBody>;
export type AddRuleBody = z.infer<typeof AddRuleBody>;
export type CreateCampaignBody = z.infer<typeof CreateCampaignBody>;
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
  systemStatus: { method: "GET", path: "/v1/system/status", res: SystemStatusResponse },
  listBusinesses: { method: "GET", path: "/v1/businesses", res: z.array(Business) },
  createBusiness: { method: "POST", path: "/v1/businesses", body: CreateBusinessBody, res: BusinessBundle },
  getBusiness: { method: "GET", path: "/v1/businesses/:businessId", res: BusinessBundle },
  searchBusiness: { method: "GET", path: "/v1/businesses/:businessId/search", res: SearchResponse },
  updateBusiness: { method: "PATCH", path: "/v1/businesses/:businessId", body: UpdateBusinessBody, res: Business },
  updateBrand: { method: "PATCH", path: "/v1/businesses/:businessId/brand", body: UpdateBrandBody, res: Brand },
  updatePreferences: { method: "PUT", path: "/v1/businesses/:businessId/preferences", body: Preferences, res: Preferences },
  createStyleReferenceLink: { method: "POST", path: "/v1/businesses/:businessId/style-references", body: z.object({ url: z.url().max(2048), userBrief: ReferenceBrief }), res: z.object({ reference: StyleReference, job: JobHandle }) },
  requestStyleReferenceUpload: { method: "POST", path: "/v1/businesses/:businessId/style-references/upload", body: z.object({ fileName: ReferenceFileName, mime: ReferenceUploadMime, sizeBytes: z.number().int().positive(), userBrief: ReferenceBrief }), res: UploadTicket.extend({ uploadId: StyleReferenceId }) },
  completeStyleReferenceUpload: { method: "POST", path: "/v1/businesses/:businessId/style-references/complete", body: z.object({ uploadId: StyleReferenceId, sha256: Sha256 }), res: z.object({ reference: StyleReference, job: JobHandle }) },
  listStyleReferences: { method: "GET", path: "/v1/businesses/:businessId/style-references", res: z.array(StyleReference) },
  getStyleReference: { method: "GET", path: "/v1/businesses/:businessId/style-references/:referenceId", res: StyleReference },
  styleReferenceMedia: { method: "GET", path: "/v1/businesses/:businessId/style-references/:referenceId/media", res: StyleReferenceMedia },
  updateStyleReference: { method: "PATCH", path: "/v1/businesses/:businessId/style-references/:referenceId", body: z.object({ profile: StyleProfile, expectedVersion: z.number().int().positive() }), res: StyleReference },
  recordStyleAnalysis: { method: "POST", path: "/v1/businesses/:businessId/style-references/:referenceId/visual", body: z.object({ visual: StyleVisualAnalysis, name: z.string().trim().min(1).max(120).optional(), expectedVersion: z.number().int().positive() }), res: StyleReference },
  workerReferenceSource: { method: "GET", path: "/v1/jobs/:jobId/reference/source", res: SignedUrl },
  deleteStyleReference: { method: "DELETE", path: "/v1/businesses/:businessId/style-references/:referenceId", res: z.object({ deleted: z.literal(true), job: JobHandle.optional() }) },
  saveBusinessStyle: { method: "POST", path: "/v1/businesses/:businessId/styles", body: z.object({ name: z.string().trim().min(1).max(120), profile: StyleProfile.optional(), referenceId: StyleReference.shape.id.optional() }), res: BusinessStyle },
  listBusinessStyles: { method: "GET", path: "/v1/businesses/:businessId/styles", res: z.array(BusinessStyle) },
  getBusinessStyle: { method: "GET", path: "/v1/businesses/:businessId/styles/:styleId", res: BusinessStyle },
  updateBusinessStyle: { method: "PATCH", path: "/v1/businesses/:businessId/styles/:styleId", body: z.object({ name: z.string().trim().min(1).max(120).optional(), profile: StyleProfile.optional(), expectedVersion: z.number().int().positive() }), res: BusinessStyle },
  deleteBusinessStyle: { method: "DELETE", path: "/v1/businesses/:businessId/styles/:styleId", res: z.object({ deleted: z.literal(true) }) },
  attachStyleToContent: { method: "POST", path: "/v1/businesses/:businessId/contents/:contentId/style", body: StyleSelection, res: ContentItem },
  buildWebsite: { method: "POST", path: "/v1/businesses/:businessId/website/build", body: BuildWebsiteBody.optional(), res: JobHandle },
  latestWebsiteBuild: { method: "GET", path: "/v1/businesses/:businessId/website/build", res: LatestWebsiteBuild },
  analyticsReport: { method: "GET", path: "/v1/businesses/:businessId/analytics", res: AnalyticsReport },
  socialAnalytics: { method: "GET", path: "/v1/businesses/:businessId/analytics/social", res: SocialAnalyticsResponse },
  webAnalytics: { method: "GET", path: "/v1/businesses/:businessId/analytics/web", res: WebAnalyticsResponse },
  ingestAnalytics: { method: "POST", path: "/v1/businesses/:businessId/analytics/ingest", body: AnalyticsIngestBatch, res: AnalyticsIngestResponse },
  refreshPublicAnalytics: { method: "POST", path: "/v1/businesses/:businessId/analytics/public-sync", res: z.object({ jobId: JobId.optional(), message: z.string() }) },
  extensionConfig: { method: "GET", path: "/v1/extension/config", res: ExtensionConfig },
  extensionStatus: { method: "GET", path: "/v1/extension/status", res: ExtensionStatusResponse },
  extensionPair: { method: "POST", path: "/v1/extension/pair", body: ExtensionPairRequest, res: ExtensionPairResponse },
  extensionLinkStart: { method: "POST", path: "/v1/businesses/:businessId/extension/link", res: LinkStartResponse },
  importAnalyticsFiles: { method: "POST", path: "/v1/businesses/:businessId/analytics/import", body: AnalyticsFileImportBody, res: AnalyticsFileImportResult },
  importAnalyticsCsv: { method: "POST", path: "/v1/businesses/:businessId/analytics/import-csv", body: ImportCsvBody, res: ImportCsvResponse },
  listIntegrations: { method: "GET", path: "/v1/businesses/:businessId/integrations", res: z.array(IntegrationSummary) },
  disconnectIntegration: { method: "DELETE", path: "/v1/businesses/:businessId/integrations/:provider", res: IntegrationSummary },
  saveUmamiConfig: { method: "PUT", path: "/v1/businesses/:businessId/website/umami", body: SaveUmamiConfigBody, res: SaveUmamiConfigResponse },
  confirmManualPreparation: { method: "POST", path: "/v1/businesses/:businessId/analytics/manual-preparation",
    body: ConfirmManualPreparationBody, res: ManualPreparationReceipt },
  websiteZipUrl: { method: "GET", path: "/v1/businesses/:businessId/website/builds/:jobId/zip-url", res: SignedUrl },
  computeCapabilities: { method: "GET", path: "/v1/businesses/:businessId/compute/capabilities", res: ComputeCapabilities },
  addRule: { method: "POST", path: "/v1/businesses/:businessId/rules", body: AddRuleBody, res: StyleRule },
  setRuleActive: { method: "PATCH", path: "/v1/businesses/:businessId/rules/:ruleId", body: z.object({ active: z.boolean() }), res: StyleRule },
  requestRuleAttachmentUpload: { method: "POST", path: "/v1/businesses/:businessId/rules/:ruleId/attachments/upload", body: RequestRuleAttachmentUploadBody, res: UploadTicket },
  completeRuleAttachmentUpload: { method: "POST", path: "/v1/businesses/:businessId/rules/:ruleId/attachments/complete", body: CompleteRuleAttachmentUploadBody, res: RuleAttachment },
  updateRuleAttachment: { method: "PATCH", path: "/v1/businesses/:businessId/rules/:ruleId/attachments/:attachmentId", body: UpdateRuleAttachmentBody, res: RuleAttachment },
  deleteRuleAttachment: { method: "DELETE", path: "/v1/businesses/:businessId/rules/:ruleId/attachments/:attachmentId", res: StyleRule },
  ruleAttachmentUrl: { method: "GET", path: "/v1/businesses/:businessId/rules/:ruleId/attachments/:attachmentId/url", res: SignedUrl },
  listAssets: { method: "GET", path: "/v1/businesses/:businessId/assets", res: z.array(MediaAsset) },
  requestUpload: { method: "POST", path: "/v1/businesses/:businessId/uploads", body: UploadRequestBody, res: UploadTicket },
  completeAssetUpload: { method: "POST", path: "/v1/businesses/:businessId/uploads/complete", body: CompleteAssetUploadBody, res: MediaAsset },
  listCampaigns: { method: "GET", path: "/v1/businesses/:businessId/campaigns", res: z.array(Campaign) },
  createCampaign: { method: "POST", path: "/v1/businesses/:businessId/campaigns", body: CreateCampaignBody, res: Campaign },
  getCampaign: { method: "GET", path: "/v1/campaigns/:campaignId", res: z.object({ campaign: Campaign, contents: z.array(ContentItem) }) },
  getContent: { method: "GET", path: "/v1/contents/:contentId", res: z.object({ content: ContentItem, revisions: z.array(Revision), style: RenderStyle.optional() }) },
  reviseContent: { method: "POST", path: "/v1/contents/:contentId/revise", body: ReviseContentBody, res: ReviseContentResult },
  sendFeedback: { method: "POST", path: "/v1/contents/:contentId/feedback", body: FeedbackBody, res: z.object({ job: JobHandle.optional(), rule: StyleRule.optional() }) },
  useRevision: { method: "POST", path: "/v1/contents/:contentId/use", body: UseRevisionBody, res: UseRevisionResult },
  /** ticket to PUT a finished video (up to `MAX_VERSION_UPLOAD_BYTES`) that becomes the next version */
  requestVersionUpload: { method: "POST", path: "/v1/contents/:contentId/version-upload", body: RequestVersionUploadBody, res: UploadTicket },
  /** probes the uploaded video, refuses it on a blocker, and queues the `import_version` job that creates the version */
  completeVersionUpload: { method: "POST", path: "/v1/contents/:contentId/version-upload/complete", body: CompleteVersionUploadBody, res: UploadVersionResult },
  deliverableUrl: { method: "GET", path: "/v1/deliverables/:deliverableId/url", res: SignedUrl },
  /** poster / storyboard / contact sheet of an asset or revision; `?file=poster|storyboard-01..10` */
  assetPosterUrl: { method: "GET", path: "/v1/assets/:assetId/poster-url", res: SignedUrl },
  revisionImageUrl: { method: "GET", path: "/v1/revisions/:revisionId/image-url", res: SignedUrl },
  getCalendar: { method: "GET", path: "/v1/businesses/:businessId/calendar", res: Calendar },
  listJobs: { method: "GET", path: "/v1/jobs", res: z.array(Job) },
  previewPath: { method: "POST", path: "/v1/businesses/:businessId/intake/preview", body: PathPreviewRequest, res: JobHandle },
  importPath: { method: "POST", path: "/v1/businesses/:businessId/intake/import", body: PathImportRequest, res: JobHandle },
  saveBrowserBatch: { method: "POST", path: "/v1/businesses/:businessId/intake/browser", body: BrowserBatchRequest, res: Job },
  createPiece: { method: "POST", path: "/v1/businesses/:businessId/intake/pieces", body: CreatePieceRequest,
    res: z.object({ content: ContentItem, job: JobHandle }) },
  getJob: { method: "GET", path: "/v1/jobs/:jobId", res: Job },
  createJob: { method: "POST", path: "/v1/jobs", body: CreateJobBody, res: JobHandle },
  workerClaim: { method: "POST", path: "/v1/worker/claim", body: WorkerClaimBody, res: z.object({ job: Job.nullable() }) },
  workerAssetSource: { method: "GET", path: "/v1/jobs/:jobId/assets/:assetId/source", res: z.object({ asset: MediaAsset, source: SignedUrl }) },
  /** the uploaded video an `import_version` job processes */
  workerVersionSource: { method: "GET", path: "/v1/jobs/:jobId/version-source", res: z.object({ source: SignedUrl }) },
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

