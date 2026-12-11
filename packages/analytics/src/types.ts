import type {
  AnalyticsDailySnapshot,
  AnalyticsPostSnapshot,
  AnalyticsProviderId,
  Business,
  ContentItem,
  IntegrationMode,
  IntegrationStatus,
  IntegrationSummary,
} from "@mos/schemas";

export interface OAuthSecrets {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  tokenType?: string;
  scope?: string;
  accountId?: string;
  pageId?: string;
}

export interface UmamiSecrets {
  apiKey?: string;
  token?: string;
}

export interface StoredIntegration {
  id: string;
  businessId: string;
  provider: AnalyticsProviderId;
  status: IntegrationStatus;
  mode: IntegrationMode;
  accountId?: string;
  accountHandle?: string;
  accountName?: string;
  config: Record<string, unknown>;
  /** Server-only secrets; NEVER serialized to API clients. */
  secrets: Record<string, unknown>;
  lastSyncAt?: string;
  lastError?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderConfigStatus {
  configured: boolean;
  missingEnv: string[];
  message: string;
}

export interface ProviderConnectResult {
  status: IntegrationStatus;
  authUrl?: string;
  state?: string;
  missingEnv: string[];
  message: string;
  accountId?: string;
  accountHandle?: string;
  accountName?: string;
}

export interface ProviderSyncOutput {
  daily: AnalyticsDailySnapshot[];
  posts: AnalyticsPostSnapshot[];
  accountId?: string;
  accountHandle?: string;
  accountName?: string;
  warnings?: string[];
}

export interface AnalyticsProvider {
  readonly id: AnalyticsProviderId;
  readonly label: string;
  readonly mode: IntegrationMode;
  configStatus(env: NodeJS.ProcessEnv): ProviderConfigStatus;
  buildConnectUrl?(params: {
    env: NodeJS.ProcessEnv;
    businessId: string;
    redirectUri: string;
    state: string;
  }): ProviderConnectResult;
  exchangeCode?(params: {
    env: NodeJS.ProcessEnv;
    code: string;
    redirectUri: string;
    fetchImpl?: typeof fetch;
  }): Promise<{
    secrets: OAuthSecrets;
    accountId?: string;
    accountHandle?: string;
    accountName?: string;
  }>;
  sync?(params: {
    env: NodeJS.ProcessEnv;
    business: Business;
    integration?: StoredIntegration;
    contents?: ContentItem[];
    fetchImpl?: typeof fetch;
    now?: Date;
  }): Promise<ProviderSyncOutput>;
}

export interface AnalyticsStore {
  listIntegrations(businessId: string): Promise<StoredIntegration[]>;
  getIntegration(businessId: string, provider: AnalyticsProviderId): Promise<StoredIntegration | undefined>;
  upsertIntegration(record: Omit<StoredIntegration, "version" | "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  }): Promise<StoredIntegration>;
  deleteIntegration(businessId: string, provider: AnalyticsProviderId): Promise<void>;
  listDailySnapshots(businessId: string, sinceDate?: string, untilDate?: string): Promise<AnalyticsDailySnapshot[]>;
  upsertDailySnapshots(snapshots: AnalyticsDailySnapshot[]): Promise<number>;
  listPostSnapshots(businessId: string): Promise<AnalyticsPostSnapshot[]>;
  upsertPostSnapshots(snapshots: AnalyticsPostSnapshot[]): Promise<number>;
}

export function toPublicIntegrationSummary(
  stored: StoredIntegration | undefined,
  defaults: {
    provider: AnalyticsProviderId;
    mode: IntegrationMode;
    configuredOnServer: boolean;
    missingEnv: string[];
    profileUrl?: string;
    note?: string;
  },
): IntegrationSummary {
  const config = stored?.config ?? {};
  const hasSecrets = Boolean(stored && Object.keys(stored.secrets).length > 0);
  const status: IntegrationStatus = stored
    ? stored.status
    : !defaults.configuredOnServer && (defaults.mode === "oauth" || defaults.mode === "public_api_key")
      ? "not_configured"
      : "disconnected";

  return {
    id: stored?.id,
    provider: defaults.provider,
    status,
    mode: stored?.mode ?? defaults.mode,
    configuredOnServer: defaults.configuredOnServer,
    missingEnv: defaults.missingEnv,
    accountId: stored?.accountId,
    accountHandle: stored?.accountHandle,
    accountName: stored?.accountName,
    profileUrl: defaults.profileUrl,
    websiteId: typeof config.websiteId === "string" ? config.websiteId : undefined,
    scriptUrl: typeof config.scriptUrl === "string" ? config.scriptUrl : undefined,
    apiBaseUrl: typeof config.apiBaseUrl === "string" ? config.apiBaseUrl : undefined,
    domain: typeof config.domain === "string" ? config.domain : undefined,
    hasCredentials: hasSecrets,
    lastSyncAt: stored?.lastSyncAt,
    lastError: stored?.lastError,
    note: defaults.note,
  };
}
