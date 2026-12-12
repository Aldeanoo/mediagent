import type { SupabaseClient } from "@supabase/supabase-js";
import pg from "pg";
import {
  AnalyticsDailySnapshot,
  AnalyticsPostSnapshot,
  type AnalyticsProviderId,
} from "@mos/schemas";
import type { AnalyticsStore, StoredIntegration } from "@mos/analytics";

interface IntegrationDbRow {
  id: string;
  business_id: string;
  provider: AnalyticsProviderId;
  status: StoredIntegration["status"];
  mode: StoredIntegration["mode"];
  account_id: string | null;
  account_handle: string | null;
  account_name: string | null;
  config: Record<string, unknown> | null;
  secrets: Record<string, unknown> | null;
  last_sync_at: string | Date | null;
  last_error: string | null;
  version: number;
  created_at: string | Date;
  updated_at: string | Date;
}

interface DailyDbRow {
  id: string;
  business_id: string;
  provider: AnalyticsProviderId;
  source: AnalyticsDailySnapshot["source"];
  snapshot_date: string | Date;
  reading: unknown;
  followers: number | null;
  reach: number | null;
  impressions: number | null;
  views: number | null;
  interactions: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  retention_pct: string | number | null;
  captured_at: string | Date;
}

interface PostDbRow {
  id: string;
  business_id: string;
  content_id: string | null;
  provider: AnalyticsPostSnapshot["provider"];
  source: AnalyticsPostSnapshot["source"];
  external_id: string;
  profile_url: string;
  is_own: boolean | null;
  post_type: AnalyticsPostSnapshot["type"] | null;
  title: string;
  url: string | null;
  published_at: string | Date | null;
  reach: number | null;
  impressions: number | null;
  views: number | null;
  interactions: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  retention_pct: string | number | null;
  avg_watch_sec: string | number | null;
  captured_at: string | Date;
}

const toIso = (val: string | Date | null): string | undefined =>
  val ? (val instanceof Date ? val.toISOString() : new Date(val).toISOString()) : undefined;

const toDay = (val: string | Date): string =>
  val instanceof Date ? val.toISOString().slice(0, 10) : String(val).slice(0, 10);

const toNum = (val: string | number | null): number | undefined =>
  val === null || val === undefined ? undefined : Number(val);

function decodeIntegration(row: IntegrationDbRow): StoredIntegration {
  return {
    id: row.id,
    businessId: row.business_id,
    provider: row.provider,
    status: row.status,
    mode: row.mode,
    accountId: row.account_id ?? undefined,
    accountHandle: row.account_handle ?? undefined,
    accountName: row.account_name ?? undefined,
    config: row.config ?? {},
    secrets: row.secrets ?? {},
    lastSyncAt: toIso(row.last_sync_at),
    lastError: row.last_error ?? undefined,
    version: row.version,
    createdAt: toIso(row.created_at)!,
    updatedAt: toIso(row.updated_at)!,
  };
}

function decodeDaily(row: DailyDbRow): AnalyticsDailySnapshot {
  return AnalyticsDailySnapshot.parse({
    id: row.id,
    businessId: row.business_id,
    provider: row.provider,
    source: row.source,
    date: toDay(row.snapshot_date),
    reading: row.reading ?? undefined,
    followers: toNum(row.followers),
    reach: toNum(row.reach),
    impressions: toNum(row.impressions),
    views: toNum(row.views),
    interactions: toNum(row.interactions),
    likes: toNum(row.likes),
    comments: toNum(row.comments),
    shares: toNum(row.shares),
    saves: toNum(row.saves),
    retentionPct: toNum(row.retention_pct),
    capturedAt: toIso(row.captured_at)!,
  });
}

function decodePost(row: PostDbRow): AnalyticsPostSnapshot {
  return AnalyticsPostSnapshot.parse({
    id: row.id,
    businessId: row.business_id,
    contentId: row.content_id ?? undefined,
    provider: row.provider,
    source: row.source,
    externalId: row.external_id,
    profileUrl: row.profile_url || undefined,
    isOwn: row.is_own ?? undefined,
    type: row.post_type ?? undefined,
    title: row.title,
    url: row.url ?? undefined,
    publishedAt: toIso(row.published_at),
    reach: toNum(row.reach),
    impressions: toNum(row.impressions),
    views: toNum(row.views),
    interactions: toNum(row.interactions),
    likes: toNum(row.likes),
    comments: toNum(row.comments),
    shares: toNum(row.shares),
    saves: toNum(row.saves),
    retentionPct: toNum(row.retention_pct),
    avgWatchSec: toNum(row.avg_watch_sec),
    capturedAt: toIso(row.captured_at)!,
  });
}

export class PostgresAnalyticsStore implements AnalyticsStore {
  private pool: pg.Pool;

  constructor(connectionString: string, options?: { max?: number }) {
    this.pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 8_000, max: options?.max ?? 4 });
  }

  async listIntegrations(businessId: string): Promise<StoredIntegration[]> {
    const { rows } = await this.pool.query<IntegrationDbRow>(
      "select * from public.analytics_integrations where business_id = $1 order by provider",
      [businessId],
    );
    return rows.map(decodeIntegration);
  }

  async getIntegration(businessId: string, provider: AnalyticsProviderId): Promise<StoredIntegration | undefined> {
    const { rows } = await this.pool.query<IntegrationDbRow>(
      "select * from public.analytics_integrations where business_id = $1 and provider = $2",
      [businessId, provider],
    );
    return rows[0] ? decodeIntegration(rows[0]) : undefined;
  }

  async upsertIntegration(
    record: Omit<StoredIntegration, "version" | "createdAt" | "updatedAt"> & {
      createdAt?: string;
      updatedAt?: string;
    },
  ): Promise<StoredIntegration> {
    const { rows } = await this.pool.query<IntegrationDbRow>(
      `insert into public.analytics_integrations
         (id, business_id, provider, status, mode, account_id, account_handle, account_name, config, secrets, last_sync_at, last_error)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12)
       on conflict (business_id, provider) do update set
         status = excluded.status,
         mode = excluded.mode,
         account_id = excluded.account_id,
         account_handle = excluded.account_handle,
         account_name = excluded.account_name,
         config = excluded.config,
         secrets = excluded.secrets,
         last_sync_at = excluded.last_sync_at,
         last_error = excluded.last_error,
         version = public.analytics_integrations.version + 1,
         updated_at = clock_timestamp()
       returning *`,
      [
        record.id,
        record.businessId,
        record.provider,
        record.status,
        record.mode,
        record.accountId ?? null,
        record.accountHandle ?? null,
        record.accountName ?? null,
        JSON.stringify(record.config ?? {}),
        JSON.stringify(record.secrets ?? {}),
        record.lastSyncAt ?? null,
        record.lastError ?? null,
      ],
    );
    return decodeIntegration(rows[0]!);
  }

  async deleteIntegration(businessId: string, provider: AnalyticsProviderId): Promise<void> {
    await this.pool.query(
      "delete from public.analytics_integrations where business_id = $1 and provider = $2",
      [businessId, provider],
    );
  }

  async listDailySnapshots(businessId: string, sinceDate?: string, untilDate?: string): Promise<AnalyticsDailySnapshot[]> {
    const { rows } = await this.pool.query<DailyDbRow>(
      `select * from public.analytics_daily_snapshots
       where business_id = $1
         and ($2::date is null or snapshot_date >= $2::date)
         and ($3::date is null or snapshot_date <= $3::date)
       order by snapshot_date asc, provider asc`,
      [businessId, sinceDate ?? null, untilDate ?? null],
    );
    return rows.map(decodeDaily);
  }

  async upsertDailySnapshots(snapshots: AnalyticsDailySnapshot[]): Promise<number> {
    for (const s of snapshots) {
      await this.pool.query(
        `insert into public.analytics_daily_snapshots
           (id, business_id, provider, source, snapshot_date, followers, reach, impressions, views, interactions, likes, comments, shares, saves, retention_pct, captured_at, profile_key, reading)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         on conflict (business_id, provider, snapshot_date, source, profile_key) do update set
           reading = excluded.reading,
           followers = coalesce(excluded.followers, public.analytics_daily_snapshots.followers),
           reach = coalesce(excluded.reach, public.analytics_daily_snapshots.reach),
           impressions = coalesce(excluded.impressions, public.analytics_daily_snapshots.impressions),
           views = coalesce(excluded.views, public.analytics_daily_snapshots.views),
           interactions = coalesce(excluded.interactions, public.analytics_daily_snapshots.interactions),
           likes = coalesce(excluded.likes, public.analytics_daily_snapshots.likes),
           comments = coalesce(excluded.comments, public.analytics_daily_snapshots.comments),
           shares = coalesce(excluded.shares, public.analytics_daily_snapshots.shares),
           saves = coalesce(excluded.saves, public.analytics_daily_snapshots.saves),
           retention_pct = coalesce(excluded.retention_pct, public.analytics_daily_snapshots.retention_pct),
           captured_at = excluded.captured_at,
           updated_at = clock_timestamp()`,
        [
          s.id, s.businessId, s.provider, s.source, s.date,
          s.followers ?? null, s.reach ?? null, s.impressions ?? null, s.views ?? null,
          s.interactions ?? null, s.likes ?? null, s.comments ?? null, s.shares ?? null,
          s.saves ?? null, s.retentionPct ?? null, s.capturedAt, s.reading ? s.reading.profileUrl + ":" + s.reading.collectedAt : "", s.reading ?? null,
        ],
      );
    }
    return snapshots.length;
  }

  async listPostSnapshots(businessId: string): Promise<AnalyticsPostSnapshot[]> {
    const { rows } = await this.pool.query<PostDbRow>(
      "select * from public.analytics_post_snapshots where business_id = $1 order by coalesce(views, reach, 0) desc, published_at desc nulls last",
      [businessId],
    );
    return rows.map(decodePost);
  }

  async upsertPostSnapshots(snapshots: AnalyticsPostSnapshot[]): Promise<number> {
    for (const s of snapshots) {
      await this.pool.query(
        `insert into public.analytics_post_snapshots
           (id, business_id, content_id, provider, source, external_id, title, url, published_at, reach, impressions, views, interactions, likes, comments, shares, saves, retention_pct, avg_watch_sec, captured_at, profile_url, is_own, collected_date, post_type)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
         on conflict (business_id, provider, external_id, source, profile_url, collected_date) do update set
           is_own = excluded.is_own,
           post_type = excluded.post_type,
           content_id = coalesce(excluded.content_id, public.analytics_post_snapshots.content_id),
           title = excluded.title,
           url = coalesce(excluded.url, public.analytics_post_snapshots.url),
           published_at = coalesce(excluded.published_at, public.analytics_post_snapshots.published_at),
           reach = coalesce(excluded.reach, public.analytics_post_snapshots.reach),
           impressions = coalesce(excluded.impressions, public.analytics_post_snapshots.impressions),
           views = coalesce(excluded.views, public.analytics_post_snapshots.views),
           interactions = coalesce(excluded.interactions, public.analytics_post_snapshots.interactions),
           likes = coalesce(excluded.likes, public.analytics_post_snapshots.likes),
           comments = coalesce(excluded.comments, public.analytics_post_snapshots.comments),
           shares = coalesce(excluded.shares, public.analytics_post_snapshots.shares),
           saves = coalesce(excluded.saves, public.analytics_post_snapshots.saves),
           retention_pct = coalesce(excluded.retention_pct, public.analytics_post_snapshots.retention_pct),
           avg_watch_sec = coalesce(excluded.avg_watch_sec, public.analytics_post_snapshots.avg_watch_sec),
           captured_at = excluded.captured_at,
           updated_at = clock_timestamp()`,
        [
          s.id, s.businessId, s.contentId ?? null, s.provider, s.source, s.externalId,
          s.title, s.url ?? null, s.publishedAt ?? null,
          s.reach ?? null, s.impressions ?? null, s.views ?? null, s.interactions ?? null,
          s.likes ?? null, s.comments ?? null, s.shares ?? null, s.saves ?? null,
          s.retentionPct ?? null, s.avgWatchSec ?? null, s.capturedAt, s.profileUrl ?? "", s.isOwn ?? null, s.capturedAt.slice(0, 10), s.type ?? null,
        ],
      );
    }
    return snapshots.length;
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}

export class SupabaseAnalyticsStore implements AnalyticsStore {
  constructor(private readonly client: SupabaseClient) {}

  async listIntegrations(businessId: string): Promise<StoredIntegration[]> {
    const { data, error } = await this.client
      .from("analytics_integrations")
      .select("*")
      .eq("business_id", businessId)
      .order("provider");
    if (error) throw Object.assign(new Error("No se pudieron leer las integraciones."), { code: error.code });
    return ((data ?? []) as IntegrationDbRow[]).map(decodeIntegration);
  }

  async getIntegration(businessId: string, provider: AnalyticsProviderId): Promise<StoredIntegration | undefined> {
    const { data, error } = await this.client
      .from("analytics_integrations")
      .select("*")
      .eq("business_id", businessId)
      .eq("provider", provider)
      .maybeSingle();
    if (error) throw Object.assign(new Error("No se pudo leer la integración."), { code: error.code });
    return data ? decodeIntegration(data as IntegrationDbRow) : undefined;
  }

  async upsertIntegration(
    record: Omit<StoredIntegration, "version" | "createdAt" | "updatedAt"> & {
      createdAt?: string;
      updatedAt?: string;
    },
  ): Promise<StoredIntegration> {
    const existing = await this.getIntegration(record.businessId, record.provider);
    const payload = {
      id: existing?.id ?? record.id,
      business_id: record.businessId,
      provider: record.provider,
      status: record.status,
      mode: record.mode,
      account_id: record.accountId ?? null,
      account_handle: record.accountHandle ?? null,
      account_name: record.accountName ?? null,
      config: record.config ?? {},
      secrets: record.secrets ?? {},
      last_sync_at: record.lastSyncAt ?? null,
      last_error: record.lastError ?? null,
      version: (existing?.version ?? 0) + 1,
    };
    const { data, error } = await this.client
      .from("analytics_integrations")
      .upsert(payload, { onConflict: "business_id,provider" })
      .select("*")
      .single();
    if (error) throw Object.assign(new Error("No se pudo guardar la integración."), { code: error.code });
    return decodeIntegration(data as IntegrationDbRow);
  }

  async deleteIntegration(businessId: string, provider: AnalyticsProviderId): Promise<void> {
    const { error } = await this.client
      .from("analytics_integrations")
      .delete()
      .eq("business_id", businessId)
      .eq("provider", provider);
    if (error) throw Object.assign(new Error("No se pudo eliminar la integración."), { code: error.code });
  }

  async listDailySnapshots(businessId: string, sinceDate?: string, untilDate?: string): Promise<AnalyticsDailySnapshot[]> {
    let query = this.client
      .from("analytics_daily_snapshots")
      .select("*")
      .eq("business_id", businessId)
      .order("snapshot_date", { ascending: true });
    if (sinceDate) query = query.gte("snapshot_date", sinceDate);
    if (untilDate) query = query.lte("snapshot_date", untilDate);
    const { data, error } = await query;
    if (error) throw Object.assign(new Error("No se pudieron leer las métricas diarias."), { code: error.code });
    return ((data ?? []) as DailyDbRow[]).map(decodeDaily);
  }

  async upsertDailySnapshots(snapshots: AnalyticsDailySnapshot[]): Promise<number> {
    if (!snapshots.length) return 0;
    const rows = snapshots.map((s) => ({
      id: s.id,
      business_id: s.businessId,
      provider: s.provider,
      source: s.source,
      snapshot_date: s.date,
      profile_key: s.reading ? s.reading.profileUrl + ":" + s.reading.collectedAt : "",
      reading: s.reading ?? null,
      followers: s.followers ?? null,
      reach: s.reach ?? null,
      impressions: s.impressions ?? null,
      views: s.views ?? null,
      interactions: s.interactions ?? null,
      likes: s.likes ?? null,
      comments: s.comments ?? null,
      shares: s.shares ?? null,
      saves: s.saves ?? null,
      retention_pct: s.retentionPct ?? null,
      captured_at: s.capturedAt,
    }));
    const { error } = await this.client
      .from("analytics_daily_snapshots")
      .upsert(rows, { onConflict: "business_id,provider,snapshot_date,source,profile_key" });
    if (error) throw Object.assign(new Error("No se pudieron guardar las métricas diarias."), { code: error.code });
    return snapshots.length;
  }

  async listPostSnapshots(businessId: string): Promise<AnalyticsPostSnapshot[]> {
    const { data, error } = await this.client
      .from("analytics_post_snapshots")
      .select("*")
      .eq("business_id", businessId)
      .order("views", { ascending: false, nullsFirst: false });
    if (error) throw Object.assign(new Error("No se pudieron leer las publicaciones."), { code: error.code });
    return ((data ?? []) as PostDbRow[]).map(decodePost);
  }

  async upsertPostSnapshots(snapshots: AnalyticsPostSnapshot[]): Promise<number> {
    if (!snapshots.length) return 0;
    const rows = snapshots.map((s) => ({
      id: s.id,
      business_id: s.businessId,
      content_id: s.contentId ?? null,
      provider: s.provider,
      source: s.source,
      external_id: s.externalId,
      profile_url: s.profileUrl ?? "",
      is_own: s.isOwn ?? null,
      collected_date: s.capturedAt.slice(0, 10),
      post_type: s.type ?? null,
      title: s.title,
      url: s.url ?? null,
      published_at: s.publishedAt ?? null,
      reach: s.reach ?? null,
      impressions: s.impressions ?? null,
      views: s.views ?? null,
      interactions: s.interactions ?? null,
      likes: s.likes ?? null,
      comments: s.comments ?? null,
      shares: s.shares ?? null,
      saves: s.saves ?? null,
      retention_pct: s.retentionPct ?? null,
      avg_watch_sec: s.avgWatchSec ?? null,
      captured_at: s.capturedAt,
    }));
    const { error } = await this.client
      .from("analytics_post_snapshots")
      .upsert(rows, { onConflict: "business_id,provider,external_id,source,profile_url,collected_date" });
    if (error) throw Object.assign(new Error("No se pudieron guardar las publicaciones."), { code: error.code });
    return snapshots.length;
  }
}
