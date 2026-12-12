import { z } from "zod";
import { AssetId, BusinessId, CampaignId, ContentId, DeliverableId, IsoDate, PublicationId, ReportId, RevisionId, RuleId, Sha256, BusinessStyleId, StyleReferenceId } from "./ids.ts";
import { EditPlan, RenderKind, RevisionMode } from "./edit-plan.ts";
import { FileLocation, Transcript } from "./media.ts";
import { EditingPreferences } from "./business.ts";
import { normalizeCampaignStatus, normalizeContent, normalizeContentStatus } from "./legacy.ts";
import { MAX_VERSION_UPLOAD_BYTES, RevisionUpload, UploadIssue } from "./version-upload.ts";

export const Platform = z.enum(["instagram", "facebook", "tiktok", "youtube", "website", "google_business"]);

export const Campaign = z.object({
  id: CampaignId,
  businessId: BusinessId,
  title: z.string(),
  objective: z.string(),
  status: z.preprocess(normalizeCampaignStatus, z.enum(["planning", "producing", "scheduled", "done", "archived"])).default("planning"),
  sourceAssetIds: z.array(AssetId).default([]),
  contentIds: z.array(ContentId).default([]),
  createdAt: IsoDate,
  updatedAt: IsoDate,
  version: z.number().int().nonnegative().default(1),
});
export type Campaign = z.infer<typeof Campaign>;

/**
 * What can be done with the CURRENT version. Which version is in use is a separate fact (`inUseRevisionId`).
 * draft: it has no verified preview. rendering: its preview is queued or running. ready: its preview passed QA.
 * An HQ render never changes it.
 */
export const ContentStatus = z.preprocess(normalizeContentStatus, z.enum(["draft", "rendering", "ready"]));
export type ContentStatus = z.infer<typeof ContentStatus>;

/** Plain object behind `ContentItem`, for schemas that pick fields. Parse stored records with `ContentItem`. */
export const ContentItemFields = z.object({
  id: ContentId,
  businessId: BusinessId,
  campaignId: CampaignId,
  kind: z.enum(["reel", "photo", "carousel", "story", "post"]),
  title: z.string(),
  concept: z.string().optional(),
  styleReferenceId: StyleReferenceId.optional(),
  styleId: BusinessStyleId.optional(),
  sourceAssetIds: z.array(AssetId).optional(),
  platforms: z.array(Platform).default([]),
  copy: z.object({ caption: z.string().default(""), hashtags: z.array(z.string()).default([]) }).default({ caption: "", hashtags: [] }),
  status: ContentStatus.default("draft"),
  currentRevisionId: RevisionId.optional(),
  /** the version the business uses: website, calendar and deliveries read only this one */
  inUseRevisionId: RevisionId.optional(),
  /** chosen version whose HQ render is not ready; it replaces the one in use when the render succeeds */
  pendingUseRevisionId: RevisionId.optional(),
  scheduledFor: IsoDate.optional(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
  version: z.number().int().nonnegative().default(1),
});
/** Accepts records stored before versions in use and returns them in the current shape. */
export const ContentItem = Object.assign(z.preprocess(normalizeContent, ContentItemFields), { shape: ContentItemFields.shape });
export type ContentItem = z.infer<typeof ContentItem>;

export const QaCheck = z.object({
  name: z.string(),
  passed: z.boolean(),
  severity: z.enum(["blocker", "warning", "info"]).default("blocker"),
  detail: z.string().optional(),
  ruleId: RuleId.optional(),
});
export const QaReport = z.object({
  passed: z.boolean(),
  checks: z.array(QaCheck),
  /** checks were made against these exact bytes */
  fileSha256: Sha256.optional(),
  at: IsoDate,
});
export type QaReport = z.infer<typeof QaReport>;

/** A rendered file (preview or final). Workspace-relative path and/or R2 key. */
export const Deliverable = z.object({
  id: DeliverableId,
  revisionId: RevisionId,
  kind: RenderKind,
  path: z.string().optional(),
  objectKey: z.string().optional(),
  location: FileLocation.default("local"),
  mime: z.string().default("video/mp4"),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  durationSec: z.number().nonnegative().optional(),
  sizeBytes: z.number().int().nonnegative(),
  sha256: Sha256,
  encoder: z.string().optional(),
  renderSeconds: z.number().nonnegative().optional(),
  qa: QaReport.optional(),
  renderInputsSha256: Sha256.optional(),
  createdAt: IsoDate,
});
export type Deliverable = z.infer<typeof Deliverable>;

/** Portable inputs fixed before a preview starts. File locations are resolved on the rendering device. */
export const RevisionRenderInputs = z.object({
  schemaVersion: z.literal(1),
  planSha256: Sha256,
  preferencesVersion: z.number().int().nonnegative(),
  editing: EditingPreferences,
  assets: z.array(z.object({ assetId: AssetId, sha256: Sha256, transcript: Transcript.nullable() })).min(1),
  closingCardSha256: Sha256.optional(),
  musicSha256: Sha256.optional(),
});
export type RevisionRenderInputs = z.infer<typeof RevisionRenderInputs>;

/** Input of `render_preview` and `render_final` jobs. */
export const RenderJobInput = z.object({
  contentId: ContentId,
  revisionId: RevisionId,
  mode: RevisionMode.default("new"),
  /** "replace" only: they become the version's plan and inputs when the render succeeds, never before */
  plan: EditPlan.optional(),
  renderInputs: RevisionRenderInputs.optional(),
  /** "replace" only: preview the version had when the rework was requested. Another one means it changed since. */
  replacesPreviewId: DeliverableId.optional(),
  /** `render_final` only: digest of the inputs the person chose. A reworked version no longer matches. */
  renderInputsSha256: Sha256.optional(),
});
export type RenderJobInput = z.infer<typeof RenderJobInput>;

/** Input of an `import_version` job: a finished video that becomes the next version of a content. */
export const ImportVersionJobInput = z.object({
  contentId: ContentId,
  /** a path on the device that runs the job, or the storage key of a browser upload */
  source: z.discriminatedUnion("location", [
    z.object({ location: z.literal("local"), path: z.string().min(1).max(4096) }),
    z.object({ location: z.literal("remote"), objectKey: z.string().min(1).max(512) }),
  ]),
  fileName: z.string().min(1).max(255),
  sizeBytes: z.number().int().positive().max(MAX_VERSION_UPLOAD_BYTES),
  /** Object limit of a remote version upload at confirmation. Local and older jobs may omit it. */
  maxFinalBytes: z.number().int().positive().max(MAX_VERSION_UPLOAD_BYTES).optional(),
  /** of the file when it was chosen; other bytes later mean it changed */
  sha256: Sha256,
});
export type ImportVersionJobInput = z.infer<typeof ImportVersionJobInput>;

/**
 * What a worker reports when an `import_version` job of a browser upload succeeds. The deliverables carry no
 * `revisionId`: the API creates the version with both of them in one step. The final file is the uploaded object
 * itself unless `converted` or `remuxed` (see `keptAsUploaded`).
 */
export const ImportVersionJobResult = z.object({
  converted: z.boolean(),
  remuxed: z.boolean().default(false),
  sourceCodec: z.string().max(40).optional(),
  warnings: z.array(UploadIssue).max(10),
  final: Deliverable.omit({ revisionId: true }),
  preview: Deliverable.omit({ revisionId: true }),
  posterPath: z.string().optional(),
  storyboardPaths: z.array(z.string()).max(10).optional(),
});
export type ImportVersionJobResult = z.infer<typeof ImportVersionJobResult>;

/** How a version was made: rendered here from an edit plan, or uploaded as a finished video. */
export const RevisionOrigin = z.enum(["generated", "upload"]);
export type RevisionOrigin = z.infer<typeof RevisionOrigin>;

/**
 * One version of a content item: plan + its renders + feedback.
 * Only the current version can be reworked, and never while it is in use or pending use.
 * An uploaded version has no plan: `final` is the published file and `preview` its light copy, both verified.
 */
export const Revision = z.object({
  id: RevisionId,
  contentId: ContentId,
  number: z.number().int().positive(),
  origin: RevisionOrigin.default("generated"),
  /** only for `origin: "upload"` */
  upload: RevisionUpload.optional(),
  editPlan: EditPlan.optional(),
  renderInputs: RevisionRenderInputs.optional(),
  preview: Deliverable.optional(),
  /** HQ file, rendered when the version is chosen */
  final: Deliverable.optional(),
  posterPath: z.string().optional(),
  /** up to 10 frames, workspace-relative JPGs — used by the Deska panel */
  storyboardPaths: z.array(z.string()).max(10).default([]),
  /** latest feedback the user gave ON this version */
  feedback: z.string().optional(),
  /** earlier feedback on this version, oldest first */
  previousFeedback: z.array(z.string()).default([]),
  /** rules learned from that feedback */
  learnedRuleIds: z.array(RuleId).default([]),
  createdAt: IsoDate,
});
export type Revision = z.infer<typeof Revision>;

export const Publication = z.object({
  id: PublicationId,
  contentId: ContentId,
  revisionId: RevisionId,
  platform: Platform,
  scheduledFor: IsoDate,
  status: z.enum(["prepared", "awaiting_confirmation", "scheduled", "published", "failed"]),
  /** Only set when the PLATFORM confirmed it; never assumed */
  externalConfirmation: z.string().optional(),
  idempotencyKey: z.string(),
});
export type Publication = z.infer<typeof Publication>;

/** workspaces/<slug>/calendar.json */
export const CalendarEntry = z.object({
  date: IsoDate,
  contentId: ContentId,
  platform: Platform,
  format: z.string(),
  status: z.enum(["proposed", "confirmed", "published"]).default("proposed"),
  note: z.string().optional(),
});
export const Calendar = z.object({ businessId: BusinessId, entries: z.array(CalendarEntry).default([]), version: z.number().int().default(1) });
export type Calendar = z.infer<typeof Calendar>;

export const Report = z.object({
  id: ReportId,
  businessId: BusinessId,
  kind: z.enum(["batch", "campaign", "analytics", "growth"]),
  title: z.string(),
  periodStart: IsoDate.optional(),
  periodEnd: IsoDate.optional(),
  markdownPath: z.string(),
  /** each metric names its source and date — no invented numbers */
  metrics: z.array(z.object({ name: z.string(), value: z.number(), source: z.string(), at: IsoDate })).default([]),
  recommendations: z.array(z.string()).default([]),
  createdAt: IsoDate,
});
export type Report = z.infer<typeof Report>;
