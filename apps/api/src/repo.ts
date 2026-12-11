import {
  Brand, Business, Calendar, Campaign, ContentItem, Deliverable, Job, MediaAsset,
  Notification, Preferences, Revision, type JobType,
} from "@mos/schemas";
import { z } from "zod";

export const entities = {
  business: Business, brand: Brand, preferences: Preferences, asset: MediaAsset,
  campaign: Campaign, content: ContentItem, revision: Revision, deliverable: Deliverable,
  job: Job, calendar: Calendar, notification: Notification,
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
  tokenHash: string;
}

export interface DeviceRecord {
  id: string;
  businessId: string;
  name: string;
  revokedAt?: string;
  lastSeenAt?: string;
}

export interface Claim {
  businessIds: string[];
  types: JobType[];
  worker: string;
  leaseSeconds: number;
}

export interface Transaction {
  now(): Promise<string>;
  businessIds(userId: string): Promise<string[]>;
  isMember(userId: string, organizationId: string): Promise<boolean>;
  createOrganization(id: string, name: string, userId: string): Promise<void>;
  get<E extends Entity>(entity: E, id: string, lock?: boolean): Promise<Row<E> | undefined>;
  list<E extends Entity>(entity: E, businessIds: string[], since?: string, until?: string): Promise<Row<E>[]>;
  put<E extends Entity>(entity: E, id: string, businessId: string, data: EntityData<E>, expectedVersion: number | null): Promise<Row<E> | undefined>;
  createJob(job: Job): Promise<Job>;
  claimJob(claim: Claim): Promise<Job | null>;
  heartbeat(job: Row<"job">, progress: number, label: string | undefined, now: string): Promise<Row<"job"> | undefined>;
  device(hash: string): Promise<LinkedDevice | undefined>;
  addLink(link: PendingLink): Promise<boolean>;
  redeemLink(hash: string, now: string, device: Omit<LinkedDevice, "businessId">): Promise<LinkedDevice | undefined>;
  listDevices(businessIds: string[]): Promise<DeviceRecord[]>;
  revokeDevice(id: string, now: string): Promise<DeviceRecord | undefined>;
}

export interface Repo {
  run<T>(operation: (tx: Transaction) => Promise<T>, options?: { pull?: boolean }): Promise<T>;
}
