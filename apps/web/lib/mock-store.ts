import {
  ANALYTICS_EXTENSION_NAME,
  Brand,
  type BrowserBatchRequest,
  type CreateCampaignBody,
  type CreatePieceRequest,
  type PathPreviewRequest,
  Business,
  BusinessStyle,
  Calendar,
  Campaign,
  ContentItem,
  CreateBusinessBody,
  Deliverable,
  EditPlan,
  CreateJobBody,
  ExtensionStatusResponse,
  FeedbackBody,
  ImportVersionJobInput,
  Job,
  JobHandle,
  LinkStartResponse,
  MAX_UPLOAD_BYTES,
  MediaAsset,
  Notification,
  Preferences,
  RenderStyle,
  Revision,
  ReviseContentBody,
  RuleAttachment,
  SearchResponse,
  SignedUrl,
  StyleProfile,
  StyleReference,
  StyleReferenceMedia,
  StyleRule,
  StyleSelection,
  StyleVisualAnalysis,
  SystemStatusResponse,
  type RuleAttachmentKind,
  UpdateBrandBody,
  UpdateBusinessBody,
  UploadRequestBody,
  UploadTicket,
  analyticsSearchEntries,
  calendarEntryBlocker,
  checkUploadedVideo,
  chooseVersion,
  deriveStyleProfile,
  feedbackBlocker,
  isJobActive,
  isUploadedVersion,
  newId,
  newVersionBlocker,
  planBase,
  publicReferenceLink,
  referenceRenderStyle,
  RequestVersionUploadBody,
  renderTargetBlocker,
  reworkBlocker,
  settleFinalRender,
  settledContentStatus,
  uploadRefusal,
  uploadSizeBlocker,
  versionUseBlocker,
  verifiedRender,
  withFeedback,
  type ReviseContentResult,
  type UseRevisionResult,
  UploadIssue,
  type UploadVersionResult,
  type VersionBlocker,
  type AnalyticsProviderId,
  type AnalyticsReport,
  type AnalyticsDailySnapshot,
  type AnalyticsPostSnapshot,
  type BusinessBundle,
  type Device,
  type ImportCsvBody,
  type ImportCsvResponse,
  type IntegrationSummary,
  type LatestWebsiteBuild,
  type SaveUmamiConfigBody,
  type SaveUmamiConfigResponse,
  type SocialAnalyticsResponse,
  type WebAnalyticsFilters,
  type WebAnalyticsResponse,
} from "@mos/schemas";
import { z } from "zod";
import {
  buildMockAnalyticsReport,
  buildMockSocialAnalytics,
  buildMockWebAnalytics,
  createInitialMockAnalytics,
  mockImportCsv,
  mockSaveUmamiConfig,
  type MockAnalyticsBucket,
} from "./mock-analytics.ts";
import { createInitialMockState, DEMO_IDS, type MockState } from "./mock-data.ts";
import { scoreTextMatch } from "./search-index.ts";
import { ApiClientError } from "./api-error.ts";
import { revisionSearchStatus } from "./versions.ts";

const DEMO_TRANSCRIPTS: Record<string, string> = {
  ast_01M9HS07T9EV996WYQGZECBK35:
    "Oggi prepariamo due pizze con un solo impasto maturato 24 ore. Stendiamo sul banco, condiamo con pomodoro San Marzano e inforniamo nel forno a legna.",
  ast_01M9HS08FDTD7TBGNXV64YXZJ6:
    "Giriamo la pizza vicino alle braci, controlliamo il cornicione dorato e la portiamo subito sul banco.",
  ast_01M9HV2CH1Q3SMPBYJQC9104VT:
    "Tagliamo la focaccia calda appena sfornata e la serviamo direttamente al tavolo.",
};

// v4: versions in use replaced approval states.
const STORAGE_KEY = "mos_web_mock_state_v4";

type PendingMockStyleUpload = {
  uploadId: string;
  businessId: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  userBrief: string;
  expiresAt: string;
};

type ExtendedMockState = MockState & {
  analyticsByBusiness?: Record<string, MockAnalyticsBucket>;
  pendingStyleUploads?: Record<string, PendingMockStyleUpload>;
};

let memoryState: ExtendedMockState | null = null;

function ensureAnalyticsBucket(state: ExtendedMockState, businessId: string): MockAnalyticsBucket {
  state.analyticsByBusiness ??= {};
  if (!state.analyticsByBusiness[businessId]) {
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado en datos de demostración: ${businessId}`);
    state.analyticsByBusiness[businessId] = createInitialMockAnalytics(bundle.business);
  }
  return state.analyticsByBusiness[businessId]!;
}

function readState(): ExtendedMockState {
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        memoryState = JSON.parse(raw) as ExtendedMockState;
        return memoryState;
      }
    } catch {
      // Ignore corrupt localStorage and re-seed cleanly.
    }
  }
  if (!memoryState) {
    memoryState = createInitialMockState();
    persistState(memoryState);
  }
  return memoryState;
}

function persistState(state: ExtendedMockState): void {
  memoryState = state;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage quota or private browsing; keep in-memory state.
    }
  }
}

export function resetMockState(): MockState {
  const fresh = createInitialMockState();
  persistState(fresh);
  return fresh;
}

function nowIso(): string {
  return new Date().toISOString();
}

function demoIntakeJob(state: MockState, businessId: string, type: Job["type"], input: Job["input"], result: Job["result"], queued = false) {
  const now = nowIso();
  const job = Job.parse({
    id: newId("job"), businessId, type, input, result, idempotencyKey: "demo:" + newId("job"),
    status: queued ? "queued" : "completed", progress: queued ? 0 : 1, createdAt: now, updatedAt: now,
  });
  state.jobs.unshift(job);
  persistState(state);
  return job;
}

function demoPathAssets() {
  return createInitialMockState().assets
    .filter(({ id }) => id === DEMO_IDS.assetBatch01 || id === DEMO_IDS.assetBatch02)
    .map((asset, index) => ({ ...asset, fileName: index === 0 ? "Fuoco Lento · Masa.mov" : "Fuoco Lento · Horno.mov" }));
}

function randomCode8(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

const notFound = () => new ApiClientError(404, "not_found", "No se encontró el recurso.");

function assertAllowed(blocker: VersionBlocker | undefined) {
  if (blocker) throw new ApiClientError(409, blocker.code, blocker.message);
}

const handle = (job: Job): JobHandle => ({ jobId: job.id, status: job.status });
const previewKey = (revisionId: string) => `render_preview:correction:${revisionId}`;

/** Content and one of its versions, parsed in the current shape. */
function contentVersion(state: MockState, contentId: string, revisionId: string) {
  const stored = state.contents.find((item) => item.id === contentId);
  const revision = state.revisions.find((item) => item.id === revisionId);
  if (!stored || !revision || revision.contentId !== contentId) throw notFound();
  return { content: ContentItem.parse(stored), revision: Revision.parse(revision) };
}

function updateContent(state: MockState, content: ContentItem): ContentItem {
  const saved = ContentItem.parse({ ...content, version: content.version + 1 });
  state.contents = state.contents.map((item) => item.id === saved.id ? saved : item);
  return saved;
}

function replaceRevision(state: MockState, revision: Revision) {
  const saved = Revision.parse(revision);
  state.revisions = state.revisions.map((item) => item.id === saved.id ? saved : item);
}

/** Simple digest of a plan, so a reworked version asks for a new high quality render. */
function planKey(value: unknown): string {
  let hash = 5381;
  for (const char of JSON.stringify(value ?? null)) hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  return hash.toString(36);
}

/**
 * The demo has no local worker: its renders are simulated and say so. They finish SIMULATED_RENDER_MS after
 * being queued, reusing the demo video of the version they start from.
 */
const SIMULATED_RENDER_MS = 4_000;
const SIMULATED_LABEL = "Simulación de la demostración";
/** The formats the API takes for a version upload, by extension. */
const DEMO_VERSION_FORMATS: Record<string, string[]> = { ".mp4": ["video/mp4"], ".mov": ["video/quicktime"] };

function queueSimulatedRender(state: MockState, businessId: string, type: "render_preview" | "render_final" | "import_version", idempotencyKey: string, input: Job["input"]): Job {
  const existing = state.jobs.find((job) => job.idempotencyKey === idempotencyKey);
  if (existing) return Job.parse(existing);
  const now = nowIso();
  const job = Job.parse({
    id: newId("job"), businessId, type, status: "queued", progress: 0, progressLabel: SIMULATED_LABEL + " · en cola",
    compute: "local", idempotencyKey, input: { ...input, simulated: true }, createdAt: now, updatedAt: now,
  });
  state.jobs = [job, ...state.jobs];
  return job;
}

function queueFinalRender(state: MockState, content: ContentItem, revision: Revision): Job {
  const key = `render_final:${content.businessId}:${revision.id}:${planKey(revision.editPlan)}`;
  const input = { contentId: content.id, revisionId: revision.id, plan: revision.editPlan };
  let job = queueSimulatedRender(state, content.businessId, "render_final", key, input);
  // A failed job that will not be retried, or a finished one, gets a successor. Asking again converges on it.
  while ((job.status === "failed" && !isJobActive(job)) || job.status === "completed" || job.status === "cancelled") {
    job = queueSimulatedRender(state, content.businessId, "render_final", key + ":" + job.id, input);
  }
  return job;
}

/** A copy of the demo file of `source` as the `kind` render of `revision`. */
function simulatedFile(state: MockState, source: Deliverable, revision: Revision, kind: "preview" | "final"): Deliverable {
  const id = newId("deliverable");
  const now = nowIso();
  state.deliverablePlayableUrls[id] = state.deliverablePlayableUrls[source.id] ?? null;
  const size = kind === "final" ? { width: 1080, height: 1920 } : { width: source.width, height: source.height };
  return Deliverable.parse({
    ...source, ...size, id, kind, revisionId: revision.id, createdAt: now,
    path: `demo/revisions/${revision.number}/${kind}.mp4`,
    qa: source.qa ? { ...source.qa, at: now, fileSha256: source.sha256 } : undefined,
  });
}

/**
 * A simulated render that ends without a file. A preview of the current version releases the content from
 * `rendering`, as the API does when a preview job fails.
 */
function failSimulatedRender(state: MockState, job: Job, error: { code: string; message: string }): Job {
  const now = nowIso();
  const failed = Job.parse({ ...job, status: "failed", progress: 0, updatedAt: now, finishedAt: now, error: { ...error, retryable: false } });
  const stored = state.contents.find((item) => item.id === job.input.contentId);
  const content = stored && ContentItem.parse(stored);
  const othersActive = state.jobs.some((other) => other.id !== job.id && other.type === "render_preview"
    && other.input.contentId === job.input.contentId && other.input.revisionId === content?.currentRevisionId && isJobActive(Job.parse(other)));
  // An upload creates its version only when it succeeds, so it held the content whatever its current version is.
  const held = job.type === "import_version" || (job.type === "render_preview" && content?.currentRevisionId === job.input.revisionId);
  if (held && content?.status === "rendering" && !othersActive) {
    const current = state.revisions.find((item) => item.id === content.currentRevisionId);
    updateContent(state, { ...content, status: settledContentStatus(current && Revision.parse(current)), updatedAt: now });
  }
  return failed;
}

/** Checks of a demo file that need its edit plan (narration, subtitles); an uploaded video has none. */
const PLAN_CHECK = /^(narration_|subtitle_|audio_encoded_words$)/;

/** The demo file of another version as the checked file of an upload: only the checks that apply without a plan. */
function technicalChecks(file: Deliverable): Deliverable {
  if (!file.qa) return file;
  const checks = file.qa.checks.filter((check) => !PLAN_CHECK.test(check.name));
  return { ...file, qa: { ...file.qa, checks, passed: checks.every((check) => check.passed || check.severity !== "blocker") } };
}

/** Input of a simulated `import_version` job: the demo video it reuses and what the simulated probe found. */
const DemoImportInput = ImportVersionJobInput.extend({
  sourceRevisionId: z.string(), warnings: z.array(UploadIssue), convert: z.boolean(),
});

/**
 * A simulated `import_version` job: the demo keeps no uploaded file, so the new version plays the demo video of the
 * version it was uploaded over, with its published file and its light copy, as the API creates it when the job succeeds.
 */
function finishSimulatedImport(state: MockState, job: Job): Job {
  const now = nowIso();
  const parsed = DemoImportInput.safeParse(job.input);
  if (!parsed.success) {
    return failSimulatedRender(state, job, { code: "handler_failed", message: "La tarea no identifica un vídeo subido válido." });
  }
  const input = parsed.data;
  const contentRow = state.contents.find((item) => item.id === input.contentId);
  const sourceRow = state.revisions.find((item) => item.id === input.sourceRevisionId);
  const source = sourceRow && Revision.parse(sourceRow);
  const sourceFinal = source && (verifiedRender(source, "final") ?? verifiedRender(source, "preview"));
  const sourcePreview = source && (verifiedRender(source, "preview") ?? sourceFinal);
  if (!contentRow || !sourceFinal || !sourcePreview) {
    return failSimulatedRender(state, job, { code: "demo_source_missing", message: "La demostración no tiene un vídeo del que partir." });
  }
  const content = ContentItem.parse(contentRow);
  // The job held the content since it was queued: anything else means its result no longer applies.
  if (content.status !== "rendering") {
    return failSimulatedRender(state, job, { code: "stale_revision", message: "La tarea corresponde a una versión que ya cambió." });
  }
  const numbers = state.revisions.filter((item) => item.contentId === content.id).map((item) => item.number);
  const shell = Revision.parse({ id: newId("revision"), contentId: content.id, number: Math.max(0, ...numbers) + 1, createdAt: now });
  const final = simulatedFile(state, technicalChecks(sourceFinal), shell, "final");
  const preview = simulatedFile(state, technicalChecks({ ...sourcePreview, width: 720, height: 1280 }), shell, "preview");
  const revision = Revision.parse({
    ...shell, origin: "upload", final, preview, posterPath: source.posterPath, storyboardPaths: source.storyboardPaths,
    upload: {
      fileName: input.fileName, sizeBytes: input.sizeBytes, sha256: input.sha256, converted: input.convert,
      warnings: input.warnings, jobId: job.id,
    },
  });
  state.revisions = [...state.revisions, revision];
  updateContent(state, { ...content, currentRevisionId: revision.id, status: settledContentStatus(revision), updatedAt: now });
  return Job.parse({
    ...job, status: "completed", progress: 1, progressLabel: SIMULATED_LABEL + " · terminado",
    result: { revisionId: revision.id, number: revision.number, finalId: final.id, previewId: preview.id }, updatedAt: now, finishedAt: now,
  });
}

function finishSimulatedRender(state: MockState, job: Job): Job {
  if (job.type === "import_version") return finishSimulatedImport(state, job);
  const now = nowIso();
  const stored = state.revisions.find((item) => item.id === job.input.revisionId);
  const revision = stored && Revision.parse(stored);
  const contentRow = state.contents.find((item) => item.id === job.input.contentId);
  const sourceId = job.type === "render_preview" && job.input.mode === "new" ? job.input.basedOnRevisionId : job.input.revisionId;
  const sourceRow = state.revisions.find((item) => item.id === sourceId);
  const source = sourceRow && Revision.parse(sourceRow);
  const sourceFile = source && (verifiedRender(source, "preview") ?? verifiedRender(source, "final"));
  if (!revision || !contentRow || !source || !sourceFile) {
    return failSimulatedRender(state, job, { code: "demo_source_missing", message: "La demostración no tiene un vídeo del que partir." });
  }
  let content = ContentItem.parse(contentRow);
  let file: Deliverable;
  // The same rules as the API: a render only lands on the version as it was asked for, and never over an HQ file.
  const kind = job.type === "render_final" ? "final" : "preview";
  const blocker = renderTargetBlocker(kind, job.input, content, revision, planKey(revision.editPlan) === planKey(job.input.plan));
  if (blocker) return failSimulatedRender(state, job, blocker);
  if (job.type === "render_final") {
    file = simulatedFile(state, sourceFile, revision, "final");
    replaceRevision(state, { ...revision, final: file });
    const settled = settleFinalRender(content, revision.id);
    if (settled !== content) content = updateContent(state, { ...settled, updatedAt: now });
  } else {
    file = simulatedFile(state, sourceFile, revision, "preview");
    const reworked = job.input.mode === "replace" ? EditPlan.safeParse(job.input.plan) : undefined;
    const next = Revision.parse({
      ...revision, preview: file, posterPath: source.posterPath, storyboardPaths: source.storyboardPaths,
      ...(reworked?.success ? { editPlan: reworked.data, final: undefined } : {}),
    });
    replaceRevision(state, next);
    if (content.status === "rendering" && content.currentRevisionId === revision.id) {
      content = updateContent(state, { ...content, status: settledContentStatus(next), updatedAt: now });
    }
  }
  return Job.parse({
    ...job, status: "completed", progress: 1, progressLabel: SIMULATED_LABEL + " · terminado",
    result: { deliverableId: file.id }, updatedAt: now, finishedAt: now,
  });
}

/** Advance the simulated renders whose time has come. */
function settleSimulatedRenders(state: MockState): void {
  const now = Date.now();
  let changed = false;
  state.jobs = state.jobs.map((stored) => {
    const job = Job.parse(stored);
    if (job.input.simulated !== true || !["queued", "processing"].includes(job.status)) return stored;
    const elapsed = now - Date.parse(job.createdAt);
    if (elapsed >= SIMULATED_RENDER_MS) {
      changed = true;
      return finishSimulatedRender(state, job);
    }
    if (job.status === "queued" && elapsed >= SIMULATED_RENDER_MS / 4) {
      changed = true;
      return Job.parse({
        ...job, status: "processing", attempts: 1, progress: 0.5,
        progressLabel: SIMULATED_LABEL + (job.type === "import_version" ? " · procesando vídeo" : " · generando"),
        updatedAt: new Date(now).toISOString(),
      });
    }
    return stored;
  });
  if (changed) persistState(state);
}

export const mockStore = {
  listBusinesses(): Business[] {
    return readState().businesses.map((b) => Business.parse(b.business));
  },

  getBusiness(businessId: string): BusinessBundle {
    const found = readState().businesses.find((b) => b.business.id === businessId);
    if (!found) {
      throw new Error(`Negocio no encontrado en datos de demostración: ${businessId}`);
    }
    return {
      business: Business.parse(found.business),
      brand: Brand.parse(found.brand),
      preferences: Preferences.parse(found.preferences),
    };
  },

  createBusiness(rawBody: unknown): BusinessBundle {
    const parsed = CreateBusinessBody.parse(rawBody);
    const state = readState();
    const id = newId("business");
    const ts = nowIso();
    const business = Business.parse({
      ...parsed.business,
      id,
      version: 1,
      createdAt: ts,
      updatedAt: ts,
    });
    const brand = Brand.parse({
      ...(parsed.brand ?? {}),
      businessId: id,
      version: 1,
    });
    const preferences = Preferences.parse({
      ...(parsed.preferences ?? {}),
      businessId: id,
      version: 1,
    });

    const bundle: BusinessBundle = { business, brand, preferences };
    state.businesses = [bundle, ...state.businesses];
    state.calendars = [
      Calendar.parse({ businessId: id, entries: [], version: 1 }),
      ...state.calendars,
    ];
    state.notifications = [
      Notification.parse({
        id: newId("notification"),
        businessId: id,
        title: `Espacio creado para ${business.name}`,
        body: "Ya puedes conectar tu repositorio local o subir material al inventario.",
        link: "/app/settings",
        read: false,
        createdAt: ts,
      }),
      ...state.notifications,
    ];
    persistState(state);
    return bundle;
  },

  updateBusiness(businessId: string, rawPatch: unknown): Business {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const { expectedVersion: _expected, ...patch } = UpdateBusinessBody.parse(rawPatch);
    const updated = Business.parse({
      ...bundle.business,
      ...patch,
      id: bundle.business.id,
      version: bundle.business.version + 1,
      updatedAt: nowIso(),
    });
    bundle.business = updated;
    persistState(state);
    return updated;
  },

  updateBrand(businessId: string, rawPatch: unknown): Brand {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const patch = UpdateBrandBody.parse(rawPatch);
    const updated = Brand.parse({
      ...bundle.brand,
      ...patch,
      businessId: bundle.brand.businessId,
      version: bundle.brand.version + 1,
    });
    bundle.brand = updated;
    persistState(state);
    return updated;
  },

  updatePreferences(businessId: string, rawPrefs: unknown): Preferences {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const parsed = Preferences.parse(rawPrefs);
    const updated = Preferences.parse({
      ...parsed,
      businessId,
      version: bundle.preferences.version + 1,
    });
    bundle.preferences = updated;
    persistState(state);
    return updated;
  },

  addRule(
    businessId: string,
    input: { text: string; scope?: StyleRule["scope"]; active?: boolean }
  ): StyleRule {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const rule = StyleRule.parse({
      id: newId("rule"),
      text: input.text.trim(),
      scope: input.scope ?? "all",
      source: { kind: "manual" },
      active: input.active ?? true,
      createdAt: nowIso(),
    });
    bundle.preferences = Preferences.parse({
      ...bundle.preferences,
      rules: [rule, ...bundle.preferences.rules],
      version: bundle.preferences.version + 1,
    });
    persistState(state);
    return rule;
  },

  setRuleActive(businessId: string, ruleId: string, active: boolean): StyleRule {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const existing = bundle.preferences.rules.find((r) => r.id === ruleId);
    if (!existing) throw new Error(`Regla no encontrada: ${ruleId}`);
    const updated = StyleRule.parse({ ...existing, active });
    bundle.preferences = Preferences.parse({
      ...bundle.preferences,
      rules: bundle.preferences.rules.map((r) => (r.id === ruleId ? updated : r)),
      version: bundle.preferences.version + 1,
    });
    persistState(state);
    return updated;
  },

  addRuleAttachment(
    businessId: string,
    ruleId: string,
    input: {
      kind: RuleAttachmentKind;
      caption?: string;
      mime: RuleAttachment["mime"];
      width?: number;
      height?: number;
      sizeBytes?: number;
      previewUrl: string;
    }
  ): RuleAttachment {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const existing = bundle.preferences.rules.find((r) => r.id === ruleId);
    if (!existing) throw new Error(`Regla no encontrada: ${ruleId}`);
    const id = newId("attachment");
    const attachment = RuleAttachment.parse({
      id,
      kind: input.kind,
      caption: input.caption?.trim() || undefined,
      localPath: `rules/attachments/${id}`,
      width: input.width,
      height: input.height,
      mime: input.mime,
      sizeBytes: input.sizeBytes,
      createdAt: nowIso(),
    });
    const updatedRule = StyleRule.parse({
      ...existing,
      attachments: [...(existing.attachments ?? []), attachment],
    });
    bundle.preferences = Preferences.parse({
      ...bundle.preferences,
      rules: bundle.preferences.rules.map((r) => (r.id === ruleId ? updatedRule : r)),
      version: bundle.preferences.version + 1,
    });
    state.ruleAttachmentUrls = {
      ...(state.ruleAttachmentUrls ?? {}),
      [id]: input.previewUrl,
    };
    persistState(state);
    return attachment;
  },

  updateRuleAttachment(
    businessId: string,
    ruleId: string,
    attachmentId: string,
    patch: { kind?: RuleAttachmentKind; caption?: string }
  ): RuleAttachment {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const rule = bundle.preferences.rules.find((r) => r.id === ruleId);
    if (!rule) throw new Error(`Regla no encontrada: ${ruleId}`);
    const current = (rule.attachments ?? []).find((a) => a.id === attachmentId);
    if (!current) throw new Error(`Imagen adjunta no encontrada: ${attachmentId}`);
    const updated = RuleAttachment.parse({
      ...current,
      ...(patch.kind !== undefined && { kind: patch.kind }),
      ...(patch.caption !== undefined && { caption: patch.caption.trim() || undefined }),
    });
    const updatedRule = StyleRule.parse({
      ...rule,
      attachments: (rule.attachments ?? []).map((a) => (a.id === attachmentId ? updated : a)),
    });
    bundle.preferences = Preferences.parse({
      ...bundle.preferences,
      rules: bundle.preferences.rules.map((r) => (r.id === ruleId ? updatedRule : r)),
      version: bundle.preferences.version + 1,
    });
    persistState(state);
    return updated;
  },

  deleteRuleAttachment(businessId: string, ruleId: string, attachmentId: string): StyleRule {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const rule = bundle.preferences.rules.find((r) => r.id === ruleId);
    if (!rule) throw new Error(`Regla no encontrada: ${ruleId}`);
    const updatedRule = StyleRule.parse({
      ...rule,
      attachments: (rule.attachments ?? []).filter((a) => a.id !== attachmentId),
    });
    bundle.preferences = Preferences.parse({
      ...bundle.preferences,
      rules: bundle.preferences.rules.map((r) => (r.id === ruleId ? updatedRule : r)),
      version: bundle.preferences.version + 1,
    });
    if (state.ruleAttachmentUrls) {
      delete state.ruleAttachmentUrls[attachmentId];
    }
    persistState(state);
    return updatedRule;
  },

  ruleAttachmentUrl(businessId: string, ruleId: string, attachmentId: string): string | null {
    const state = readState();
    const mapped = state.ruleAttachmentUrls?.[attachmentId];
    if (mapped) return mapped;
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    const rule = bundle?.preferences.rules.find((r) => r.id === ruleId);
    const att = rule?.attachments?.find((a) => a.id === attachmentId);
    if (att?.localPath?.startsWith("/demo/")) return att.localPath;
    return null;
  },

  listAssets(businessId: string): MediaAsset[] {
    return readState()
      .assets.filter((a) => a.businessId === businessId)
      .map((a) => MediaAsset.parse(a));
  },

  addIntakeFile(businessId: string, file: File) {
    const state = readState();
    const kind = file.type.startsWith("image/") || /\.(?:png|jpe?g|heic|heif|avif|webp)$/i.test(file.name)
      ? "photo" : file.type.startsWith("audio/") || /\.(?:wav|m4a|mp3)$/i.test(file.name) ? "audio" : "video";
    const sample = demoPathAssets()[0];
    const asset = MediaAsset.parse({
      id: newId("asset"), businessId, kind, fileName: file.name, sizeBytes: file.size,
      sha256: "0".repeat(64), location: "remote-only", probe: kind === "video" ? sample?.probe ?? {} : {},
      objectKey: "demo/" + newId("asset"), importedAt: nowIso(),
    });
    state.assets.unshift(asset);
    persistState(state);
    return asset;
  },

  previewIntakePath(businessId: string, body: z.output<typeof PathPreviewRequest>) {
    const files = demoPathAssets().map((asset) => ({
      name: asset.fileName, sizeBytes: asset.sizeBytes, durationSec: asset.probe.durationSec,
    }));
    const job = demoIntakeJob(readState(), businessId, "import_path", { ...body, phase: "preview" },
      { files, manifest: "0".repeat(64) });
    return { jobId: job.id, status: job.status };
  },

  importIntakePath(businessId: string, previewJobId: string) {
    const state = readState();
    const preview = state.jobs.find((job) => job.id === previewJobId && job.businessId === businessId);
    if (!preview) throw new Error("Solicita una vista previa del ejemplo.");
    const assets = demoPathAssets().map((asset) => MediaAsset.parse({
      ...asset, id: newId("asset"), businessId, originalPath: undefined, objectKey: undefined,
      location: "local", sourceDeviceId: preview.input.deviceId, importedAt: nowIso(),
    }));
    state.assets.unshift(...assets);
    const job = demoIntakeJob(state, businessId, "import_path", { phase: "import" }, {
      label: "Lote de Fuoco Lento", assetIds: assets.map(({ id }) => id), skipped: 0, warnings: 0,
    });
    return { jobId: job.id, status: job.status };
  },

  saveIntakeBatch(businessId: string, body: z.input<typeof BrowserBatchRequest>) {
    return demoIntakeJob(readState(), businessId, "intake_batch", {}, {
      label: "Subida desde el navegador", assetIds: body.assetIds, skipped: 0, warnings: 0,
    });
  },

  createIntakePiece(businessId: string, body: CreatePieceRequest) {
    const state = readState();
    const campaign = state.campaigns.find(({ id }) => id === body.campaignId);
    if (!campaign || campaign.businessId !== businessId) throw new Error("Elige una campaña de este negocio.");
    const now = nowIso();
    const contentId = newId("content");
    const resolvedStyle = resolveMockStyle(state, businessId, {
      styleId: body.styleId,
      styleReferenceId: body.styleReferenceId,
    });
    let currentRevisionId: string | undefined;
    if (resolvedStyle?.profile) {
      const revisionId = newId("revision");
      const deliverableId = newId("deliverable");
      const profile = resolvedStyle.profile;
      const [minShot, maxShot] = profile.cutRhythm.targetShotSec;
      const num = (v: number) => v.toLocaleString("es", { maximumFractionDigits: 2 });
      const meanRef = (minShot + maxShot) / 2;
      const sha = "a".repeat(64);
      const rev = Revision.parse({
        id: revisionId,
        contentId,
        number: 1,
        editPlan: {
          schemaVersion: 1,
          title: body.title,
          format: "9:16",
          fps: 30,
          clips: body.assetIds.slice(0, 4).map((assetId, idx) => ({
            assetId,
            start: 0,
            end: 2.8,
            crop: "center",
            speed: 1,
            keepAudio: true,
            volumeDb: 0,
            note: idx === 0 ? "Apertura con gancho principal" : `Plano de desarrollo ${idx + 1}`,
          })),
          subtitles: {
            enabled: profile.subtitles.style !== "none",
            language: "it",
            style: profile.subtitles.style === "none" ? "karaoke" : profile.subtitles.style,
            position: profile.subtitles.position,
            activeWordColor: profile.subtitles.highlightColor ?? "#E53935",
          },
          overlays: [],
          closingCard: { enabled: false, durationSec: 2 },
          colorProfile: profile.color.preset,
          styleGrade: profile.color.grade,
          style: {
            ...resolvedStyle,
            applied: ["subtitle_style", "subtitle_position", "color"],
          },
          rulesApplied: [],
          requireNarrationContinuity: false,
        },
        preview: {
          id: deliverableId,
          revisionId,
          kind: "preview",
          location: "synced",
          mime: "video/mp4",
          width: 720,
          height: 1280,
          durationSec: 11.2,
          sizeBytes: 9_400_000,
          sha256: sha,
          qa: {
            passed: true,
            fileSha256: sha,
            at: now,
            checks: [
              { name: "duration", passed: true, severity: "blocker", detail: "11.2 s en el contenedor." },
              { name: "resolution", passed: true, severity: "blocker", detail: "720×1280; esperado 720×1280." },
              {
                name: "style_shot_lengths",
                passed: false,
                severity: "warning",
                detail: `La referencia corta cada ${num(meanRef)} s (objetivo ${num(minShot)} a ${num(maxShot)} s) y tu reel corta cada 2,8 s de media. 1 de 4 planos están en el rango.`,
              },
              {
                name: "style_hook",
                passed: true,
                severity: "warning",
                detail: `Primer corte, pico o rótulo a ${num(Math.min(2.0, profile.hook.seconds))} s. Objetivo del gancho ${num(profile.hook.seconds)} s.`,
              },
              {
                name: "style_subtitles",
                passed: true,
                severity: "warning",
                detail: `Subtítulos esperados ${profile.subtitles.style} / ${profile.subtitles.position}. En el plan ${profile.subtitles.style} / ${profile.subtitles.position}.`,
              },
              ...(profile.music.cutOnBeat
                ? [
                    {
                      name: "style_beat",
                      passed: false,
                      severity: "warning" as const,
                      detail: "48 % de cortes a ±80 ms de un pulso. Objetivo 65 %.",
                    },
                  ]
                : []),
            ],
          },
          createdAt: now,
        },
        posterPath: "/demo/studio/v2-poster.webp",
        storyboardPaths: ["/demo/studio/v2-sb-01.webp", "/demo/studio/v2-sb-02.webp"],
        learnedRuleIds: [],
        createdAt: now,
      });
      state.revisions.push(rev);
      state.deliverablePlayableUrls[deliverableId] = "/demo/studio/dal-banco-al-forno-v2.mp4";
      currentRevisionId = revisionId;
    }
    const content = ContentItem.parse({
      id: contentId, businessId, campaignId: campaign.id, title: body.title, concept: body.objective,
      sourceAssetIds: body.assetIds, platforms: [body.platform], kind: "reel",
      status: currentRevisionId ? "in_review" : "draft",
      currentRevisionId,
      styleId: body.styleId,
      styleReferenceId: body.styleReferenceId,
      createdAt: now, updatedAt: now,
    });
    state.contents.push(content);
    campaign.contentIds.push(content.id);
    const job = demoIntakeJob(state, businessId, "render_preview", { contentId: content.id }, undefined, !currentRevisionId);
    return { content, job: { jobId: job.id, status: job.status } };
  },

  requestUpload(businessId: string, rawBody: unknown): z.infer<typeof UploadTicket> {
    const body = UploadRequestBody.parse(rawBody);
    const expires = new Date(Date.now() + 15 * 60_000).toISOString();
    return UploadTicket.parse({
      objectKey: `${businessId}/uploads/${Date.now()}-${body.fileName}`,
      uploadUrl: `https://demo-storage.marketing-os.invalid/upload/${encodeURIComponent(body.fileName)}`,
      expiresAt: expires,
    });
  },

  /**
   * A finished video uploaded as the next version, as `POST /v1/contents/:contentId/version-upload` and its
   * confirmation. The demo keeps no file and cannot probe it: the simulated probe reads the demo video the new version
   * will play (an H.264 render at 30 fps), and the content is `rendering` until the simulated processing ends.
   * Each confirmation is a new upload: the demo has no stored object to recognise.
   */
  uploadVersion(contentId: string, rawBody: unknown): UploadVersionResult {
    const body = RequestVersionUploadBody.parse(rawBody);
    const extension = body.fileName.slice(body.fileName.lastIndexOf(".")).toLowerCase();
    const mimes = DEMO_VERSION_FORMATS[extension];
    if (!mimes) throw new ApiClientError(415, "unsupported_media", "Sube un vídeo MP4 o MOV.");
    if (!mimes.includes(body.mime) && body.mime !== "application/octet-stream") {
      throw new ApiClientError(415, "unsupported_media", "El formato o tipo de material no está admitido.");
    }
    const tooLarge = uploadSizeBlocker(body.sizeBytes);
    if (tooLarge) throw new ApiClientError(422, "upload_rejected", tooLarge.message, { blockers: [tooLarge] });
    const state = readState();
    settleSimulatedRenders(state);
    const stored = state.contents.find((item) => item.id === contentId);
    if (!stored) throw notFound();
    const content = ContentItem.parse(stored);
    assertAllowed(newVersionBlocker(content));
    // The latest version with a verified HQ file, or else with a verified preview, lends its demo video.
    const versions = state.revisions.filter((item) => item.contentId === contentId).map((item) => Revision.parse(item))
      .toSorted((a, b) => b.number - a.number);
    const source = versions.find((item) => verifiedRender(item, "final")) ?? versions.find((item) => verifiedRender(item, "preview"));
    const file = source && (verifiedRender(source, "final") ?? verifiedRender(source, "preview"));
    if (!source || !file) throw new ApiClientError(409, "demo_source_missing", "La demostración no tiene un vídeo del que partir.");
    const check = checkUploadedVideo({
      container: "mov,mp4,m4a,3gp,3g2,mj2", width: file.width, height: file.height, durationSec: file.durationSec,
      fps: 30, videoCodec: "h264", audioCodec: "aac", hasAudio: true, hdr: null,
    });
    if (check.blockers.length) {
      throw new ApiClientError(422, "upload_rejected", uploadRefusal(check.blockers), { blockers: check.blockers });
    }
    const objectKey = `${content.businessId}/deliverable/${newId("deliverable")}/${body.fileName}`;
    const job = queueSimulatedRender(state, content.businessId, "import_version", `import_version:${contentId}:${objectKey}`, {
      contentId, source: { location: "remote", objectKey }, fileName: body.fileName, sizeBytes: body.sizeBytes, sha256: "0".repeat(64),
      sourceRevisionId: source.id, warnings: check.warnings, convert: check.convert,
    });
    updateContent(state, { ...content, status: "rendering", updatedAt: nowIso() });
    persistState(state);
    return { job: handle(job), warnings: check.warnings };
  },

  listCampaigns(businessId: string): Campaign[] {
    return readState()
      .campaigns.filter((c) => c.businessId === businessId)
      .map((c) => Campaign.parse(c));
  },

  createCampaign(businessId: string, body: CreateCampaignBody): Campaign {
    const state = readState();
    if (!state.businesses.some((b) => b.business.id === businessId)) throw notFound();
    const now = nowIso();
    const campaign = Campaign.parse({ ...body, id: newId("campaign"), businessId, createdAt: now, updatedAt: now });
    state.campaigns.push(campaign);
    persistState(state);
    return campaign;
  },

  getCampaign(campaignId: string): { campaign: Campaign; contents: ContentItem[] } {
    const state = readState();
    const campaign = state.campaigns.find((c) => c.id === campaignId);
    if (!campaign) throw new Error(`Campaña no encontrada: ${campaignId}`);
    const contents = state.contents
      .filter((item) => item.campaignId === campaignId)
      .map((item) => ContentItem.parse(item));
    return { campaign: Campaign.parse(campaign), contents };
  },

  getContent(contentId: string): { content: ContentItem; revisions: Revision[]; style?: RenderStyle } {
    const state = readState();
    settleSimulatedRenders(state);
    const content = state.contents.find((c) => c.id === contentId);
    if (!content) throw new Error(`Contenido no encontrado: ${contentId}`);
    const revisions = state.revisions
      .filter((r) => r.contentId === contentId)
      .sort((a, b) => a.number - b.number)
      .map((r) => Revision.parse(r));
    const parsedContent = ContentItem.parse(content);
    const style = resolveMockStyle(state, parsedContent.businessId, parsedContent);
    return { content: parsedContent, revisions, ...(style ? { style } : {}) };
  },

  /** Feedback on the current version, as `POST /v1/contents/:contentId/feedback`. It never changes the content. */
  sendFeedback(
    contentId: string,
    rawBody: unknown
  ): { job?: JobHandle; rule?: StyleRule } {
    const body = FeedbackBody.parse(rawBody);
    const state = readState();
    const { content, revision } = contentVersion(state, contentId, body.revisionId);
    assertAllowed(feedbackBlocker(content, revision.id));
    const bundle = state.businesses.find((b) => b.business.id === content.businessId);
    const text = (body.ruleText?.trim() || body.feedback.trim()).slice(0, 300);
    let rule = bundle?.preferences.rules.find((item) =>
      revision.learnedRuleIds.includes(item.id) && item.source.kind === "correction" && item.source.feedback === body.feedback);
    if (!rule && body.learnRule && text.length >= 3 && bundle) {
      rule = StyleRule.parse({
        id: newId("rule"), scope: "video", text, createdAt: nowIso(),
        source: { kind: "correction", contentId, revisionId: revision.id, feedback: body.feedback },
      });
      bundle.preferences = Preferences.parse({
        ...bundle.preferences, rules: [...bundle.preferences.rules, rule], version: bundle.preferences.version + 1,
      });
    }
    replaceRevision(state, withFeedback(revision, body.feedback, rule?.id));
    persistState(state);
    return { rule };
  },

  /**
   * Another version from the current one ("new"), or the current one reworked in place ("replace"),
   * as `POST /v1/contents/:contentId/revise`. The demo has no edit planner: the plan of the base version is reused.
   */
  reviseContent(contentId: string, rawBody: unknown): ReviseContentResult {
    const input = ReviseContentBody.parse(rawBody);
    const state = readState();
    const { content, revision: base } = contentVersion(state, contentId, input.revisionId);
    const previews = state.jobs.filter((job) => job.type === "render_preview" && job.input.contentId === contentId);
    const request = JSON.stringify({ editPlan: input.editPlan ?? null, feedback: input.editPlan ? null : base.feedback ?? null });
    if (input.mode === "replace") {
      const running = previews.find((job) => job.input.revisionId === base.id && job.input.mode === "replace" && isJobActive(job));
      if (running?.input.request === request) return { revision: base, job: handle(running) };
      assertAllowed(reworkBlocker(content, base));
    } else if (content.currentRevisionId !== base.id) {
      const job = previews.find((item) => item.idempotencyKey === previewKey(base.id) && item.input.revisionId === content.currentRevisionId);
      const current = job && state.revisions.find((item) => item.id === content.currentRevisionId);
      if (job && current) return { revision: Revision.parse(current), job: handle(job) };
      throw new ApiClientError(409, "stale_revision", "La versión seleccionada ya no es la actual.");
    }
    let planSource = base;
    if (input.mode !== "replace") {
      assertAllowed(newVersionBlocker(content));
      // After an uploaded version the plan comes from the latest generated one; with none, only uploads remain.
      const revisions = state.revisions.filter((item) => item.contentId === contentId).map((item) => Revision.parse(item));
      const source = planBase(revisions, content.currentRevisionId);
      assertAllowed(source.blocker);
      planSource = source.base ?? base;
    }
    if (!planSource.editPlan || (!input.editPlan && !base.feedback?.trim())) {
      throw new ApiClientError(409, "correction_missing", "Describe los cambios de esta versión antes de preparar otra.");
    }
    const plan = input.editPlan ?? planSource.editPlan;
    const now = nowIso();
    if (input.mode === "replace") {
      updateContent(state, { ...content, status: "rendering", updatedAt: now });
      const job = queueSimulatedRender(state, content.businessId, "render_preview", `render_preview:rework:${base.id}:${newId("job")}`, {
        contentId, revisionId: base.id, mode: "replace", plan, replacesPreviewId: base.preview?.id, request,
      });
      persistState(state);
      return { revision: base, job: handle(job) };
    }
    const revision = Revision.parse({ id: newId("revision"), contentId, number: base.number + 1, editPlan: plan, createdAt: now });
    state.revisions = [...state.revisions, revision];
    updateContent(state, { ...content, currentRevisionId: revision.id, status: "rendering", updatedAt: now });
    const job = queueSimulatedRender(state, content.businessId, "render_preview", previewKey(base.id), {
      contentId, revisionId: revision.id, basedOnRevisionId: planSource.id, plan, mode: "new",
    });
    persistState(state);
    return { revision, job: handle(job) };
  },

  /**
   * Choose the version in use, as `POST /v1/contents/:contentId/use`. Without a verified high quality file the
   * version waits as pending and the version in use does not change until that render succeeds.
   */
  useRevision(contentId: string, revisionId: string): UseRevisionResult {
    const state = readState();
    const { content, revision } = contentVersion(state, contentId, revisionId);
    const hasFinal = Boolean(verifiedRender(revision, "final"));
    // An uploaded version is used with its own file: it has no plan to render one from.
    if (!hasFinal && isUploadedVersion(revision)) {
      throw new ApiClientError(409, "upload_missing", "El vídeo subido de esta versión no superó sus controles. Súbelo otra vez.");
    }
    if (!hasFinal && !revision.editPlan) {
      throw new ApiClientError(409, "render_inputs_missing",
        "Esta versión es antigua y no conserva los datos con los que se generó. Crea otra versión para poder usarla en alta calidad.");
    }
    assertAllowed(versionUseBlocker(content, revision));
    const job = hasFinal ? undefined : queueFinalRender(state, content, revision);
    const next = chooseVersion(content, revision.id, hasFinal);
    const unchanged = next.inUseRevisionId === content.inUseRevisionId && next.pendingUseRevisionId === content.pendingUseRevisionId;
    const saved = unchanged ? content : updateContent(state, { ...next, updatedAt: nowIso() });
    persistState(state);
    return { content: saved, job: job && handle(job) };
  },

  deliverableUrl(deliverableId: string): z.infer<typeof SignedUrl> {
    const state = readState();
    const url = state.deliverablePlayableUrls[deliverableId];
    if (!url) {
      return SignedUrl.parse({
        location: "local",
        deviceId: state.devices[0]?.id,
      });
    }
    const absoluteUrl =
      url.startsWith("http://") || url.startsWith("https://")
        ? url
        : typeof window !== "undefined"
          ? `${window.location.origin}${url}`
          : `http://localhost:3000${url}`;

    return SignedUrl.parse({
      location: "remote",
      url: absoluteUrl,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    });
  },

  assetPosterUrl(assetId: string): z.infer<typeof SignedUrl> {
    const state = readState();
    const asset = state.assets.find((a) => a.id === assetId);
    const poster = asset?.derived.posterPath;
    if (!poster || (!poster.startsWith("/") && !poster.startsWith("http"))) {
      return SignedUrl.parse({ location: "local", deviceId: state.devices[0]?.id });
    }
    const absoluteUrl =
      poster.startsWith("http://") || poster.startsWith("https://")
        ? poster
        : typeof window !== "undefined"
          ? `${window.location.origin}${poster}`
          : `http://localhost:3000${poster}`;
    return SignedUrl.parse({
      location: "remote",
      url: absoluteUrl,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    });
  },

  revisionImageUrl(revisionId: string, file = "poster"): z.infer<typeof SignedUrl> {
    const state = readState();
    const rev = state.revisions.find((r) => r.id === revisionId);
    let rel: string | undefined;
    if (file === "poster") {
      rel = rev?.posterPath;
    } else {
      const match = file.match(/^storyboard-(\d{2})$/);
      if (match) {
        const index = Number(match[1]) - 1;
        rel = rev?.storyboardPaths[index];
      }
    }
    if (!rel || (!rel.startsWith("/") && !rel.startsWith("http"))) {
      return SignedUrl.parse({ location: "local", deviceId: state.devices[0]?.id });
    }
    const absoluteUrl =
      rel.startsWith("http://") || rel.startsWith("https://")
        ? rel
        : typeof window !== "undefined"
          ? `${window.location.origin}${rel}`
          : `http://localhost:3000${rel}`;
    return SignedUrl.parse({
      location: "remote",
      url: absoluteUrl,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    });
  },

  saveCalendar(calendar: Calendar): Calendar {
    const state = readState();
    settleSimulatedRenders(state);
    for (const entry of calendar.entries) {
      if (entry.status !== "confirmed") continue;
      const content = state.contents.find(({ id, businessId }) => id === entry.contentId && businessId === calendar.businessId);
      const refusal = content
        ? calendarEntryBlocker(entry, ContentItem.parse(content))
        : "La entrada del calendario no coincide con un contenido elegible (" + entry.contentId + ").";
      if (refusal) throw new ApiClientError(400, "validation_error", refusal);
    }
    const saved = Calendar.parse({ ...calendar, version: calendar.version + 1 });
    state.calendars = [...state.calendars.filter((item) => item.businessId !== saved.businessId), saved];
    persistState(state);
    return saved;
  },

  getCalendar(businessId: string): Calendar {
    const state = readState();
    const found = state.calendars.find((c) => c.businessId === businessId);
    return Calendar.parse(found ?? { businessId, entries: [], version: 1 });
  },

  listJobs(businessId?: string): Job[] {
    const state = readState();
    settleSimulatedRenders(state);
    const jobs = state.jobs;
    const filtered = businessId ? jobs.filter((j) => j.businessId === businessId) : jobs;
    return filtered.map((j) => Job.parse(j));
  },

  getJob(jobId: string): Job {
    const state = readState();
    settleSimulatedRenders(state);
    const job = state.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error(`Trabajo no encontrado: ${jobId}`);
    return Job.parse(job);
  },

  createJob(rawBody: unknown): JobHandle {
    const body = CreateJobBody.parse(rawBody);
    const state = readState();
    const ts = nowIso();
    const job = Job.parse({
      id: newId("job"),
      businessId: body.businessId,
      type: body.type,
      status: "queued",
      progress: 0,
      progressLabel: "En cola de ejecución",
      compute: body.compute,
      idempotencyKey: body.idempotencyKey,
      attempts: 0,
      maxAttempts: 3,
      input: body.input,
      createdAt: ts,
      updatedAt: ts,
    });
    state.jobs = [job, ...state.jobs];
    persistState(state);
    return JobHandle.parse({ jobId: job.id, status: job.status });
  },

  listNotifications(businessId?: string): Notification[] {
    const list = readState().notifications;
    const filtered = businessId ? list.filter((n) => n.businessId === businessId) : list;
    return filtered.map((n) => Notification.parse(n));
  },

  markNotificationRead(notificationId: string): Notification {
    const state = readState();
    const found = state.notifications.find((n) => n.id === notificationId);
    if (!found) throw new Error(`Notificación no encontrada: ${notificationId}`);
    found.read = true;
    persistState(state);
    return Notification.parse(found);
  },

  linkStart(businessId: string): z.infer<typeof LinkStartResponse> {
    const code = randomCode8();
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    return LinkStartResponse.parse({
      code,
      expiresAt,
      verifyUrl: `http://localhost:3000/app/settings?code=${code}&businessId=${businessId}`,
    });
  },

  listDevices(businessId: string): Device[] {
    return readState().devices.filter((d) => d.businessIds.includes(businessId));
  },

  extensionStatus(businessId?: string): ExtensionStatusResponse {
    const state = readState();
    const active = state.devices
      .filter((d) => !d.revokedAt && (d.kind === "extension" || d.name === ANALYTICS_EXTENSION_NAME))
      .filter((d) => !businessId || d.businessIds.includes(businessId));
    const mapped = active.map((d) => ({
      deviceId: d.id,
      name: d.name,
      businessId: businessId ?? d.businessIds[0]!,
      pairedAt: d.pairedAt,
      lastSeenAt: d.lastSeenAt,
      lastReadAt: d.metadata?.lastReadAt ?? d.lastSeenAt,
      lastIngestAt: d.metadata?.lastIngestAt,
      lastIngestAccepted: d.metadata?.lastIngestAccepted,
      online: Boolean(d.workerOnline),
      browser: d.metadata?.browser,
      browserVersion: d.metadata?.browserVersion,
      os: d.metadata?.os,
      platform: d.metadata?.platform,
      extensionVersion: d.metadata?.extensionVersion,
      extensionId: d.metadata?.extensionId,
    }));
    const primary = mapped[0];
    return ExtensionStatusResponse.parse({
      paired: mapped.length > 0,
      connected: mapped.some((d) => d.online),
      activeCount: mapped.length,
      browser: primary?.browser,
      browserVersion: primary?.browserVersion,
      os: primary?.os,
      platform: primary?.platform,
      extensionVersion: primary?.extensionVersion,
      extensionId: primary?.extensionId,
      pairedAt: primary?.pairedAt,
      lastSeenAt: primary?.lastSeenAt,
      lastReadAt: primary?.lastReadAt,
      lastIngestAt: primary?.lastIngestAt,
      recentReadingsCount: primary?.lastIngestAccepted ?? 0,
      devices: mapped,
    });
  },

  systemStatus(): SystemStatusResponse {
    return SystemStatusResponse.parse({
      apiOk: true,
      database: "memory",
      supabaseConnected: false,
      storageConfigured: false,
      minimaxAvailable: true,
      minimaxLabel: "MiniMax M4",
      checkedAt: nowIso(),
    });
  },

  revokeDevice(deviceId: string): Device {
    const state = readState();
    const found = state.devices.find((d) => d.id === deviceId);
    if (!found) throw new Error(`Dispositivo no encontrado: ${deviceId}`);
    found.revokedAt = nowIso();
    found.workerOnline = false;
    persistState(state);
    return found;
  },

  searchBusiness(businessId: string, rawQuery: string, limit = 30): z.infer<typeof SearchResponse> {
    const query = rawQuery.trim();
    if (!query) return { query: "", results: [], total: 0 };
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    const contents = state.contents.filter((c) => c.businessId === businessId);
    const contentIds = new Set(contents.map((c) => c.id));
    const contentsById = new Map(contents.map((c) => [c.id, c]));
    const revisions = state.revisions.filter((r) => contentIds.has(r.contentId));
    const assets = state.assets.filter((a) => a.businessId === businessId);
    const campaigns = state.campaigns.filter((c) => c.businessId === businessId);
    const calendar = state.calendars.find((c) => c.businessId === businessId);

    const results: z.infer<typeof SearchResponse>["results"] = [];
    for (const { keywords, ...entry } of bundle ? analyticsSearchEntries(bundle.business) : []) {
      const score = Math.max(
        scoreTextMatch(query, entry.title, 1.4),
        scoreTextMatch(query, entry.subtitle),
        ...keywords.map((keyword) => scoreTextMatch(query, keyword, 0.9)),
      );
      if (score > 0) results.push({ ...entry, kind: "analytics", score });
    }

    for (const item of contents) {
      const revTexts = revisions
        .filter((r) => r.contentId === item.id)
        .flatMap((r) => [
          r.feedback,
          r.editPlan?.title,
          ...(r.editPlan?.overlays.map((o) => o.text) ?? []),
          ...(r.editPlan?.clips.map((c) => DEMO_TRANSCRIPTS[c.assetId]) ?? []),
        ]);
      const fields = [
        { text: item.title, weight: 1.4 },
        { text: item.copy.caption, weight: 1.1 },
        { text: item.concept, weight: 1.0 },
        { text: item.status, weight: 0.7 },
        ...revTexts.map((text) => ({ text, weight: 0.9 })),
      ];
      let best = 0;
      let snippet: string | undefined;
      for (const f of fields) {
        const s = scoreTextMatch(query, f.text, f.weight);
        if (s > best) {
          best = s;
          if (f.text && f.text !== item.title) snippet = f.text.slice(0, 120);
        }
      }
      if (best > 0) {
        results.push({
          id: item.id,
          kind: "content",
          title: item.title,
          subtitle: item.copy.caption || item.concept || item.kind,
          snippet,
          href: `/app/studio/${item.id}`,
          status: item.status,
          score: best,
        });
      }
    }

    for (const rev of revisions) {
      const content = contentsById.get(rev.contentId);
      const candidates = [
        { text: `${content?.title ?? ""} v${rev.number}`, weight: 1.15 },
        { text: rev.feedback, weight: 1.1 },
        { text: rev.editPlan?.title, weight: 1.0 },
      ];
      let best = 0;
      let snippet: string | undefined;
      for (const f of candidates) {
        const s = scoreTextMatch(query, f.text, f.weight);
        if (s > best) {
          best = s;
          if (f.text) snippet = f.text.slice(0, 120);
        }
      }
      if (best > 0) {
        results.push({
          id: rev.id,
          kind: "revision",
          title: content ? `${content.title} · v${rev.number}` : `Revisión v${rev.number}`,
          subtitle: rev.feedback ? `Corrección: ${rev.feedback}` : `Revisión ${rev.number}`,
          snippet,
          href: `/app/studio/${rev.contentId}?rev=${rev.id}`,
          status: revisionSearchStatus(content && ContentItem.parse(content), Revision.parse(rev)),
          score: best,
        });
      }
    }

    for (const rule of bundle?.preferences.rules ?? []) {
      const feedback = rule.source.kind === "correction" ? rule.source.feedback : undefined;
      const captions = (rule.attachments ?? []).map((a) => a.caption).filter(Boolean).join(" · ");
      const best = Math.max(
        scoreTextMatch(query, rule.text, 1.3),
        scoreTextMatch(query, feedback, 1.0),
        scoreTextMatch(query, captions, 0.9),
        scoreTextMatch(query, rule.scope, 0.65)
      );
      if (best > 0) {
        results.push({
          id: rule.id,
          kind: "rule",
          title: rule.text,
          subtitle: `${rule.scope} · ${rule.active ? "Activa" : "Pausada"}`,
          snippet: feedback || captions || undefined,
          href: `/app/rules?rule=${rule.id}`,
          status: rule.active ? "active" : "paused",
          score: best,
        });
      }
    }

    for (const asset of assets) {
      const transcript = DEMO_TRANSCRIPTS[asset.id];
      const analysis = asset.analysis;
      const fields = [
        { text: asset.fileName, weight: 1.3 },
        { text: analysis?.description, weight: 1.15 },
        { text: analysis?.tags.join(", "), weight: 1.05 },
        { text: analysis?.moments.map((m) => m.label).join(" · "), weight: 1.0 },
        { text: analysis?.category, weight: 0.9 },
        { text: transcript, weight: 0.95 },
      ];
      let best = 0;
      let snippet: string | undefined;
      for (const f of fields) {
        const s = scoreTextMatch(query, f.text, f.weight);
        if (s > best) {
          best = s;
          if (f.text && f.text !== asset.fileName) snippet = f.text.slice(0, 120);
        }
      }
      if (best > 0) {
        results.push({
          id: asset.id,
          kind: "asset",
          title: asset.fileName,
          subtitle: analysis?.description ?? asset.kind,
          snippet,
          href: `/app/studio?tab=inventory&asset=${asset.id}`,
          status: analysis?.quality ?? asset.location,
          score: best,
        });
      }
    }

    for (const camp of campaigns) {
      const best = Math.max(
        scoreTextMatch(query, camp.title, 1.3),
        scoreTextMatch(query, camp.objective, 1.05)
      );
      if (best > 0) {
        results.push({
          id: camp.id,
          kind: "campaign",
          title: camp.title,
          subtitle: camp.objective,
          href: `/app/studio?campaign=${camp.id}`,
          status: camp.status,
          score: best,
        });
      }
    }

    for (const entry of calendar?.entries ?? []) {
      const content = contentsById.get(entry.contentId);
      const title = content?.title ?? entry.contentId;
      const best = Math.max(
        scoreTextMatch(query, title, 1.05),
        scoreTextMatch(query, entry.platform, 1.0),
        scoreTextMatch(query, entry.date, 0.95),
        scoreTextMatch(query, entry.note, 1.0)
      );
      if (best > 0) {
        results.push({
          id: `${entry.contentId}:${entry.platform}:${entry.date}`,
          kind: "calendar",
          title: `${title} (${entry.platform})`,
          subtitle: entry.date,
          href: "/app/calendar",
          status: entry.status,
          score: best,
        });
      }
    }

    results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    return SearchResponse.parse({
      query,
      results: results.slice(0, Math.max(1, Math.min(limit, 100))),
      total: results.length,
    });
  },

  latestWebsiteBuild(businessId: string): LatestWebsiteBuild {
    const state = readState();
    const bucket = ensureAnalyticsBucket(state, businessId);
    persistState(state);
    return bucket.latestWebsiteBuild;
  },

  analyticsReport(businessId: string, days: number): AnalyticsReport {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const bucket = ensureAnalyticsBucket(state, businessId);
    const contents = state.contents.filter((c) => c.businessId === businessId);
    persistState(state);
    return buildMockAnalyticsReport(bundle.business, bucket, contents, days);
  },

  listIntegrations(businessId: string): IntegrationSummary[] {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const bucket = ensureAnalyticsBucket(state, businessId);
    persistState(state);
    return buildMockSocialAnalytics(bundle.business, bucket, 30).integrations;
  },

  disconnectIntegration(businessId: string, provider: AnalyticsProviderId): IntegrationSummary {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const bucket = ensureAnalyticsBucket(state, businessId);
    if (provider === "umami") {
      bucket.umami = { ...bucket.umami, enabled: false };
      if (bundle.business.website?.umami) {
        bundle.business.website.umami.enabled = false;
      }
    }
    const updated: IntegrationSummary = {
      provider,
      status: "disconnected",
      mode: provider === "umami" ? "umami_cloud" : "none",
      configuredOnServer: true,
      missingEnv: [],
      hasCredentials: false,
    };
    bucket.integrations[provider] = updated;
    persistState(state);
    return updated;
  },

  socialAnalytics(businessId: string, days: number): SocialAnalyticsResponse {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const bucket = ensureAnalyticsBucket(state, businessId);
    persistState(state);
    return buildMockSocialAnalytics(bundle.business, bucket, days);
  },

  webAnalytics(businessId: string, daysOrQuery: number | WebAnalyticsFilters): WebAnalyticsResponse {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const bucket = ensureAnalyticsBucket(state, businessId);
    persistState(state);
    return buildMockWebAnalytics(bundle.business, bucket, daysOrQuery);
  },

  saveAnalyticsFiles(businessId: string, daily: AnalyticsDailySnapshot[], posts: AnalyticsPostSnapshot[]) {
    const state = readState();
    const bucket = ensureAnalyticsBucket(state, businessId);
    const keyedDaily = new Map([...bucket.daily, ...daily].map((row) => [row.provider + ":" + row.date + ":" + row.source, row]));
    const keyedPosts = new Map([...bucket.posts, ...posts].map((row) => [row.provider + ":" + row.externalId + ":" + row.source, row]));
    bucket.daily = [...keyedDaily.values()];
    bucket.posts = [...keyedPosts.values()];
    persistState(state);
  },

  importAnalyticsCsv(businessId: string, body: ImportCsvBody): ImportCsvResponse {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const bucket = ensureAnalyticsBucket(state, businessId);
    const contents = state.contents.filter((c) => c.businessId === businessId);
    const res = mockImportCsv(bundle.business, bucket, contents, body);
    persistState(state);
    return res;
  },

  saveUmamiConfig(businessId: string, body: SaveUmamiConfigBody): SaveUmamiConfigResponse {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const bucket = ensureAnalyticsBucket(state, businessId);
    const res = mockSaveUmamiConfig(bundle.business, bucket, body);
    bundle.business = Business.parse({
      ...bundle.business,
      website: { ...(bundle.business.website ?? {}), umami: res.umami },
      version: bundle.business.version + 1,
      updatedAt: nowIso(),
    });
    persistState(state);
    return res;
  },

  listStyleReferences(businessId: string): StyleReference[] {
    const state = readState();
    return (state.styleReferences ?? [])
      .filter((ref) => ref.businessId === businessId)
      .map((ref) => StyleReference.parse(ref));
  },

  getStyleReference(businessId: string, referenceId: string): StyleReference {
    const state = readState();
    const found = (state.styleReferences ?? []).find(
      (ref) => ref.businessId === businessId && ref.id === referenceId
    );
    if (!found) throw new Error("Referencia de estilo no encontrada.");
    return StyleReference.parse(found);
  },

  createStyleReferenceLink(
    businessId: string,
    body: { url: string; userBrief: string }
  ): { reference: StyleReference; job: JobHandle } {
    const state = readState();
    const link = publicReferenceLink(body.url);
    if (!link) {
      throw new Error(
        "Introduce un enlace HTTPS a un vídeo público de YouTube, TikTok, Instagram, Facebook o Vimeo."
      );
    }
    const now = nowIso();
    const id = newId("styleReference");
    const reference = StyleReference.parse({
      id,
      businessId,
      source: { kind: "link", ...link },
      userBrief: body.userBrief.trim(),
      status: "analysing",
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
    const job = Job.parse({
      id: newId("job"),
      businessId,
      type: "analyze_reference",
      status: "processing",
      progress: 0.45,
      progressLabel: "Analizando planos, ritmo de cortes y paleta de color",
      compute: "local",
      idempotencyKey: `style-reference:${id}`,
      attempts: 1,
      maxAttempts: 3,
      input: { referenceId: id, source: reference.source, userBrief: reference.userBrief },
      createdAt: now,
      updatedAt: now,
    });
    state.styleReferences = [reference, ...(state.styleReferences ?? [])];
    state.jobs = [job, ...state.jobs];
    persistState(state);
    return { reference, job: JobHandle.parse({ jobId: job.id, status: job.status }) };
  },

  requestStyleReferenceUpload(
    businessId: string,
    body: { fileName: string; mime: string; sizeBytes: number; userBrief: string }
  ): z.infer<typeof UploadTicket> & { uploadId: string } {
    if (body.sizeBytes > MAX_UPLOAD_BYTES) {
      throw new Error(
        "El vídeo supera el límite de 50 MB. Analízalo en el equipo con add_style_reference."
      );
    }
    const state = readState();
    const uploadId = newId("styleReference");
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    state.pendingStyleUploads ??= {};
    state.pendingStyleUploads[uploadId] = {
      uploadId,
      businessId,
      fileName: body.fileName,
      mime: body.mime,
      sizeBytes: body.sizeBytes,
      userBrief: body.userBrief.trim(),
      expiresAt,
    };
    persistState(state);
    return {
      uploadId,
      objectKey: `${businessId}/style-reference/${uploadId}/${body.fileName}`,
      uploadUrl: `https://demo-storage.marketing-os.invalid/style-reference/${encodeURIComponent(body.fileName)}`,
      expiresAt,
    };
  },

  completeStyleReferenceUpload(
    businessId: string,
    body: { uploadId: string; sha256: string }
  ): { reference: StyleReference; job: JobHandle } {
    const state = readState();
    const pending = state.pendingStyleUploads?.[body.uploadId];
    if (!pending || pending.businessId !== businessId) {
      throw new Error("No se encontró la subida reservada.");
    }
    const now = nowIso();
    const reference = StyleReference.parse({
      id: pending.uploadId,
      businessId,
      source: {
        kind: "upload",
        fileName: pending.fileName,
        sha256: body.sha256,
        sizeBytes: pending.sizeBytes,
      },
      userBrief: pending.userBrief,
      status: "analysing",
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
    const job = Job.parse({
      id: newId("job"),
      businessId,
      type: "analyze_reference",
      status: "processing",
      progress: 0.42,
      progressLabel: `Analizando ${pending.fileName} en el equipo local`,
      compute: "local",
      idempotencyKey: `style-reference:${reference.id}`,
      attempts: 1,
      maxAttempts: 3,
      input: { referenceId: reference.id, source: reference.source, userBrief: reference.userBrief },
      createdAt: now,
      updatedAt: now,
    });
    delete state.pendingStyleUploads![body.uploadId];
    state.styleReferences = [reference, ...(state.styleReferences ?? [])];
    state.jobs = [job, ...state.jobs];
    persistState(state);
    return { reference, job: JobHandle.parse({ jobId: job.id, status: job.status }) };
  },

  updateStyleReference(
    businessId: string,
    referenceId: string,
    body: { profile: StyleProfile; expectedVersion: number }
  ): StyleReference {
    const state = readState();
    const list = state.styleReferences ?? [];
    const idx = list.findIndex((ref) => ref.businessId === businessId && ref.id === referenceId);
    if (idx < 0) throw new Error("Referencia de estilo no encontrada.");
    const current = StyleReference.parse(list[idx]);
    if (current.version !== body.expectedVersion) {
      throw new Error("La referencia cambió. Carga la versión actual.");
    }
    if (current.status !== "ready") {
      throw new Error("La referencia aún no está lista.");
    }
    const updated = StyleReference.parse({
      ...current,
      profile: StyleProfile.parse(body.profile),
      version: current.version + 1,
      updatedAt: nowIso(),
    });
    list[idx] = updated;
    state.styleReferences = list;
    persistState(state);
    return updated;
  },

  recordStyleAnalysis(
    businessId: string,
    referenceId: string,
    body: { visual: StyleVisualAnalysis; name?: string; expectedVersion: number }
  ): StyleReference {
    const state = readState();
    const list = state.styleReferences ?? [];
    const idx = list.findIndex((ref) => ref.businessId === businessId && ref.id === referenceId);
    if (idx < 0) throw new Error("Referencia de estilo no encontrada.");
    const current = StyleReference.parse(list[idx]);
    if (current.version !== body.expectedVersion) {
      throw new Error("La referencia cambió. Carga la versión actual.");
    }
    const visual = StyleVisualAnalysis.parse(body.visual);
    const profile = current.profile ?? deriveStyleProfile(current, visual, body.name);
    const updated = StyleReference.parse({
      ...current,
      visual,
      profile,
      status: "ready",
      version: current.version + 1,
      updatedAt: nowIso(),
    });
    list[idx] = updated;
    state.styleReferences = list;
    persistState(state);
    return updated;
  },

  deleteStyleReference(businessId: string, referenceId: string): { deleted: true } {
    const state = readState();
    const list = state.styleReferences ?? [];
    if (!list.some((ref) => ref.businessId === businessId && ref.id === referenceId)) {
      throw new Error("Referencia de estilo no encontrada.");
    }
    state.styleReferences = list.filter(
      (ref) => !(ref.businessId === businessId && ref.id === referenceId)
    );
    const now = nowIso();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (bundle?.preferences.styles?.some((s) => s.referenceIds.includes(referenceId))) {
      bundle.preferences = Preferences.parse({
        ...bundle.preferences,
        styles: bundle.preferences.styles.map((s) =>
          s.referenceIds.includes(referenceId)
            ? {
                ...s,
                referenceIds: s.referenceIds.filter((id) => id !== referenceId),
                version: s.version + 1,
                updatedAt: now,
              }
            : s
        ),
        version: bundle.preferences.version + 1,
      });
    }
    for (const content of state.contents) {
      if (content.businessId === businessId && content.styleReferenceId === referenceId) {
        content.styleReferenceId = undefined;
        content.updatedAt = now;
      }
    }
    state.jobs = state.jobs.map((job) =>
      job.type === "analyze_reference" && job.input.referenceId === referenceId && job.status === "processing"
        ? Job.parse({ ...job, status: "cancelled", updatedAt: now, finishedAt: now })
        : job
    );
    persistState(state);
    return { deleted: true };
  },

  listBusinessStyles(businessId: string): BusinessStyle[] {
    const bundle = mockStore.getBusiness(businessId);
    return (bundle.preferences.styles ?? []).map((style) => BusinessStyle.parse(style));
  },

  getBusinessStyle(businessId: string, styleId: string): BusinessStyle {
    const found = mockStore.listBusinessStyles(businessId).find((style) => style.id === styleId);
    if (!found) throw new Error("Estilo del negocio no encontrado.");
    return found;
  },

  saveBusinessStyle(
    businessId: string,
    body: { name: string; profile?: StyleProfile; referenceId?: string }
  ): BusinessStyle {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const ref = body.referenceId
      ? (state.styleReferences ?? []).find(
          (item) => item.businessId === businessId && item.id === body.referenceId
        )
      : undefined;
    if (ref && ref.status !== "ready") {
      throw new Error("La referencia aún no está lista.");
    }
    const sourceProfile = body.profile ?? ref?.profile;
    if (!sourceProfile) {
      throw new Error("Selecciona una referencia lista o proporciona un perfil.");
    }
    const now = nowIso();
    const style = BusinessStyle.parse({
      id: newId("businessStyle"),
      businessId,
      name: body.name.trim(),
      profile: { ...sourceProfile, name: body.name.trim() },
      referenceIds: ref ? [ref.id] : [],
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
    bundle.preferences = Preferences.parse({
      ...bundle.preferences,
      styles: [...(bundle.preferences.styles ?? []), style],
      version: bundle.preferences.version + 1,
    });
    persistState(state);
    return style;
  },

  updateBusinessStyle(
    businessId: string,
    styleId: string,
    body: { name?: string; profile?: StyleProfile; expectedVersion: number }
  ): BusinessStyle {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const current = (bundle.preferences.styles ?? []).find((item) => item.id === styleId);
    if (!current) throw new Error("Estilo del negocio no encontrado.");
    if (current.version !== body.expectedVersion) {
      throw new Error("El estilo cambió. Carga la versión actual.");
    }
    const nextName = (body.name ?? body.profile?.name ?? current.name).trim();
    const updated = BusinessStyle.parse({
      ...current,
      name: nextName,
      profile: { ...(body.profile ?? current.profile), name: nextName },
      version: current.version + 1,
      updatedAt: nowIso(),
    });
    bundle.preferences = Preferences.parse({
      ...bundle.preferences,
      styles: (bundle.preferences.styles ?? []).map((item) => (item.id === styleId ? updated : item)),
      version: bundle.preferences.version + 1,
    });
    persistState(state);
    return updated;
  },

  deleteBusinessStyle(businessId: string, styleId: string): { deleted: true } {
    const state = readState();
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    if (!bundle) throw new Error(`Negocio no encontrado: ${businessId}`);
    const current = (bundle.preferences.styles ?? []).find((item) => item.id === styleId);
    if (!current) throw new Error("Estilo del negocio no encontrado.");
    const now = nowIso();
    bundle.preferences = Preferences.parse({
      ...bundle.preferences,
      styles: (bundle.preferences.styles ?? []).filter((item) => item.id !== styleId),
      version: bundle.preferences.version + 1,
    });
    for (const content of state.contents) {
      if (content.businessId === businessId && content.styleId === styleId) {
        content.styleId = undefined;
        content.updatedAt = now;
      }
    }
    persistState(state);
    return { deleted: true };
  },

  attachStyleToContent(
    businessId: string,
    contentId: string,
    rawSelection: z.input<typeof StyleSelection>
  ): ContentItem {
    const selection = StyleSelection.parse(rawSelection);
    const state = readState();
    const content = state.contents.find((item) => item.businessId === businessId && item.id === contentId);
    if (!content) throw new Error(`Contenido no encontrado: ${contentId}`);
    resolveMockStyle(state, businessId, selection, true);
    content.styleId = selection.styleId;
    content.styleReferenceId = selection.styleReferenceId;
    content.version += 1;
    content.updatedAt = nowIso();
    persistState(state);
    return ContentItem.parse(content);
  },

  styleReferenceVideoUrl(businessId: string, referenceId: string): z.infer<typeof SignedUrl> {
    return this.styleReferenceMedia(businessId, referenceId).video;
  },

  styleReferenceMedia(businessId: string, referenceId: string): StyleReferenceMedia {
    const state = readState();
    const ref = (state.styleReferences ?? []).find(
      (item) => item.businessId === businessId && item.id === referenceId
    );
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const toSigned = (url?: string | null): z.infer<typeof SignedUrl> => {
      if (!url || (!url.startsWith("/demo/") && !url.startsWith("http://") && !url.startsWith("https://"))) {
        return SignedUrl.parse({ location: "local", deviceId: state.devices[0]?.id });
      }
      const absoluteUrl =
        url.startsWith("http://") || url.startsWith("https://")
          ? url
          : typeof window !== "undefined"
            ? `${window.location.origin}${url}`
            : `http://localhost:3000${url}`;
      return SignedUrl.parse({ location: "remote", url: absoluteUrl, expiresAt });
    };
    const videoUrl = ref ? state.referenceVideoUrls?.[ref.id] : undefined;
    return StyleReferenceMedia.parse({
      video: toSigned(videoUrl),
      ...(ref?.contactSheetPath ? { contactSheet: toSigned(ref.contactSheetPath) } : {}),
      keyframes: (ref?.keyframes ?? []).map((frame) => ({
        path: frame.path,
        media: toSigned(frame.path),
      })),
    });
  },
};

function resolveMockStyle(
  state: ExtendedMockState,
  businessId: string,
  selection: { styleId?: string; styleReferenceId?: string },
  strict = false
): RenderStyle | undefined {
  if (selection.styleId) {
    const bundle = state.businesses.find((b) => b.business.id === businessId);
    const style = bundle?.preferences.styles?.find((item) => item.id === selection.styleId);
    if (!style) {
      if (strict) throw new Error("Estilo del negocio no encontrado.");
      return undefined;
    }
    return RenderStyle.parse({ styleId: style.id, profile: style.profile, applied: [] });
  }
  if (selection.styleReferenceId) {
    const ref = (state.styleReferences ?? []).find(
      (item) => item.businessId === businessId && item.id === selection.styleReferenceId
    );
    if (!ref) {
      if (strict) throw new Error("Referencia de estilo no encontrada.");
      return undefined;
    }
    const style = referenceRenderStyle(ref);
    if (!style) {
      if (strict) throw new Error("La referencia aún no está lista.");
      return undefined;
    }
    return style;
  }
  return undefined;
}
