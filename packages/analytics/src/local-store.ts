import { mkdir } from "node:fs/promises";
import { z } from "zod";
import {
  AnalyticsDailySnapshot,
  AnalyticsPostSnapshot,
  AnalyticsProviderId,
  IntegrationId,
  IntegrationMode,
  IntegrationStatus,
  IsoDate,
  type AnalyticsProviderId as ProviderId,
} from "@mos/schemas";
import { readJsonOr, withLock, writeJson, type Workspace } from "@mos/workspace";
import type { AnalyticsStore, StoredIntegration } from "./types.ts";

const PublicIntegrationRecord = z.object({
  id: IntegrationId,
  businessId: z.string(),
  provider: AnalyticsProviderId,
  status: IntegrationStatus,
  mode: IntegrationMode,
  accountId: z.string().optional(),
  accountHandle: z.string().optional(),
  accountName: z.string().optional(),
  config: z.record(z.string(), z.unknown()).default({}),
  lastSyncAt: IsoDate.optional(),
  lastError: z.string().optional(),
  version: z.number().int().nonnegative().default(1),
  createdAt: IsoDate,
  updatedAt: IsoDate,
});

const SecretMapSchema = z.record(z.string(), z.record(z.string(), z.unknown()));
const SnapshotBundleSchema = z.object({
  daily: z.array(AnalyticsDailySnapshot).default([]),
  posts: z.array(AnalyticsPostSnapshot).default([]),
});

function dailyKey(s: Pick<AnalyticsDailySnapshot, "businessId" | "provider" | "date" | "source" | "reading">): string {
  return `${s.businessId}:${s.provider}:${s.date}:${s.source}:${s.reading ? s.reading.profileUrl + ":" + s.reading.collectedAt : ""}`;
}

function postKey(s: Pick<AnalyticsPostSnapshot, "businessId" | "provider" | "externalId" | "source" | "profileUrl" | "capturedAt">): string {
  return `${s.businessId}:${s.provider}:${s.externalId}:${s.source}:${s.profileUrl ?? ""}:${s.capturedAt.slice(0, 10)}`;
}

/** In-memory AnalyticsStore used by tests and non-persistent dev API instances. */
export class MemoryAnalyticsStore implements AnalyticsStore {
  private integrations = new Map<string, StoredIntegration>();
  private daily = new Map<string, AnalyticsDailySnapshot>();
  private posts = new Map<string, AnalyticsPostSnapshot>();

  private integrationKey(businessId: string, provider: ProviderId) {
    return `${businessId}:${provider}`;
  }

  async listIntegrations(businessId: string): Promise<StoredIntegration[]> {
    return [...this.integrations.values()]
      .filter((row) => row.businessId === businessId)
      .map((row) => structuredClone(row));
  }

  async getIntegration(businessId: string, provider: ProviderId): Promise<StoredIntegration | undefined> {
    const found = this.integrations.get(this.integrationKey(businessId, provider));
    return found ? structuredClone(found) : undefined;
  }

  async upsertIntegration(
    record: Omit<StoredIntegration, "version" | "createdAt" | "updatedAt"> & {
      createdAt?: string;
      updatedAt?: string;
    },
  ): Promise<StoredIntegration> {
    const key = this.integrationKey(record.businessId, record.provider);
    const prev = this.integrations.get(key);
    const now = record.updatedAt ?? new Date().toISOString();
    const saved: StoredIntegration = {
      ...record,
      id: prev?.id ?? record.id,
      version: (prev?.version ?? 0) + 1,
      createdAt: prev?.createdAt ?? record.createdAt ?? now,
      updatedAt: now,
    };
    this.integrations.set(key, structuredClone(saved));
    return structuredClone(saved);
  }

  async deleteIntegration(businessId: string, provider: ProviderId): Promise<void> {
    this.integrations.delete(this.integrationKey(businessId, provider));
  }

  async listDailySnapshots(businessId: string, sinceDate?: string, untilDate?: string): Promise<AnalyticsDailySnapshot[]> {
    return [...this.daily.values()]
      .filter((row) => row.businessId === businessId && (!sinceDate || row.date >= sinceDate) && (!untilDate || row.date <= untilDate))
      .sort((a, b) => a.date.localeCompare(b.date) || a.provider.localeCompare(b.provider))
      .map((row) => structuredClone(row));
  }

  async upsertDailySnapshots(snapshots: AnalyticsDailySnapshot[]): Promise<number> {
    for (const snap of snapshots) {
      const parsed = AnalyticsDailySnapshot.parse(snap);
      this.daily.set(dailyKey(parsed), parsed);
    }
    return snapshots.length;
  }

  async listPostSnapshots(businessId: string): Promise<AnalyticsPostSnapshot[]> {
    return [...this.posts.values()]
      .filter((row) => row.businessId === businessId)
      .sort((a, b) => (b.views ?? b.reach ?? 0) - (a.views ?? a.reach ?? 0))
      .map((row) => structuredClone(row));
  }

  async upsertPostSnapshots(snapshots: AnalyticsPostSnapshot[]): Promise<number> {
    for (const snap of snapshots) {
      const parsed = AnalyticsPostSnapshot.parse(snap);
      this.posts.set(postKey(parsed), parsed);
    }
    return snapshots.length;
  }
}

/**
 * Local workspace persistence (`workspaces/<slug>/analytics/`).
 * Public metadata lives in `integrations.json`, normalized metrics in `snapshots.json`,
 * and tokens/keys live strictly in `integrations.secret.json`.
 */
export class LocalWorkspaceAnalyticsStore implements AnalyticsStore {
  constructor(private readonly ws: Workspace) {}

  private integrationsPath() {
    return this.ws.p("analytics", "integrations.json");
  }
  private secretsPath() {
    return this.ws.p("analytics", "integrations.secret.json");
  }
  private snapshotsPath() {
    return this.ws.p("analytics", "snapshots.json");
  }

  private async ensureDir() {
    await mkdir(this.ws.p("analytics"), { recursive: true });
  }

  async listIntegrations(businessId: string): Promise<StoredIntegration[]> {
    const records = await readJsonOr(this.integrationsPath(), z.array(PublicIntegrationRecord), []);
    const secrets = await readJsonOr(this.secretsPath(), SecretMapSchema, {});
    return records
      .filter((r) => r.businessId === businessId)
      .map((r) => ({ ...r, secrets: secrets[r.provider] ?? {} }));
  }

  async getIntegration(businessId: string, provider: ProviderId): Promise<StoredIntegration | undefined> {
    return (await this.listIntegrations(businessId)).find((r) => r.provider === provider);
  }

  async upsertIntegration(
    record: Omit<StoredIntegration, "version" | "createdAt" | "updatedAt"> & {
      createdAt?: string;
      updatedAt?: string;
    },
  ): Promise<StoredIntegration> {
    await this.ensureDir();
    return withLock(this.integrationsPath(), async () => {
      const records = await readJsonOr(this.integrationsPath(), z.array(PublicIntegrationRecord), []);
      const secrets = await readJsonOr(this.secretsPath(), SecretMapSchema, {});
      const prev = records.find((r) => r.businessId === record.businessId && r.provider === record.provider);
      const now = record.updatedAt ?? new Date().toISOString();
      const { secrets: nextSecrets, ...publicFields } = record;
      const savedPublic = PublicIntegrationRecord.parse({
        ...publicFields,
        id: prev?.id ?? record.id,
        version: (prev?.version ?? 0) + 1,
        createdAt: prev?.createdAt ?? record.createdAt ?? now,
        updatedAt: now,
      });
      const updatedList = prev
        ? records.map((r) => (r.businessId === record.businessId && r.provider === record.provider ? savedPublic : r))
        : [...records, savedPublic];
      secrets[record.provider] = nextSecrets;
      await writeJson(this.integrationsPath(), updatedList);
      await writeJson(this.secretsPath(), secrets);
      return { ...savedPublic, secrets: nextSecrets };
    });
  }

  async deleteIntegration(businessId: string, provider: ProviderId): Promise<void> {
    await this.ensureDir();
    await withLock(this.integrationsPath(), async () => {
      const records = await readJsonOr(this.integrationsPath(), z.array(PublicIntegrationRecord), []);
      const secrets = await readJsonOr(this.secretsPath(), SecretMapSchema, {});
      await writeJson(
        this.integrationsPath(),
        records.filter((r) => !(r.businessId === businessId && r.provider === provider)),
      );
      delete secrets[provider];
      await writeJson(this.secretsPath(), secrets);
    });
  }

  async listDailySnapshots(businessId: string, sinceDate?: string, untilDate?: string): Promise<AnalyticsDailySnapshot[]> {
    const bundle = await readJsonOr(this.snapshotsPath(), SnapshotBundleSchema, { daily: [], posts: [] });
    return bundle.daily
      .filter((r) => r.businessId === businessId && (!sinceDate || r.date >= sinceDate) && (!untilDate || r.date <= untilDate))
      .sort((a, b) => a.date.localeCompare(b.date) || a.provider.localeCompare(b.provider));
  }

  async upsertDailySnapshots(snapshots: AnalyticsDailySnapshot[]): Promise<number> {
    await this.ensureDir();
    return withLock(this.snapshotsPath(), async () => {
      const bundle = await readJsonOr(this.snapshotsPath(), SnapshotBundleSchema, { daily: [], posts: [] });
      const map = new Map(bundle.daily.map((item) => [dailyKey(item), item]));
      for (const snap of snapshots) {
        const parsed = AnalyticsDailySnapshot.parse(snap);
        map.set(dailyKey(parsed), parsed);
      }
      await writeJson(this.snapshotsPath(), { daily: [...map.values()], posts: bundle.posts });
      return snapshots.length;
    });
  }

  async listPostSnapshots(businessId: string): Promise<AnalyticsPostSnapshot[]> {
    const bundle = await readJsonOr(this.snapshotsPath(), SnapshotBundleSchema, { daily: [], posts: [] });
    return bundle.posts
      .filter((r) => r.businessId === businessId)
      .sort((a, b) => (b.views ?? b.reach ?? 0) - (a.views ?? a.reach ?? 0));
  }

  async upsertPostSnapshots(snapshots: AnalyticsPostSnapshot[]): Promise<number> {
    await this.ensureDir();
    return withLock(this.snapshotsPath(), async () => {
      const bundle = await readJsonOr(this.snapshotsPath(), SnapshotBundleSchema, { daily: [], posts: [] });
      const map = new Map(bundle.posts.map((item) => [postKey(item), item]));
      for (const snap of snapshots) {
        const parsed = AnalyticsPostSnapshot.parse(snap);
        map.set(postKey(parsed), parsed);
      }
      await writeJson(this.snapshotsPath(), { daily: bundle.daily, posts: [...map.values()] });
      return snapshots.length;
    });
  }
}
