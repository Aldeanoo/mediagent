import {
  SocialAnalyticsResponse,
  type AnalyticsDailySnapshot,
  type AnalyticsPostSnapshot,
  type Business,
  type IntegrationSummary,
  type PeriodMetric,
  type SocialDailyPoint,
  type SocialPlatformRollup,
  type SocialSnapshotProvider,
  type SocialMetricProvenance,
} from "@mos/schemas";

const DAY_MS = 86_400_000;

function computePeriodMetric(current: number, previous: number | null): PeriodMetric {
  if (previous === null) {
    return { current, previous: null, deltaPct: null };
  }
  if (previous === 0) {
    return { current, previous: 0, deltaPct: current > 0 ? 100 : 0 };
  }
  const deltaPct = Math.round(((current - previous) / previous) * 1000) / 10;
  return { current, previous, deltaPct };
}

function sumField(
  rows: readonly AnalyticsDailySnapshot[],
  getter: (row: AnalyticsDailySnapshot) => number | undefined,
): number {
  return rows.reduce((acc, row) => acc + (getter(row) ?? 0), 0);
}

function latestFollowersByProvider(rows: readonly AnalyticsDailySnapshot[]): number {
  const latest = new Map<string, { date: string; followers: number }>();
  for (const row of rows) {
    if (row.followers === undefined) continue;
    const prev = latest.get(row.provider);
    if (!prev || row.date >= prev.date) {
      latest.set(row.provider, { date: row.date, followers: row.followers });
    }
  }
  return [...latest.values()].reduce((acc, item) => acc + item.followers, 0);
}

function provenance(rows: Array<AnalyticsDailySnapshot | AnalyticsPostSnapshot>): SocialMetricProvenance | undefined {
  const capturedAt = rows.map((row) => row.capturedAt).sort().at(-1);
  return capturedAt ? { sources: [...new Set(rows.map((row) => row.source))], capturedAt } : undefined;
}

export function aggregateSocialAnalytics(params: {
  business: Business;
  days: number;
  integrations: IntegrationSummary[];
  daily: AnalyticsDailySnapshot[];
  posts: AnalyticsPostSnapshot[];
  now?: Date;
}): SocialAnalyticsResponse {
  const now = params.now ?? new Date();
  const endMs = now.getTime();
  const startMs = endMs - params.days * DAY_MS;
  const prevStartMs = startMs - params.days * DAY_MS;

  const startDay = new Date(startMs).toISOString().slice(0, 10);
  const endDay = new Date(endMs).toISOString().slice(0, 10);
  const prevStartDay = new Date(prevStartMs).toISOString().slice(0, 10);

  const perDay = new Map<string, AnalyticsDailySnapshot>();
  for (const row of params.daily.filter((row) => row.provider !== "umami")) {
    const key = row.provider + ":" + row.date;
    const existing = perDay.get(key);
    if (!existing) { perDay.set(key, row); continue; }
    const [preferred, alternate] = existing.source === "csv_import" || (row.source !== "csv_import" && existing.capturedAt > row.capturedAt)
      ? [existing, row] : [row, existing];
    perDay.set(key, { ...alternate, ...preferred, followers: preferred.followers ?? alternate.followers });
  }
  const socialDaily = [...perDay.values()];
  const currentRows = socialDaily.filter((row) => row.date >= startDay && row.date <= endDay);
  const previousRows = socialDaily.filter((row) => row.date >= prevStartDay && row.date < startDay);
  const hasPrevious = previousRows.length > 0;

  const currentViews = sumField(currentRows, (r) => r.views);
  const currentReach = sumField(currentRows, (r) => r.reach);
  const currentImpressions = sumField(currentRows, (r) => r.impressions);
  const currentInteractions = sumField(currentRows, (r) => r.interactions);
  const currentFollowers = latestFollowersByProvider(currentRows.length > 0 ? currentRows : socialDaily);

  const prevViews = hasPrevious ? sumField(previousRows, (r) => r.views) : null;
  const prevReach = hasPrevious ? sumField(previousRows, (r) => r.reach) : null;
  const prevImpressions = hasPrevious ? sumField(previousRows, (r) => r.impressions) : null;
  const prevInteractions = hasPrevious ? sumField(previousRows, (r) => r.interactions) : null;
  const prevFollowers = hasPrevious ? latestFollowersByProvider(previousRows) : null;

  const retentions = [
    ...currentRows.map((r) => r.retentionPct),
    ...params.posts.map((p) => p.retentionPct),
  ].filter((v): v is number => v !== undefined);
  const avgRetentionPct =
    retentions.length > 0
      ? Math.round((retentions.reduce((a, b) => a + b, 0) / retentions.length) * 10) / 10
      : null;

  // Daily series merged across platforms
  const byDate = new Map<string, { views: number; reach: number; impressions: number; interactions: number; followers: number | null }>();
  for (const row of currentRows) {
    const entry = byDate.get(row.date) ?? { views: 0, reach: 0, impressions: 0, interactions: 0, followers: null };
    entry.views += row.views ?? 0;
    entry.reach += row.reach ?? 0;
    entry.impressions += row.impressions ?? 0;
    entry.interactions += row.interactions ?? 0;
    if (row.followers !== undefined) {
      entry.followers = (entry.followers ?? 0) + row.followers;
    }
    byDate.set(row.date, entry);
  }
  const dailySeries: SocialDailyPoint[] = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, vals]) => ({ date, ...vals }));

  // Platform rollups
  const platforms = new Set<SocialSnapshotProvider>();
  for (const row of currentRows) {
    if (row.provider !== "umami" && row.provider !== "meta") {
      platforms.add(row.provider);
    }
  }
  for (const post of params.posts) {
    platforms.add(post.provider);
  }

  const byPlatform: SocialPlatformRollup[] = [...platforms].map((provider) => {
    const pRows = currentRows.filter((r) => r.provider === provider);
    const pPosts = params.posts.filter((p) => p.provider === provider);
    const latestFollowerRow = [...socialDaily]
      .filter((r) => r.provider === provider && r.followers !== undefined)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    const pRetentions = [
      ...pRows.map((r) => r.retentionPct),
      ...pPosts.map((p) => p.retentionPct),
    ].filter((v): v is number => v !== undefined);
    const sources = [...new Set([...pRows.map((r) => r.source), ...pPosts.map((p) => p.source)])];
    return {
      provider,
      followers: latestFollowerRow?.followers ?? null,
      reach: sumField(pRows, (r) => r.reach),
      impressions: sumField(pRows, (r) => r.impressions),
      views: sumField(pRows, (r) => r.views),
      interactions: sumField(pRows, (r) => r.interactions),
      avgRetentionPct:
        pRetentions.length > 0
          ? Math.round((pRetentions.reduce((a, b) => a + b, 0) / pRetentions.length) * 10) / 10
          : null,
      postsCount: pPosts.length,
      sources,
      capturedAt: [...pRows, ...pPosts].map((row) => row.capturedAt).sort().at(-1),
    };
  });

  const topPosts = [...params.posts]
    .sort(
      (a, b) =>
        (b.views ?? b.reach ?? b.impressions ?? 0) - (a.views ?? a.reach ?? a.impressions ?? 0) ||
        (b.interactions ?? 0) - (a.interactions ?? 0),
    )
    .slice(0, 20);

  return SocialAnalyticsResponse.parse({
    businessId: params.business.id,
    generatedAt: now.toISOString(),
    isExample: params.business.isExample,
    period: {
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      days: params.days,
    },
    socialLinks: params.business.socialLinks ?? {},
    integrations: params.integrations,
    summary: {
      followers: computePeriodMetric(currentFollowers, prevFollowers),
      reach: computePeriodMetric(currentReach, prevReach),
      impressions: computePeriodMetric(currentImpressions, prevImpressions),
      views: computePeriodMetric(currentViews, prevViews),
      interactions: computePeriodMetric(currentInteractions, prevInteractions),
      avgRetentionPct,
    },
    daily: dailySeries,
    byPlatform,
    topPosts,
    provenance: {
      followers: provenance(socialDaily.filter((row) => row.followers !== undefined)),
      reach: provenance(currentRows.filter((row) => row.reach !== undefined)),
      impressions: provenance(currentRows.filter((row) => row.impressions !== undefined)),
      views: provenance(currentRows.filter((row) => row.views !== undefined)),
      interactions: provenance(currentRows.filter((row) => row.interactions !== undefined)),
      retentionPct: provenance([...currentRows, ...params.posts].filter((row) => row.retentionPct !== undefined)),
    },
  });
}
