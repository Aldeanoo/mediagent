import { z } from "zod";
import { AssetId, BusinessId, CampaignId, ContentId, DeliverableId, IsoDate, PublicationId, ReportId, RevisionId, RuleId, Sha256, BusinessStyleId, StyleReferenceId } from "./ids.ts";
import { EditPlan, RenderKind } from "./edit-plan.ts";
import { FileLocation, Transcript } from "./media.ts";
import { EditingPreferences } from "./business.ts";

export const Platform = z.enum(["instagram", "facebook", "tiktok", "youtube", "website", "google_business"]);

export const Campaign = z.object({
  id: CampaignId,
  businessId: BusinessId,
  title: z.string(),
  objective: z.string(),
  status: z.enum(["planning", "producing", "in_review", "approved", "scheduled", "done", "archived"]).default("planning"),
  sourceAssetIds: z.array(AssetId).default([]),
  contentIds: z.array(ContentId).default([]),
  createdAt: IsoDate,
  updatedAt: IsoDate,
  version: z.number().int().nonnegative().default(1),
});
export type Campaign = z.infer<typeof Campaign>;

/**
 * Lifecycle of one piece of content. A correction NEVER overwrites an approved revision.
 * draft → in_review → (changes_requested → in_review)* → approved → final_ready → scheduled → published
 */
export const ContentStatus = z.enum(["draft", "rendering", "in_review", "changes_requested", "approved", "final_ready", "scheduled", "published", "rejected"]);
export type ContentStatus = z.infer<typeof ContentStatus>;

export const ContentItem = z.object({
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
  approvedRevisionId: RevisionId.optional(),
  scheduledFor: IsoDate.optional(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
  version: z.number().int().nonnegative().default(1),
});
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

/** One immutable version of a content item: plan + its renders + feedback. */
export const Revision = z.object({
  id: RevisionId,
  contentId: ContentId,
  number: z.number().int().positive(),
  editPlan: EditPlan.optional(),
  renderInputs: RevisionRenderInputs.optional(),
  preview: Deliverable.optional(),
  final: Deliverable.optional(),
  posterPath: z.string().optional(),
  /** up to 10 frames, workspace-relative JPGs — used by the Deska panel */
  storyboardPaths: z.array(z.string()).max(10).default([]),
  /** feedback the user gave ON this revision (leads to revision n+1) */
  feedback: z.string().optional(),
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
