import type {
  AnalyticsCollectionStatus as CollectionStatus,
  AnalyticsPlatform as Platform,
} from "@mos/schemas/analytics-ingest";
import type { PageKind } from "./extractors/types.ts";

export const DEFAULT_API = "http://127.0.0.1:8787";
export const DEFAULT_TIME = "09:00";

export const platforms: readonly Platform[] = ["instagram", "tiktok", "youtube", "facebook"];

export const platformNames: Record<Platform, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  facebook: "Facebook",
};

export const statusNames = {
  ok: "Correcto",
  login_wall: "Requiere sesión",
  captcha: "Requiere verificación",
  not_found: "Página no disponible",
  error: "Necesita atención",
  skipped: "Omitido",
} as const;

export const pageNames: Record<PageKind, string> = {
  profile: "Perfil",
  listing: "Publicaciones",
  post: "Publicación",
  account: "Panel de cuenta",
  content: "Panel de contenido",
  insight: "Estadísticas de publicación",
};

export type ResultStatus = CollectionStatus | "skipped";
export type NetworkResult = {
  platform: Platform;
  status: ResultStatus;
  profiles: number;
};
export type PageLog = {
  platform: Platform;
  kind: PageKind;
  url: string;
  openedAt: string;
  status: CollectionStatus;
  message?: string;
};
export type RunLog = {
  id: string;
  startedAt: string;
  finishedAt?: string;
  trigger: "manual" | "daily" | "startup";
  results: NetworkResult[];
  pages: PageLog[];
  accepted: number;
  warnings: number;
  pendingProfiles: number;
  message?: string;
};
export type Connection = { token: string; apiBaseUrl: string; pairedAt: number };
export type Preferences = { enabled: Partial<Record<Platform, boolean>>; dailyOverride: string | null };
export type DailySlot = { day: string; when: number; time: string };
export type LocalState = {
  connection?: Connection;
  preferences?: Preferences;
  configuredTime?: string;
  history?: RunLog[];
  cursor?: number;
  dailySlot?: DailySlot;
  completedDay?: string;
};

export type UiState = {
  paired: boolean;
  apiBaseUrl: string;
  configuredTime: string;
  preferences: Preferences;
  history: RunLog[];
  running: boolean;
};

export const preferencesOf = (state: LocalState): Preferences =>
  state.preferences ?? { enabled: {}, dailyOverride: null };

export function readState(): Promise<LocalState> {
  return chrome.storage.local.get<LocalState>(["connection", "preferences", "configuredTime", "history", "cursor", "dailySlot", "completedDay"]);
}

export type InternalRequest =
  | { type: "mos.ui_state" }
  | { type: "mos.sync_now" }
  | { type: "mos.pair"; apiBaseUrl: string; code: string }
  | { type: "mos.unpair" }
  | { type: "mos.toggle"; platform: Platform; enabled: boolean }
  | { type: "mos.schedule"; dailyOverride: string | null };

export type SyncResponse = { started: boolean; reason?: string };
export type CommandResponse = { ok: boolean; reason?: string };
