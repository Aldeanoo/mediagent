import { z } from "zod";
import { RevisionMode } from "./edit-plan.ts";

/**
 * Compact state the agent pushes into the Deska Community Panel via Panel Actions.
 * The panel has the `agent` permission ⇒ NO network: everything it shows arrives here,
 * and videos are files the agent copied into the panel package folder (media/<file>.mp4).
 *
 * Deska action schema limits (keep in sync with apps/deska-panel/panel.json):
 * strings need maxLength ≤ 4000, arrays maxItems ≤ 100, objects ≤ 32 props, nesting ≤ 4,
 * no oneOf/$ref/pattern. That's why these shapes are flat.
 */
export const PanelContentCard = z.object({
  contentId: z.string().max(40),
  title: z.string().max(120),
  status: z.string().max(30),
  /** number of the current version, the one the card shows */
  revision: z.number().int(),
  revisionId: z.string().max(40).optional(),
  inUseRevisionId: z.string().max(40).optional(),
  /** chosen version whose HQ render is not ready */
  pendingUseRevisionId: z.string().max(40).optional(),
  /** HQ render of the pending version: "preparing" while it may still finish, "failed" when only the person can retry */
  highQuality: z.enum(["preparing", "failed"]).optional(),
  /** the current version is an uploaded video: it cannot be edited, only used or replaced by another version */
  uploaded: z.boolean().optional(),
  /** uploaded version only: its warnings and the conversion notice, one per line */
  uploadNotes: z.string().max(1000).optional(),
  /** uploaded version only: number of the latest generated version another version starts from; absent when there is none */
  planBase: z.number().int().optional(),
  /** an uploaded video is being processed into the next version; the card still shows the current one */
  processingUpload: z.boolean().optional(),
  /** relative to the panel package root, e.g. "media/cnt_xxx-r2.mp4" */
  videoFile: z.string().max(200).optional(),
  posterFile: z.string().max(200).optional(),
  storyboardFiles: z.array(z.string().max(200)).max(10).default([]),
  caption: z.string().max(2000).optional(),
  qaSummary: z.string().max(500).optional(),
  styleName: z.string().max(120).optional(),
  styleSummary: z.string().max(200).optional(),
  updatedAt: z.string().max(40),
});
export type PanelContentCard = z.infer<typeof PanelContentCard>;

export const PanelJob = z.object({
  jobId: z.string().max(40),
  type: z.string().max(30),
  status: z.string().max(30),
  progress: z.number().min(0).max(1),
  label: z.string().max(200).optional(),
});
export type PanelJob = z.infer<typeof PanelJob>;

export const PanelWebsiteState = z.object({
  businessId: z.string().max(40),
  jobId: PanelJob.shape.jobId,
  createdAt: z.string().max(40),
  status: PanelJob.shape.status,
  localPath: z.string().max(1024).optional(),
  sizeBytes: z.number().int().nonnegative().optional(),
  posterFile: z.string().max(200).optional(),
  error: z.string().max(400).optional(),
});
export type PanelWebsiteState = z.infer<typeof PanelWebsiteState>;

const panelId = z.string().max(40);
const intakeItem = z.object({ id: panelId, name: z.string().max(255) });
export const PanelIntakeCatalog = z.object({
  businessId: panelId, campaigns: z.array(intakeItem).max(30), assets: z.array(intakeItem).max(100),
  devices: z.array(intakeItem.extend({ online: z.boolean() })).max(20).optional(),
});
export const PanelIntakePreview = z.object({
  businessId: panelId, requestId: panelId, previewJobId: panelId.optional(),
  manifest: z.string().max(64).optional(), total: z.number().int().min(0).optional(),
  files: z.array(z.object({
    name: z.string().max(255), sizeBytes: z.number().int().min(0), durationSec: z.number().min(0).optional(),
  })).max(30).optional(),
  error: z.string().max(400).optional(),
});
export const PanelIntakeBatch = z.object({
  businessId: panelId, requestId: panelId, label: z.string().max(255), assetIds: z.array(panelId).max(100),
  total: z.number().int().min(0), status: z.enum(["processing", "completed", "failed"]), progress: z.number().min(0).max(1),
  message: z.string().max(300).optional(),
});

export const PanelSnapshot = z.object({
  business: z.object({ id: z.string().max(40), name: z.string().max(80), isExample: z.boolean() }),
  inventory: z.object({ videos: z.number().int(), photos: z.number().int(), analyzed: z.number().int(), totalMinutes: z.number() }),
  contents: z.array(PanelContentCard).max(50),
  jobs: z.array(PanelJob).max(30),
  rules: z.array(z.object({ id: z.string().max(40), text: z.string().max(300), source: z.string().max(20) })).max(50),
  calendar: z.array(z.object({ date: z.string().max(40), contentId: z.string().max(40), platform: z.string().max(20), status: z.string().max(20) })).max(60),
  stylesCount: z.number().int().nonnegative().optional(),
  updatedAt: z.string().max(40),
});
export type PanelSnapshot = z.infer<typeof PanelSnapshot>;

/** Style metadata for the agent reading a snapshot. */
export const PanelStyleSummary = z.object({
  stylesCount: z.number().int().nonnegative(),
  contents: z.array(z.object({
    contentId: PanelContentCard.shape.contentId,
    styleName: z.string().max(120),
    styleSummary: z.string().max(200).optional(),
  })).max(50),
});
export type PanelStyleSummary = z.infer<typeof PanelStyleSummary>;

/**
 * Transport shape for the `set_snapshot` panel action: Deska refuses schemas nested deeper
 * than 4 levels, so cards travel without `storyboardFiles` (sent afterwards with `upsert_content`).
 */
export const PanelSnapshotInput = PanelSnapshot.extend({ contents: z.array(PanelContentCard.omit({ storyboardFiles: true })).max(50) });
export type PanelSnapshotInput = z.infer<typeof PanelSnapshotInput>;

/**
 * User decisions taken INSIDE the panel (use a version / request changes / upload a video) are queued in
 * deska.storage under "pendingDecisions" and read by the agent with the
 * `get_pending_decisions` read action, then executed through the core MCP tools.
 */
export const PanelDecision = z.object({
  contentId: z.string().max(40),
  revision: z.number().int(),
  decision: z.enum(["use_revision", "request_changes", "upload_version"]),
  /**
   * "upload_version" only: absolute path of the video on the computer running the agent.
   * Bounded so that a page of panel decisions with full feedback still fits Deska's 64 KiB answer.
   */
  path: z.string().max(512).optional(),
  /** where the requested changes go; "new" when absent */
  mode: RevisionMode.optional(),
  feedback: z.string().max(2000).optional(),
  /** "Guardar como regla" checkbox in the panel (Q21) */
  learnRule: z.boolean().optional(),
  at: z.string().max(40),
});
export type PanelDecision = z.infer<typeof PanelDecision>;
