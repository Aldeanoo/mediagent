import { z } from "zod";
import { HardwareReport } from "./engine.ts";
import { BusinessId, DeviceId, IsoDate, JobId, NotificationId, Sha256 } from "./ids.ts";
import { normalizeJobStatus } from "./legacy.ts";

export const JobType = z.enum([
  "import", // register files from an authorized folder (hash + probe)
  "import_path", // preview and index media on a selected linked device
  "intake_batch", // receipt for a browser upload batch
  "proxy", // tone-mapped low-res proxies + posters
  "analyze_reference",
  "delete_reference",
  "contact_sheet", // frames grid for agent vision
  "transcribe", // faster-whisper word timestamps
  "render_preview", // EditPlan -> 720p preview + storyboard
  "render_final", // chosen version -> HQ master
  "import_version", // uploaded finished video -> checked version n+1 with its preview
  "photo_enhance",
  "qa",
  "build_website",
  "analytics_public_sync",
  "report",
]);
export type JobType = z.infer<typeof JobType>;
export const LocalWorkerJobType = JobType.exclude(["import", "intake_batch", "qa", "report"]);

export const JobStatus = z.preprocess(normalizeJobStatus, z.enum(["queued", "analyzing", "processing", "completed", "failed", "cancelled"]));
export type JobStatus = z.infer<typeof JobStatus>;

/** Allowed transitions. Anything else is a bug and must be rejected. */
export const JOB_TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  queued: ["analyzing", "processing", "cancelled", "failed"],
  analyzing: ["processing", "completed", "failed", "cancelled"],
  processing: ["completed", "failed", "cancelled", "queued" /* lease expired → requeue */],
  completed: [],
  failed: ["queued" /* retry */],
  cancelled: [],
};

export function canTransition(from: JobStatus, to: JobStatus): boolean {
  return JOB_TRANSITIONS[from].includes(to);
}

export const ComputeTarget = z.enum(["local", "modal", "colab"]);
export type ComputeTarget = z.infer<typeof ComputeTarget>;

export const JobError = z.object({ code: z.string(), message: z.string(), retryable: z.boolean().default(false) });

export const Job = z.object({
  id: JobId,
  businessId: BusinessId,
  type: JobType,
  status: JobStatus,
  /** 0..1 */
  progress: z.number().min(0).max(1).default(0),
  progressLabel: z.string().optional(),
  compute: ComputeTarget.default("local"),
  /** same key ⇒ same job; prevents double renders/publications */
  idempotencyKey: z.string(),
  attempts: z.number().int().nonnegative().default(0),
  maxAttempts: z.number().int().positive().default(3),
  /** type-specific input; validated by the handler with its own schema */
  input: z.record(z.string(), z.unknown()),
  result: z.record(z.string(), z.unknown()).optional(),
  error: JobError.optional(),
  claimedBy: z.string().optional(),
  leaseUntil: IsoDate.optional(),
  /** e.g. Modal call id, to recover remote results */
  externalRef: z.string().optional(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
  finishedAt: IsoDate.optional(),
  completionReceipt: z.object({ deviceId: DeviceId, digest: Sha256 }).optional(),
});
export type Job = z.infer<typeof Job>;

/** What every long-running tool/API call returns immediately. */
export const JobHandle = z.object({ jobId: JobId, status: JobStatus });
export type JobHandle = z.infer<typeof JobHandle>;

export const WebsiteBuildOutput = z.object({
  projectDir: z.string(),
  distDir: z.string(),
  pages: z.array(z.string()),
  sizeBytes: z.number().int().nonnegative(),
  warnings: z.array(z.string()).default([]),
  builtAt: IsoDate,
});

/** Website paths are relative to the workspace on the building device. */
export const WebsiteBuildResult = WebsiteBuildOutput.extend({
  zipSizeBytes: z.number().int().positive(),
  zipLocation: z.enum(["local", "remote"]),
});
export type WebsiteBuildResult = z.infer<typeof WebsiteBuildResult>;

export const Notification = z.object({
  id: NotificationId,
  businessId: BusinessId,
  jobId: JobId.optional(),
  title: z.string(),
  body: z.string(),
  link: z.string().optional(),
  read: z.boolean().default(false),
  createdAt: IsoDate,
});
export type Notification = z.infer<typeof Notification>;

export const DeviceKind = z.enum(["worker", "extension"]);
export type DeviceKind = z.infer<typeof DeviceKind>;

export const DeviceMetadata = z.object({
  browser: z.string().trim().min(1).max(80).optional(),
  browserVersion: z.string().trim().min(1).max(40).optional(),
  os: z.string().trim().min(1).max(80).optional(),
  platform: z.string().trim().min(1).max(80).optional(),
  extensionVersion: z.string().trim().min(1).max(40).optional(),
  extensionId: z.string().trim().min(1).max(64).optional(),
  userAgent: z.string().trim().min(1).max(320).optional(),
  lastReadAt: IsoDate.optional(),
  lastIngestAt: IsoDate.optional(),
  lastIngestAccepted: z.number().int().nonnegative().optional(),
  workspaceDir: z.string().trim().min(1).max(400).optional(),
  sourceFolders: z.array(z.string().trim().min(1).max(400)).max(20).optional(),
  cliVersion: z.string().trim().min(1).max(40).optional(),
});
export type DeviceMetadata = z.infer<typeof DeviceMetadata>;

export const Device = z.object({
  id: DeviceId,
  name: z.string(),
  kind: DeviceKind.default("worker"),
  /** linked business scope */
  businessIds: z.array(BusinessId),
  workerOnline: z.boolean().default(false),
  pairedAt: IsoDate.optional(),
  lastSeenAt: IsoDate.optional(),
  revokedAt: IsoDate.optional(),
  capabilities: HardwareReport.optional(),
  metadata: DeviceMetadata.optional(),
});
export type Device = z.infer<typeof Device>;
