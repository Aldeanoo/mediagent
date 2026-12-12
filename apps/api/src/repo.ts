import {
  AssetId, AttachmentId, Brand, Business, Calendar, Campaign, ContentId, ContentItem, Deliverable, DeliverableId, type Device, type DeviceKind, type DeviceMetadata, type HardwareReport, IsoDate, Job, MediaAsset,
  Notification, Preferences, Revision, RuleAttachmentKind, RuleId, RULE_ATTACHMENT_MIMES, UploadRequestBody, type JobType,
} from "@mos/schemas";
import { z } from "zod";

export const RuleAttachmentRecord = z.object({
  id: AttachmentId,
  ruleId: RuleId,
  fileName: z.string().min(1).max(255),
  objectKey: z.string().min(1).max(512),
  mime: z.enum(RULE_ATTACHMENT_MIMES),
  sizeBytes: z.number().int().positive(),
  kind: RuleAttachmentKind.default("reference"),
  caption: z.string().max(300).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  status: z.enum(["pending", "confirmed", "deleted"]).default("pending"),
  expiresAt: IsoDate,
  confirmedAt: IsoDate.optional(),
});
export type RuleAttachmentRecord = z.infer<typeof RuleAttachmentRecord>;

import { ReferenceBrief, ReferenceFileName, ReferenceUploadMime, StyleReference, StyleReferenceId, DeviceId, JobId } from "@mos/schemas";

export const StyleReferenceRecord = z.object({
  id: StyleReferenceId,
  reference: StyleReference.optional(),
  upload: z.object({ fileName: ReferenceFileName, mime: ReferenceUploadMime, sizeBytes: z.number().int().positive(),
    userBrief: ReferenceBrief, expiresAt: IsoDate }).optional(),
  jobId: JobId.optional(),
  deviceIds: z.array(DeviceId).default([]),
  deletedAt: IsoDate.optional(),
});

export const entities = {
  business: Business, brand: Brand, preferences: Preferences, asset: MediaAsset,
  campaign: Campaign, content: ContentItem, revision: Revision, deliverable: Deliverable,
  job: Job, calendar: Calendar, notification: Notification,
  asset_upload: UploadRequestBody.extend({ id: AssetId, expiresAt: IsoDate }),
  /** Ticket of a video PUT under `deliverable/<id>/<fileName>` that may become the next version of `contentId` only. */
  version_upload: UploadRequestBody.extend({ id: DeliverableId, contentId: ContentId, expiresAt: IsoDate }),
  rule_attachment: RuleAttachmentRecord,
  style_reference: StyleReferenceRecord,
} as const;

export type Entity = keyof typeof entities;
export type EntityData<E extends Entity> = z.output<(typeof entities)[E]>;
export interface Row<E extends Entity> {
  id: string;
  businessId: string;
  version: number;
  updatedAt: string;
  data: EntityData<E>;
}
export type AnyRow = { [E in Entity]: Row<E> & { entity: E } }[Entity];

export interface PendingLink {
  hash: string;
  businessId: string;
  expiresAt: string;
}
export interface LinkedDevice {
  id: string;
  businessId: string;
  name: string;
  kind?: DeviceKind;
  tokenHash: string;
  capabilities?: HardwareReport;
  metadata?: DeviceMetadata;
}

export interface Claim {
  businessIds: string[];
  types: JobType[];
  worker: string;
  leaseSeconds: number;
  capabilities?: HardwareReport;
  metadata?: DeviceMetadata;
}

export interface ListPage {
  after?: string;
  limit: number;
  afterStamp?: string;
  order?: "updatedAt";
  descending?: boolean;
}

export interface Transaction {
  now(): Promise<string>;
  businessIds(userId: string): Promise<string[]>;
  isMember(userId: string, organizationId: string): Promise<boolean>;
  createOrganization(id: string, name: string, userId: string): Promise<void>;
  get<E extends Entity>(entity: E, id: string, lock?: boolean): Promise<Row<E> | undefined>;
  list<E extends Entity>(entity: E, businessIds: string[], since?: string, until?: string, page?: ListPage): Promise<Row<E>[]>;
  latestWebsiteBuildJob(businessId: string): Promise<Row<"job"> | undefined>;
  put<E extends Entity>(entity: E, id: string, businessId: string, data: EntityData<E>, expectedVersion: number | null): Promise<Row<E> | undefined>;
  createJob(job: Job): Promise<Job>;
  claimJob(claim: Claim): Promise<Job | null>;
  heartbeat(job: Row<"job">, progress: number, label: string | undefined, now: string): Promise<Row<"job"> | undefined>;
  device(hash: string): Promise<LinkedDevice | undefined>;
  activeDevice(id: string, businessId: string): Promise<boolean>;
  devices(businessId: string): Promise<Device[]>;
  deviceById(id: string): Promise<(Device & { businessId: string }) | undefined>;
  touchDevice(id: string, businessId: string, patch?: { metadata?: DeviceMetadata }): Promise<void>;
  revokeDevice(id: string): Promise<Device | undefined>;
  addLink(link: PendingLink): Promise<boolean>;
  redeemLink(hash: string, now: string, device: Omit<LinkedDevice, "businessId">): Promise<LinkedDevice | undefined>;
}

export interface Repo {
  run<T>(operation: (tx: Transaction) => Promise<T>, options?: { pull?: boolean }): Promise<T>;
}
