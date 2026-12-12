import { analyticsProfiles, dailyAtLocal } from "@mos/analytics";
import { ANALYTICS_EXTENSION_NAME, AnalyticsIngestBatch, type DeviceMetadata, type ExtensionClientMetadata } from "@mos/schemas";
import { getConnInfo } from "@hono/node-server/conninfo";
import { deviceLink } from "./link.ts";
import { StorageInputError, StorageUnavailable, MAX_UPLOAD_BYTES, MAX_VERSION_UPLOAD_BYTES, type ObjectStorage } from "@mos/storage";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { z } from "zod";
import {
  API_ROUTES, AnalyticsQuery, AssetId, AttachmentId, BuildWebsiteBody, BusinessId, Calendar, CampaignId, ContentId, Deliverable, DeliverableId, DeviceId,
  EditPlan, LocalWorkerJobType, WebAnalyticsFilters, WebsiteBuildResult,
  INTAKE_DERIVATIVES, PathIntakeJobInput, type IntakeDerivative,
  IsoDate, JobError, JobId, NotificationId, RevisionId, RuleId, newId, newVersionBlocker, reworkBlocker, websiteArchive, type Job,
} from "@mos/schemas";
import { type Actor, type VerifyUser, authenticate, hash, scoped } from "./auth.ts";
import { ApiFailure, conflict, invalid, missing } from "./errors.ts";
import { BrandPatch, CreateBusinessInput, RuleBody, addRule, attachRuleImageToPreferences, bundle, compareAndPut, createBusiness, createCampaign, deleteRuleAttachment, getRow,
  patchBrand, patchBusiness, requireScope, setRuleActive, updatePreferences, updateRuleAttachment,
} from "./operations.ts";
import { assertAllowed, isActivePreview, recordFeedback, releaseEndedPreviews, releaseFailedPreview, useRevision } from "./versions.ts";
import { assertLease, enqueue, enqueueRender, finishJob, guardDevice } from "./queue.ts";
import { assertRenderObject, publishRender, renderAttemptFile } from "./render-result.ts";
import { applyPush, pullChanges } from "./sync-routes.ts";
import type { Repo, Transaction } from "./repo.ts";
import { buildWebsite } from "./website.ts";
import { digest } from "./digest.ts";
import { reviseContent, type RevisionPlanner } from "./revise.ts";
import { editorialAnalytics } from "./analytics-report.ts";
import { createAnalyticsService, type AnalyticsService } from "./analytics-service.ts";
import { umamiTraffic } from "./analytics-umami.ts";
import { assetKeyParts, inspectAsset, sharedAsset, uploadFormat } from "./asset-upload.ts";
import { ComputeJobBody, createCompute, type Compute } from "./compute.ts";
import { inspectRuleAttachment, ruleAttachmentKeyParts, validateRuleAttachmentFormat } from "./rule-attachments.ts";
import { searchBusiness } from "./search.ts";
import { completePath, confirmPath, createPiece, intakeMediaFile, previewPath, saveBrowserBatch } from "./intake.ts";
import { chatPaths, type minimaxChat } from "./chat.ts";
import {
  assertImportObjects, completeVersionUpload, discardEndedUpload, importResult, publishUploadedVersion, requestVersionUpload, versionSource,
} from "./version-upload.ts";
import { CHAT_BODY_BYTES } from "./chat-limits.ts";
import { onboardingResearchPath, type minimaxOnboardingResearch } from "./onboarding-research.ts";

import { BusinessStyleId, StyleReferenceId } from "@mos/schemas";
import * as styles from "./style-references.ts";

export interface AppOptions {
  repo: Repo;
  verifyUser: VerifyUser;
  storage?: Pick<ObjectStorage, "upload" | "deliverableUrl" | "signedUrl" | "objectSize" | "readObject" | "remove" | "versionUploadMaxBytes">;
  webOrigin?: string;
  chat?: ReturnType<typeof minimaxChat>;
  onboardingResearch?: ReturnType<typeof minimaxOnboardingResearch>;
  linkVerifyUrl?: string;
  revisionPlanner?: RevisionPlanner;
  analytics?: ReturnType<typeof editorialAnalytics>;
  analyticsService?: AnalyticsService;
  compute?: Compute;
  databaseKind?: "supabase" | "postgres" | "memory";
}

type Env = { Variables: { actor: Actor } };
export type AppContext = Context<Env>;

export async function readBody<S extends z.ZodType>(context: AppContext, schema: S): Promise<z.output<S>> {
  let payload: unknown;
  try { payload = await context.req.json(); }
  catch { throw invalid("El cuerpo debe ser JSON válido."); }
  return schema.parse(payload);
}

async function readPatch<S extends z.ZodType<Record<string, unknown>>>(context: AppContext, schema: S): Promise<z.output<S>> {
  const raw = await readBody(context, objectData);
  const parsed = schema.parse(raw);
  return Object.fromEntries(Object.entries(parsed).filter(([field]) => Object.hasOwn(raw, field))) as z.output<S>;
}

const ids = { businessId: BusinessId, campaignId: CampaignId, contentId: ContentId, revisionId: RevisionId,
  jobId: JobId, deliverableId: DeliverableId, assetId: AssetId, ruleId: RuleId, attachmentId: AttachmentId, notificationId: NotificationId, deviceId: DeviceId };
const id = (c: AppContext, key: keyof typeof ids) => ids[key].parse(c.req.param(key));
const actor = (c: AppContext) => c.get("actor");
const unavailable = (code: string, message: string) => { throw new ApiFailure(503, code, message); };

function worker(c: AppContext) {
  const identity = actor(c);
  if (identity.kind !== "device") throw new ApiFailure(403, "device_required", "Enlaza un dispositivo para ejecutar trabajos.");
  return identity;
}

const attempt = (c: AppContext) => z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).parse(c.req.header("X-Job-Attempt"));
const objectData = z.record(z.string(), z.unknown());
// Workers that are not updated yet still report "review" when a preview is done.
const completeBody = z.object({
  status: z.enum(["completed", "review"]).default("completed").transform(() => "completed" as const), result: objectData.optional(),
});
const imageFile = z.string().regex(/^(?:poster|storyboard-(?:0[1-9]|10))$/);
const listCursorSchema = z.object({ stamp: IsoDate, id: z.string().min(1).max(256) });
const defaultListLimit = 100;
const maxListLimit = 500;
function parseListLimit(raw: string | undefined) {
  if (raw === undefined) return defaultListLimit;
  const parsed = z.coerce.number().int().min(1).max(maxListLimit).safeParse(raw);
  if (!parsed.success) throw invalid(`El límite debe estar entre 1 y ${maxListLimit}.`);
  return parsed.data;
}
function decodeListCursor(raw: string | undefined) {
  if (!raw) return undefined;
  if (raw.length > 1024) throw invalid("El cursor no es válido.");
  try {
    return listCursorSchema.parse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
  } catch {
    throw invalid("El cursor no es válido.");
  }
}
function encodeListCursor(stamp: string, id: string) {
  return Buffer.from(JSON.stringify({ stamp, id })).toString("base64url");
}
const assetJobInput = z.object({ assetId: AssetId }).passthrough();
const assetJobInputs = {
  proxy: assetJobInput,
  contact_sheet: assetJobInput.extend({ frames: z.number().int().min(1).max(100).optional() }),
  transcribe: assetJobInput.extend({ language: z.string().min(1).optional(), model: z.string().min(1).optional() }),
  photo_enhance: assetJobInput.extend({ aspect: z.enum(["4:5", "1:1", "9:16", "original"]).optional() }),
};

const completionDigest = (body: z.output<typeof completeBody>) => digest(body);

async function findDeliverable(tx: Transaction, who: Actor, deliverableId: string) {
  const row = await tx.get("deliverable", deliverableId);
  if (row) {
    await requireScope(tx, who, row.businessId);
    const revision = await tx.get("revision", row.data.revisionId);
    const embedded = revision?.data[row.data.kind];
    return { businessId: row.businessId, file: embedded?.id === deliverableId ? embedded : row.data };
  }
  for (const revision of await tx.list("revision", await scoped(tx, who))) {
    const file = [revision.data.preview, revision.data.final].find((item) => item?.id === deliverableId);
    if (file) return { businessId: revision.businessId, file };
  }
  throw missing();
}

function parseUserAgentClient(ua: string | undefined): ExtensionClientMetadata {
  if (!ua) return {};
  const trimmed = ua.trim().slice(0, 320);
  let browser: string | undefined;
  let browserVersion: string | undefined;
  const edge = trimmed.match(/Edg(?:A|iOS)?\/(\d+(?:\.\d+)?)/i);
  const opr = trimmed.match(/OPR\/(\d+(?:\.\d+)?)/i);
  const chrome = trimmed.match(/Chrome\/(\d+(?:\.\d+)?)/i);
  const firefox = trimmed.match(/Firefox\/(\d+(?:\.\d+)?)/i);
  if (edge) {
    browser = "Microsoft Edge";
    browserVersion = edge[1];
  } else if (opr) {
    browser = "Opera";
    browserVersion = opr[1];
  } else if (chrome) {
    browser = "Chrome";
    browserVersion = chrome[1];
  } else if (firefox) {
    browser = "Firefox";
    browserVersion = firefox[1];
  }
  let os: string | undefined;
  if (/Windows NT 10\.0/i.test(trimmed)) os = "Windows";
  else if (/Windows/i.test(trimmed)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(trimmed)) os = "macOS";
  else if (/CrOS/i.test(trimmed)) os = "ChromeOS";
  else if (/Linux/i.test(trimmed)) os = "Linux";
  return {
    ...(browser ? { browser } : {}),
    ...(browserVersion ? { browserVersion } : {}),
    ...(os ? { os } : {}),
    userAgent: trimmed || undefined,
  };
}

function mergeClientMetadata(
  ua: string | undefined,
  client?: ExtensionClientMetadata,
  extra?: Partial<DeviceMetadata>,
): DeviceMetadata {
  const fromUa = parseUserAgentClient(ua);
  const combined: DeviceMetadata = {
    ...fromUa,
    ...(client ?? {}),
    ...(extra ?? {}),
  };
  return Object.fromEntries(
    Object.entries(combined).filter(([, value]) => value !== undefined && value !== ""),
  ) as DeviceMetadata;
}

function maxIso(...values: Array<string | undefined>): string | undefined {
  const valid = values.filter((value): value is string => Boolean(value && !Number.isNaN(Date.parse(value))));
  if (!valid.length) return undefined;
  return valid.sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1);
}

function staysLocal(file: Deliverable) {
  return file.sizeBytes > MAX_UPLOAD_BYTES;
}

function peerAddress(c: AppContext) {
  if (c.env && typeof c.env === "object" && "incoming" in c.env) {
    return getConnInfo(c).remote.address ?? "local";
  }
  if (process.env.VERCEL === "1") {
    const realIp = c.req.header("x-real-ip")?.trim();
    if (realIp) return realIp;
    const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
  }
  return "local";
}

export function createApp(options: AppOptions) {
  const { repo } = options;
  const compute = options.compute ?? createCompute(repo);
  const app = new Hono<Env>();
  const r = API_ROUTES;
  const configuredOrigins = (options.webOrigin ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  const primaryWebOrigin = configuredOrigins[0] ?? "http://localhost:3000";
  const link = deviceLink(repo, options.linkVerifyUrl ?? new URL("/app/settings", primaryWebOrigin).href);
  const analytics = options.analytics ?? editorialAnalytics(
    repo, umamiTraffic(process.env), process.env.MOS_ANALYTICS_MANUAL_PREPARATION !== "0",
  );
  const analyticsService = options.analyticsService ?? createAnalyticsService({ repo });
  /** A deliverable with this id exists: its object is published and must stay. */
  const publishedDeliverable = async (deliverableId: string) => Boolean(await repo.run((tx) => tx.get("deliverable", deliverableId)));

  const ingestPath = /^\/v1\/businesses\/biz_[0-9A-HJKMNP-TV-Z]{26}\/analytics\/ingest$/;
  const webOrigins = ["http://localhost:3000", "http://127.0.0.1:3000", ...configuredOrigins];
  app.use("/v1/*", cors({
    origin: (origin, c) => {
      const path = c.req.path;
      const extensionRoute = path === r.extensionConfig.path || path === r.extensionPair.path || ingestPath.test(path);
      return webOrigins.includes(origin) || (extensionRoute && /^(chrome-extension|extension):\/\/[a-z0-9-]+$/i.test(origin)) ? origin : null;
    },
    allowHeaders: ["Content-Type", "Authorization", "X-Job-Attempt", "Idempotency-Key"],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    exposeHeaders: ["x-vercel-ai-ui-message-stream", "Retry-After", "X-Next-Cursor"],
  }));
  app.use("/v1/*", async (c, next) => {
    const path = c.req.path;
    const publicChat = (c.req.method === "GET" && path === chatPaths.status)
      || (c.req.method === "POST" && (path === r.chat.path || path === chatPaths.confirm || path === onboardingResearchPath) && !c.req.header("Authorization"));
    if (publicChat || (path === r.health.path && c.req.method === "GET") || ([r.linkComplete.path, r.extensionPair.path].some((allowed) => path === allowed) && c.req.method === "POST")) {
      return next();
    }
    const extensionOnly = (path === r.extensionConfig.path && c.req.method === "GET") || (ingestPath.test(path) && c.req.method === "POST");
    c.set("actor", await authenticate(repo, options.verifyUser, c.req.header("Authorization"), extensionOnly));
    return next();
  });
  app.use("/v1/*", (c, next) => bodyLimit({
    maxSize: c.req.path === r.chat.path || c.req.path === chatPaths.confirm || c.req.path === onboardingResearchPath ? CHAT_BODY_BYTES : 16 * 1024 ** 2,
    onError: (ctx) => ctx.json({ error: { code: "body_too_large", message: "La solicitud supera el tamaño permitido." } }, 413),
  })(c, next));

  app.onError((error, c) => {
    if (error instanceof StorageInputError) return c.json({ error: { code: "validation_error", message: error.message } }, 400);
    if (error instanceof StorageUnavailable) return c.json({ error: { code: "storage_unavailable", message: error.message } }, 503);
    if (error instanceof ApiFailure) return c.json({ error: { code: error.code, message: error.message, details: error.details } }, error.status);
    if (error instanceof z.ZodError) return c.json({ error: { code: "validation_error", message: "Comprueba los datos enviados.",
      details: error.issues.map(({ path, message }) => ({ path, message })) } }, 400);
    const code = (error as { code?: string }).code;
    if (code === "23505") return c.json({ error: { code: "duplicate_record", message: "Ya existe un registro con esos datos." } }, 409);
    if (code === "23503" || code === "23514") return c.json({ error: { code: "validation_error", message: "La relación o el valor del registro no es válido." } }, 400);
    if (code === "40P01" || code === "40001") return c.json({ error: { code: "transaction_retry", message: "El registro está ocupado. Vuelve a intentarlo." } }, 503);
    if (code?.startsWith("PGRST") || code === "supabase_unavailable" || code === "42P01") {
      return c.json({ error: { code: "database_unavailable", message: "Comprueba la conexión y las migraciones de Supabase." } }, 503);
    }
    console.error("API error", c.req.method, c.req.routePath, error.name, code ?? "");
    return c.json({ error: { code: "internal_error", message: "No se pudo completar la operación." } }, 500);
  });
  app.notFound((c) => c.json({ error: { code: "not_found", message: "No se encontró la ruta." } }, 404));

  function route<K extends keyof typeof r>(key: K, handler: (c: AppContext) => Promise<unknown> | unknown, status: 200 | 201 | 202 = 200) {
    const spec = r[key];
    app.on(spec.method, spec.path, async (c) => {
      const result = await handler(c);
      if (result instanceof Response) return result;
      if (!("res" in spec)) return c.json(result as Record<string, unknown>, status);
      const response = spec.res.safeParse(result);
      if (!response.success) throw new Error("Invalid route response");
      return c.json(response.data, status);
    });
  }

  route("health", () => ({ ok: true }));
  route("systemStatus", async (c) => {
    c.header("Cache-Control", "no-store");
    const identity = actor(c);
    if (identity.kind !== "user") throw new ApiFailure(403, "user_required", "Esta acción requiere una cuenta de usuario.");
    const checkedAt = await repo.run((tx) => tx.now());
    const database = options.databaseKind ?? "memory";
    let minimaxAvailable = false;
    let minimaxLabel = "MiniMax M4";
    if (options.chat) {
      const statusResp = await options.chat.status(c);
      const parsed = z.object({ available: z.boolean(), label: z.string() }).safeParse(
        await statusResp.clone().json().catch(() => undefined),
      );
      if (parsed.success) {
        minimaxAvailable = parsed.data.available;
        minimaxLabel = parsed.data.label;
      }
    }
    return {
      apiOk: true,
      database,
      supabaseConnected: database === "supabase",
      storageConfigured: Boolean(options.storage),
      minimaxAvailable,
      minimaxLabel,
      checkedAt,
    };
  });
  route("listBusinesses", (c) => repo.run(async (tx) => (await tx.list("business", await scoped(tx, actor(c)))).map((row) => row.data)));
  route("createBusiness", async (c) => {
    const body = await readBody(c, CreateBusinessInput);
    return repo.run((tx) => createBusiness(tx, actor(c), body));
  }, 201);
  route("getBusiness", (c) => repo.run((tx) => bundle(tx, actor(c), id(c, "businessId"))));
  route("searchBusiness", (c) => {
    c.header("Cache-Control", "no-store");
    const q = z.string().max(200).default("").parse(c.req.query("q") ?? "");
    const limit = z.coerce.number().int().min(1).max(100).default(30).parse(c.req.query("limit"));
    return repo.run((tx) => searchBusiness(tx, actor(c), id(c, "businessId"), q, limit));
  });
  route("analyticsReport", (c) => {
    c.header("Cache-Control", "no-store");
    const { days } = AnalyticsQuery.parse(c.req.query());
    return analytics.report({ businessId: id(c, "businessId"), actor: actor(c), days: Number(days) });
  });
  route("socialAnalytics", (c) => {
    c.header("Cache-Control", "no-store");
    const { days } = AnalyticsQuery.parse(c.req.query());
    return analyticsService.getSocialAnalytics(id(c, "businessId"), actor(c), Number(days));
  });
  route("webAnalytics", (c) => {
    c.header("Cache-Control", "no-store");
    const raw = c.req.query();
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v !== undefined && v !== "") cleaned[k] = v;
    }
    const filters = WebAnalyticsFilters.parse(cleaned);
    return analyticsService.getWebAnalytics(id(c, "businessId"), actor(c), filters);
  });
  const lastPublicScan = new Map<string, number>();

  async function queuePublicSync(identity: Actor, businessId: string, manual = false) {
    const business = await repo.run(async (tx) => (await getRow(tx, identity, "business", businessId)).data);
    const profiles = analyticsProfiles(business);
    if (!profiles.length) return { message: "Añade un enlace de perfil para activar el respaldo público." };
    const now = new Date();
    const localHour = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
    if (!manual && localHour < dailyAtLocal) return { message: "Pendiente del horario diario." };
    const recentlyRead = await analyticsService.recentExtensionProfiles(businessId, now.toISOString());
    const pending = profiles.filter(({ profileUrl }) => !recentlyRead.has(profileUrl));
    if (!pending.length) {
      return { message: "La extensión ya leyó estadísticas en las últimas 24 horas." };
    }
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join("-");
    const job = await repo.run((tx) => enqueue(tx, {
      type: "analytics_public_sync", businessId, compute: "local", input: { profiles: pending },
      idempotencyKey: "analytics_public_sync:" + (manual ? Math.floor(now.getTime() / 120_000) : day),
    }));
    return { jobId: job.id, message: "Respaldo público en cola para el equipo local." };
  }

  route("refreshPublicAnalytics", (c) => queuePublicSync(actor(c), id(c, "businessId"), true), 202);
  route("extensionLinkStart", (c) => {
    c.header("Cache-Control", "no-store");
    return link.start(actor(c), id(c, "businessId"), "extension");
  }, 201);
  route("extensionPair", async (c) => {
    c.header("Cache-Control", "no-store");
    const { code, client } = await readBody(c, r.extensionPair.body);
    const peer = peerAddress(c);
    const metadata = mergeClientMetadata(c.req.header("User-Agent"), client);
    const { deviceToken } = await link.complete({ code, deviceName: "", metadata }, peer, "extension");
    return { token: deviceToken, apiBaseUrl: new URL(c.req.url).origin };
  });
  route("extensionConfig", (c) => {
    c.header("Cache-Control", "no-store");
    return repo.run(async (tx) => {
      const identity = actor(c);
      const now = await tx.now();
      if (identity.kind === "device") {
        const uaMeta = mergeClientMetadata(c.req.header("User-Agent"), undefined, { lastReadAt: now });
        await tx.touchDevice(identity.deviceId, identity.businessId, { metadata: uaMeta });
      }
      const businesses = await tx.list("business", await scoped(tx, identity));
      return {
        apiVersion: 1, schedule: { dailyAtLocal },
        businesses: businesses.map(({ data: business }) => ({
          businessId: business.id, name: business.name, profiles: analyticsProfiles(business),
        })),
      };
    });
  });
  route("extensionStatus", async (c) => {
    c.header("Cache-Control", "no-store");
    const identity = actor(c);
    if (identity.kind !== "user") throw new ApiFailure(403, "user_required", "Esta acción requiere una cuenta de usuario.");
    const filterBusinessId = BusinessId.optional().parse(c.req.query("businessId"));
    const { businessIds, now, devicesByBusiness } = await repo.run(async (tx) => {
      const allowed = filterBusinessId ? (await requireScope(tx, identity, filterBusinessId), [filterBusinessId]) : await scoped(tx, identity);
      const currentNow = await tx.now();
      const map = new Map<string, Awaited<ReturnType<typeof tx.devices>>>();
      for (const bizId of allowed) map.set(bizId, await tx.devices(bizId));
      return { businessIds: allowed, now: currentNow, devicesByBusiness: map };
    });
    const nowMs = Date.parse(now);
    const summaries = new Map<string, Awaited<ReturnType<typeof analyticsService.extensionSummary>>>();
    for (const bizId of businessIds) {
      summaries.set(bizId, await analyticsService.extensionSummary(bizId, now));
    }
    const recentReadingsCount = [...summaries.values()].reduce((acc, s) => acc + s.recentCount24h, 0);
    const latestSummaryIngest = maxIso(...[...summaries.values()].map((s) => s.latestCollectedAt));
    const extensionDevices = businessIds.flatMap((bizId) => {
      const summary = summaries.get(bizId);
      return (devicesByBusiness.get(bizId) ?? [])
        .filter((device) => !device.revokedAt && (device.kind === "extension" || device.name === ANALYTICS_EXTENSION_NAME))
        .map((device) => {
          const lastIngestAt = maxIso(device.metadata?.lastIngestAt, summary?.latestCollectedAt);
          const lastReadAt = maxIso(device.metadata?.lastReadAt, device.lastSeenAt, lastIngestAt);
          const lastSeenAt = maxIso(device.lastSeenAt, lastReadAt);
          const online = Boolean(
            device.workerOnline
            || (summary && summary.recentCount24h > 0)
            || (lastSeenAt && Date.parse(lastSeenAt) > nowMs - 86_400_000),
          );
          return {
            deviceId: device.id,
            name: device.name,
            businessId: bizId,
            pairedAt: device.pairedAt,
            lastSeenAt,
            lastReadAt,
            lastIngestAt,
            lastIngestAccepted: device.metadata?.lastIngestAccepted,
            online,
            browser: device.metadata?.browser,
            browserVersion: device.metadata?.browserVersion,
            os: device.metadata?.os,
            platform: device.metadata?.platform,
            extensionVersion: device.metadata?.extensionVersion,
            extensionId: device.metadata?.extensionId,
          };
        });
    }).sort((a, b) => Date.parse(b.lastSeenAt ?? b.pairedAt ?? "0") - Date.parse(a.lastSeenAt ?? a.pairedAt ?? "0"));
    const primary = extensionDevices[0];
    const lastIngestAt = maxIso(primary?.lastIngestAt, latestSummaryIngest);
    const lastReadAt = maxIso(primary?.lastReadAt, lastIngestAt);
    const lastSeenAt = maxIso(primary?.lastSeenAt, lastReadAt);
    return {
      paired: extensionDevices.length > 0,
      connected: extensionDevices.some((item) => item.online) || recentReadingsCount > 0,
      activeCount: extensionDevices.length,
      browser: primary?.browser,
      browserVersion: primary?.browserVersion,
      os: primary?.os,
      platform: primary?.platform,
      extensionVersion: primary?.extensionVersion,
      extensionId: primary?.extensionId,
      pairedAt: primary?.pairedAt,
      lastSeenAt,
      lastReadAt,
      lastIngestAt,
      recentReadingsCount,
      devices: extensionDevices,
    };
  });
  route("ingestAnalytics", async (c) => {
    const body = await readBody(c, AnalyticsIngestBatch);
    if (body.source !== "extension") throw invalid("La extensión debe enviar su propio origen.");
    const businessId = id(c, "businessId");
    const identity = worker(c);
    const business = await repo.run(async (tx) => {
      await guardDevice(tx, identity);
      return (await getRow(tx, identity, "business", businessId)).data;
    });
    const result = await analyticsService.ingest(business, body);
    const ua = c.req.header("User-Agent");
    await repo.run(async (tx) => {
      const now = await tx.now();
      const metadata = mergeClientMetadata(ua, body.client, {
        lastReadAt: now,
        lastIngestAt: now,
        lastIngestAccepted: result.accepted,
      });
      await tx.touchDevice(identity.deviceId, identity.businessId, { metadata });
    });
    return result;
  });
  route("importAnalyticsFiles", async (c) => {
    c.header("Cache-Control", "no-store");
    return analyticsService.importFiles(id(c, "businessId"), actor(c), await readBody(c, r.importAnalyticsFiles.body));
  });
  route("importAnalyticsCsv", async (c) => {
    c.header("Cache-Control", "no-store");
    const body = await readBody(c, r.importAnalyticsCsv.body);
    return analyticsService.importCsv(id(c, "businessId"), actor(c), body);
  });
  route("listIntegrations", (c) => {
    c.header("Cache-Control", "no-store");
    return analyticsService.listIntegrations(id(c, "businessId"), actor(c));
  });
  route("disconnectIntegration", (c) => {
    c.header("Cache-Control", "no-store");
    return analyticsService.disconnectIntegration(id(c, "businessId"), actor(c), c.req.param("provider") ?? "");
  });
  route("saveUmamiConfig", async (c) => {
    c.header("Cache-Control", "no-store");
    const body = await readBody(c, r.saveUmamiConfig.body);
    return analyticsService.saveUmamiConfig(id(c, "businessId"), actor(c), body);
  });
  route("confirmManualPreparation", async (c) => {
    c.header("Cache-Control", "no-store");
    const body = await readBody(c, r.confirmManualPreparation.body);
    return analytics.confirm(id(c, "businessId"), actor(c), body);
  });
  route("updateBusiness", async (c) => {
    const body = await readPatch(c, r.updateBusiness.body);
    return repo.run((tx) => patchBusiness(tx, actor(c), id(c, "businessId"), body));
  });
  route("updateBrand", async (c) => {
    const body = await readPatch(c, BrandPatch);
    return repo.run((tx) => patchBrand(tx, actor(c), id(c, "businessId"), body));
  });
  route("updatePreferences", async (c) => {
    const schema = r.updatePreferences.body.extend({ expectedVersion: z.number().int().nonnegative().optional() });
    const { expectedVersion, ...body } = await readBody(c, schema);
    return repo.run((tx) => updatePreferences(tx, actor(c), id(c, "businessId"), body, expectedVersion));
  });
  route("addRule", async (c) => {
    const body = await readBody(c, RuleBody);
    return repo.run((tx) => addRule(tx, actor(c), id(c, "businessId"), body));
  }, 201);
  route("setRuleActive", async (c) => {
    const { active, expectedVersion } = await readBody(c, r.setRuleActive.body.extend({ expectedVersion: z.number().int().nonnegative().optional() }));
    return repo.run((tx) => setRuleActive(tx, actor(c), id(c, "businessId"), id(c, "ruleId"), active, expectedVersion));
  });
  route("requestRuleAttachmentUpload", async (c) => {
    const businessId = id(c, "businessId");
    const ruleId = id(c, "ruleId");
    const body = await readBody(c, r.requestRuleAttachmentUpload.body);
    validateRuleAttachmentFormat(body);
    const attachmentId = newId("attachment");
    return repo.run(async (tx) => {
      const prefs = await getRow(tx, actor(c), "preferences", businessId);
      const rule = prefs.data.rules.find((item) => item.id === ruleId);
      if (!rule) throw missing();
      if (rule.attachments.length >= 20) throw invalid("Cada regla admite como máximo 20 imágenes adjuntas.");
      if (!options.storage) return unavailable("storage_unavailable", "Configura Supabase Storage para subir imágenes a reglas.");
      const ticket = await options.storage.upload(businessId, "rule-attachment", attachmentId, {
        fileName: body.fileName,
        sizeBytes: body.sizeBytes,
        mime: body.mime,
      });
      if (
        !(await tx.put(
          "rule_attachment",
          attachmentId,
          businessId,
          {
            id: attachmentId,
            ruleId,
            fileName: body.fileName,
            objectKey: ticket.objectKey,
            mime: body.mime,
            sizeBytes: body.sizeBytes,
            kind: body.kind,
            caption: body.caption?.trim() || undefined,
            width: body.width,
            height: body.height,
            status: "pending",
            expiresAt: ticket.expiresAt,
          },
          null
        ))
      ) {
        throw conflict(null);
      }
      return ticket;
    });
  });
  route("completeRuleAttachmentUpload", async (c) => {
    const businessId = id(c, "businessId");
    const ruleId = id(c, "ruleId");
    const body = await readBody(c, r.completeRuleAttachmentUpload.body);
    const { id: attachmentId, file } = ruleAttachmentKeyParts(businessId, body.objectKey);
    const { existing, upload, now } = await repo.run(async (tx) => {
      const prefs = await getRow(tx, actor(c), "preferences", businessId);
      const rule = prefs.data.rules.find((item) => item.id === ruleId);
      if (!rule) throw missing();
      const record = await getRow(tx, actor(c), "rule_attachment", attachmentId);
      if (record.businessId !== businessId || record.data.ruleId !== ruleId || record.data.fileName !== file) {
        throw missing();
      }
      const already = rule.attachments.find((att) => att.id === attachmentId);
      return { existing: already, upload: record.data, now: await tx.now() };
    });
    if (existing) return existing;
    if (upload.status === "deleted") throw missing();
    if (Date.parse(upload.expiresAt) <= Date.parse(now)) {
      throw new ApiFailure(410, "upload_expired", "La reserva de subida de la imagen ha caducado.");
    }
    if (!options.storage) return unavailable("storage_unavailable", "Configura Supabase Storage para confirmar la imagen.");
    const confirmed = await inspectRuleAttachment(
      options.storage,
      businessId,
      attachmentId,
      {
        fileName: upload.fileName,
        sizeBytes: upload.sizeBytes,
        mime: upload.mime,
        kind: body.kind ?? upload.kind,
        caption: body.caption ?? upload.caption,
        width: body.width ?? upload.width,
        height: body.height ?? upload.height,
      },
      now
    );
    return repo.run(async (tx) => {
      const record = await getRow(tx, actor(c), "rule_attachment", attachmentId, true);
      if (record.businessId !== businessId || record.data.ruleId !== ruleId) throw missing();
      const saved = await attachRuleImageToPreferences(tx, actor(c), businessId, ruleId, confirmed);
      if (record.data.status !== "confirmed") {
        await compareAndPut(tx, "rule_attachment", record, {
          ...record.data,
          kind: saved.kind,
          caption: saved.caption,
          width: saved.width,
          height: saved.height,
          status: "confirmed",
          confirmedAt: now,
        });
      }
      return saved;
    });
  });
  route("updateRuleAttachment", async (c) => {
    const body = await readBody(c, r.updateRuleAttachment.body);
    return repo.run((tx) =>
      updateRuleAttachment(tx, actor(c), id(c, "businessId"), id(c, "ruleId"), id(c, "attachmentId"), body)
    );
  });
  route("deleteRuleAttachment", async (c) => {
    const expectedVersion = z.coerce.number().int().nonnegative().optional().parse(c.req.query("expectedVersion"));
    return repo.run((tx) =>
      deleteRuleAttachment(tx, actor(c), id(c, "businessId"), id(c, "ruleId"), id(c, "attachmentId"), expectedVersion)
    );
  });
  route("ruleAttachmentUrl", async (c) => {
    c.header("Cache-Control", "no-store");
    const businessId = id(c, "businessId");
    const ruleId = id(c, "ruleId");
    const attachmentId = id(c, "attachmentId");
    const attachment = await repo.run(async (tx) => {
      const prefs = await getRow(tx, actor(c), "preferences", businessId);
      const rule = prefs.data.rules.find((item) => item.id === ruleId);
      const found = rule?.attachments.find((att) => att.id === attachmentId);
      if (!found) throw missing();
      return found;
    });
    if (!attachment.objectKey) return { location: "local" };
    if (!options.storage) return { location: "local" };
    const { file } = ruleAttachmentKeyParts(businessId, attachment.objectKey);
    return options.storage.signedUrl(businessId, "rule-attachment", attachmentId, file);
  });

  route("listAssets", (c) => repo.run(async (tx) => {
    const businessId = id(c, "businessId");
    await requireScope(tx, actor(c), businessId);
    const rawLimit = c.req.query("limit");
    const cursor = decodeListCursor(c.req.query("cursor"));
    if (rawLimit === undefined && !cursor) return (await tx.list("asset", [businessId])).map((row) => sharedAsset(row.data));
    const limit = parseListLimit(rawLimit);
    const rows = await tx.list("asset", [businessId], undefined, undefined, {
      limit: limit + 1, ...(cursor ? { after: cursor.id, afterStamp: cursor.stamp } : {}), order: "updatedAt", descending: true,
    });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    if (hasMore && page.length) c.header("X-Next-Cursor", encodeListCursor(page.at(-1)!.updatedAt, page.at(-1)!.id));
    return page.map((row) => sharedAsset(row.data));
  }));
  route("buildWebsite", async (c) => {
    const body = c.req.raw.body ? await readBody(c, BuildWebsiteBody) : {};
    const requestId = z.string().min(1).max(128).optional().parse(c.req.header("Idempotency-Key"));
    return repo.run((tx) => buildWebsite(tx, actor(c), id(c, "businessId"), body, requestId));
  }, 202);
  route("latestWebsiteBuild", async (c) => {
    c.header("Cache-Control", "no-store");
    const businessId = id(c, "businessId");
    const job = await repo.run(async (tx) => {
      await requireScope(tx, actor(c), businessId);
      return (await tx.latestWebsiteBuildJob(businessId))?.data;
    });
    if (!job) return null;
    const { id: jobId, status, progress, progressLabel, error } = job;
    const result = status === "completed" ? WebsiteBuildResult.safeParse(job.result).data : undefined;
    return { jobId, status, progress, progressLabel, error, result };
  });
  route("websiteZipUrl", async (c) => {
    c.header("Cache-Control", "no-store");
    const businessId = id(c, "businessId");
    const job = await repo.run((tx) => getRow(tx, actor(c), "job", id(c, "jobId")));
    if (job.businessId !== businessId || job.data.type !== "build_website" || job.data.status !== "completed") throw missing();
    const result = WebsiteBuildResult.parse(job.data.result);
    if (result.zipLocation === "local") return { location: "local" };
    if (!options.storage) return unavailable("storage_unavailable", "Configura Supabase Storage para descargar el ZIP.");
    const url = await options.storage.signedUrl(businessId, "website", job.id, websiteArchive(job.data.attempts));
    if (url.location === "local") throw missing();
    return url;
  });
  route("requestUpload", async (c) => {
    const businessId = id(c, "businessId");
    const body = await readBody(c, r.requestUpload.body);
    const kind = z.enum(["asset", "deliverable", "asset-poster", "intake-media", "revision-image", "website"]).default("asset").parse(c.req.query("kind"));
    const tooLarge = () => invalid("El archivo supera el límite de 50 MB y debe quedarse en el espacio de trabajo local.");
    // Only the converted file of an uploaded version (checked with its job below) may be larger.
    if (body.sizeBytes > MAX_UPLOAD_BYTES && !(kind === "deliverable" && c.req.query("jobId") && body.fileName === "final.mp4")) throw tooLarge();
    let maxBytes = MAX_UPLOAD_BYTES;
    let versionUpload = false;
    const objectId = kind === "asset"
      ? newId("asset")
      : (kind === "asset-poster" || kind === "intake-media" ? AssetId : kind === "revision-image" ? RevisionId : kind === "website" ? JobId : DeliverableId).parse(c.req.query("id"));
    if (kind === "asset") uploadFormat(body);
    return repo.run(async (tx) => {
      await requireScope(tx, actor(c), businessId);
      let upload = body;
      if (kind === "intake-media") {
        const device = worker(c);
        await guardDevice(tx, device);
        const job = await getRow(tx, device, "job", JobId.parse(c.req.query("jobId")), true);
        if (job.businessId !== businessId || job.data.type !== "import_path") throw missing();
        await assertLease(tx, job.data, device.deviceId, attempt(c));
        const input = PathIntakeJobInput.parse(job.data.input);
        const file = body.fileName as IntakeDerivative;
        if (input.phase !== "import" || input.deviceId !== device.deviceId
          || !Object.hasOwn(INTAKE_DERIVATIVES, file) || body.mime !== INTAKE_DERIVATIVES[file]
          || !(file === "contact-sheet.jpg" ? input.contactSheets : input.proxies)) {
          throw invalid("El archivo no corresponde a un derivado solicitado.");
        }
        upload = { ...body, fileName: intakeMediaFile(job.data, file) };
      }
      if (kind === "website") {
        const device = worker(c);
        await guardDevice(tx, device);
        const job = await getRow(tx, device, "job", objectId, true);
        if (job.businessId !== businessId || job.data.type !== "build_website") throw missing();
        await assertLease(tx, job.data, device.deviceId, attempt(c));
        if (body.fileName !== websiteArchive(job.data.attempts) || body.mime !== "application/zip") {
          throw invalid("El archivo ZIP no corresponde a la compilación reservada.");
        }
      }
      if (kind === "deliverable") {
        const jobId = JobId.optional().parse(c.req.query("jobId"));
        if (jobId) {
          const device = worker(c);
          await guardDevice(tx, device);
          const job = await getRow(tx, device, "job", jobId, true);
          if (job.businessId !== businessId) throw missing();
          await assertLease(tx, job.data, device.deviceId, attempt(c));
          const expected = job.data.type === "render_preview" ? ["preview.mp4"]
            : job.data.type === "render_final" ? ["final.mp4"]
              // An uploaded version publishes its preview and, only when it was converted, a new final file.
              : job.data.type === "import_version" ? ["preview.mp4", "final.mp4"] : [];
          if (!((expected.includes(body.fileName) && body.mime === "video/mp4")
            || (expected.length && body.fileName === "poster.jpg" && body.mime === "image/jpeg"))) {
            throw invalid("El archivo no corresponde al render reservado.");
          }
          versionUpload = job.data.type === "import_version";
          if (versionUpload && body.fileName === "final.mp4") maxBytes = MAX_VERSION_UPLOAD_BYTES;
          if (body.sizeBytes > maxBytes) throw tooLarge();
          upload = { ...body, fileName: renderAttemptFile(job.data, body.fileName) };
        }
        if (!jobId) {
          const record = await findDeliverable(tx, actor(c), objectId);
          if (record.businessId !== businessId) throw missing();
          if (staysLocal(record.file)) throw invalid("Los archivos mayores de 50 MB se quedan en el espacio de trabajo local.");
          if (!((body.fileName === record.file.kind + ".mp4" && body.mime === "video/mp4" && body.sizeBytes === record.file.sizeBytes)
            || (body.fileName === "poster.jpg" && body.mime === "image/jpeg"))) {
            throw invalid("El archivo no coincide con los metadatos del entregable.");
          }
        }
      }
      if (kind === "asset-poster" || kind === "revision-image") {
        const row = await getRow(tx, actor(c), kind === "asset-poster" ? "asset" : "revision", objectId);
        if (row.businessId !== businessId) throw missing();
        const valid = kind === "asset-poster" ? body.fileName === "poster.jpg" : /^(?:poster|storyboard-(?:0[1-9]|10))\.jpg$/.test(body.fileName);
        if (!valid || body.mime !== "image/jpeg") throw invalid("La imagen debe ser JPEG y usar el nombre de archivo de su vista previa.");
      }
      if (!options.storage) return unavailable("storage_unavailable", "Configura Supabase Storage para solicitar una subida.");
      const ticket = await options.storage.upload(businessId, kind, objectId, upload, { maxBytes, versionUpload });
      if (kind === "asset" && !await tx.put("asset_upload", objectId, businessId, {
        ...body, id: objectId, expiresAt: ticket.expiresAt,
      }, null)) throw conflict(null);
      return ticket;
    });
  });
  route("completeAssetUpload", async (c) => {
    const businessId = id(c, "businessId");
    const { objectKey } = await readBody(c, r.completeAssetUpload.body);
    const { id: assetId, file } = assetKeyParts(businessId, objectKey);
    const lookup = (tx: Transaction) => getRow(tx, actor(c), "asset_upload", assetId);
    const readRegistered = async (tx: Transaction) => {
      const row = await tx.get("asset", assetId);
      if (row && (row.businessId !== businessId || row.data.objectKey !== objectKey)) throw conflict(null);
      return row?.data;
    };
    const { existing, upload, now } = await repo.run(async (tx) => {
      await requireScope(tx, actor(c), businessId);
      const upload = await lookup(tx);
      if (upload.businessId !== businessId || upload.data.fileName !== file) throw missing();
      return { existing: await readRegistered(tx), upload: upload.data, now: await tx.now() };
    });
    if (existing) return sharedAsset(existing);
    if (Date.parse(upload.expiresAt) <= Date.parse(now)) throw new ApiFailure(410, "upload_expired", "La reserva de subida ha caducado.");
    if (!options.storage) return unavailable("storage_unavailable", "Configura Supabase Storage para registrar una subida.");
    const asset = await inspectAsset(options.storage, businessId, assetId, upload, now);
    return repo.run(async (tx) => {
      await requireScope(tx, actor(c), businessId);
      const registered = await readRegistered(tx) ?? (await tx.put("asset", assetId, businessId, asset, null))?.data
        ?? await readRegistered(tx);
      if (!registered) throw conflict(null);
      return sharedAsset(registered);
    });
  });
  route("listCampaigns", (c) => repo.run(async (tx) => {
    const businessId = id(c, "businessId");
    await requireScope(tx, actor(c), businessId);
    return (await tx.list("campaign", [businessId])).map((row) => row.data);
  }));
  route("createCampaign", async (c) => {
    const body = await readBody(c, r.createCampaign.body);
    return repo.run((tx) => createCampaign(tx, actor(c), id(c, "businessId"), body));
  }, 201);
  route("getCampaign", (c) => repo.run(async (tx) => {
    const row = await getRow(tx, actor(c), "campaign", id(c, "campaignId"));
    const contents = (await tx.list("content", [row.businessId])).map(({ data }) => data).filter(({ campaignId }) => campaignId === row.id);
    return { campaign: row.data, contents };
  }));
  route("getContent", (c) => repo.run(async (tx) => {
    const row = await getRow(tx, actor(c), "content", id(c, "contentId"));
    const deliverables = (await tx.list("deliverable", [row.businessId])).map(({ data }) => data);
    const revisions = (await tx.list("revision", [row.businessId])).map(({ data }) => data)
      .filter(({ contentId }) => contentId === row.id).sort((a, b) => b.number - a.number)
      .map((revision) => {
        const files = deliverables.filter(({ revisionId }) => revisionId === revision.id);
        return {
          ...revision,
          preview: revision.preview ?? files.find((file) => file.kind === "preview"),
          final: revision.final ?? files.find((file) => file.kind === "final"),
        };
      });
    const style = await styles.resolveStyle(tx, actor(c), row.businessId, row.data).catch((error) => {
      if (!(error instanceof ApiFailure) || ![404, 409].includes(error.status)) throw error;
    });
    return { content: row.data, revisions, style };
  }));
  route("sendFeedback", async (c) => {
    const body = await readBody(c, r.sendFeedback.body);
    return repo.run((tx) => recordFeedback(tx, actor(c), id(c, "contentId"), body));
  });
  route("reviseContent", async (c) => reviseContent(repo, actor(c), id(c, "contentId"),
    await readBody(c, r.reviseContent.body), { planner: options.revisionPlanner, signal: c.req.raw.signal }), 202);
  route("useRevision", async (c) => {
    const { revisionId } = await readBody(c, r.useRevision.body);
    return repo.run((tx) => useRevision(tx, actor(c), id(c, "contentId"), revisionId));
  });
  route("requestVersionUpload", async (c) => {
    c.header("Cache-Control", "no-store");
    const body = await readBody(c, r.requestVersionUpload.body);
    return requestVersionUpload(repo, options.storage, actor(c), id(c, "contentId"), body);
  });
  route("completeVersionUpload", async (c) => {
    const body = await readBody(c, r.completeVersionUpload.body);
    return completeVersionUpload(repo, options.storage, actor(c), id(c, "contentId"), body);
  }, 202);
  route("deliverableUrl", async (c) => {
    const deliverableId = id(c, "deliverableId");
    const record = await repo.run((tx) => findDeliverable(tx, actor(c), deliverableId));
    if (c.req.query("staged") !== undefined) {
      worker(c);
      const file = z.enum(["video", "poster"]).parse(c.req.query("staged"));
      if (!options.storage || staysLocal(record.file)) return { location: "local" };
      return options.storage.signedUrl(record.businessId, "deliverable", deliverableId,
        file === "video" ? record.file.kind + ".mp4" : "poster.jpg");
    }
    // Up to 500 MB: the file of an uploaded version may be that large.
    if (!record.file.objectKey || record.file.location === "local" || record.file.sizeBytes > MAX_VERSION_UPLOAD_BYTES) return { location: "local" };
    if (!options.storage) return unavailable("storage_unavailable", "Configura Supabase Storage para abrir el entregable.");
    return options.storage.deliverableUrl(record.businessId, deliverableId, record.file.objectKey);
  });
  route("assetPosterUrl", async (c) => {
    const row = await repo.run((tx) => getRow(tx, actor(c), "asset", id(c, "assetId")));
    const staged = row.data.remoteDerivatives?.poster;
    if (staged) return options.storage?.signedUrl(row.businessId, "intake-media", row.id, staged) ?? { location: "local" };
    return options.storage?.signedUrl(row.businessId, "asset-poster", row.id, "poster.jpg") ?? { location: "local" };
  });
  route("revisionImageUrl", async (c) => {
    const file = imageFile.parse(c.req.query("file") ?? "poster") + ".jpg";
    const row = await repo.run((tx) => getRow(tx, actor(c), "revision", id(c, "revisionId")));
    if (!options.storage) return { location: "local" };
    if (file === "poster.jpg" && row.data.preview?.objectKey) {
      const video = row.data.preview.objectKey.split("/").at(-1) ?? "";
      const posterName = video.replace(/preview\.mp4$/, file);
      const poster = await options.storage.signedUrl(row.businessId, "deliverable", row.data.preview.id, posterName);
      if (poster.location === "remote") return poster;
    }
    return options.storage.signedUrl(row.businessId, "revision-image", row.id, file);
  });
  route("getCalendar", (c) => repo.run(async (tx) => {
    const businessId = id(c, "businessId");
    await requireScope(tx, actor(c), businessId);
    return (await tx.get("calendar", businessId))?.data ?? Calendar.parse({ businessId });
  }));

  app.get(r.computeCapabilities.path, async (c) => {
    const result = await compute.capabilities(actor(c), id(c, "businessId"));
    return c.json(r.computeCapabilities.res.parse(result), 200, { "Cache-Control": "no-store" });
  });
  app.get("/v1/jobs/:jobId/compute/output", async (c) => {
    const result = await compute.output(actor(c), id(c, "jobId"));
    return c.json(result, 200, { "Cache-Control": "no-store" });
  });

  route("listJobs", (c) => repo.run(async (tx) => {
    const filter = BusinessId.optional().parse(c.req.query("businessId"));
    if (filter) await requireScope(tx, actor(c), filter);
    const rawLimit = c.req.query("limit");
    const cursor = decodeListCursor(c.req.query("cursor"));
    const businessIds = filter ? [filter] : await scoped(tx, actor(c));
    const rows = rawLimit === undefined && !cursor
      ? await tx.list("job", businessIds)
      : await tx.list("job", businessIds, undefined, undefined, {
        limit: parseListLimit(rawLimit) + 1, ...(cursor ? { after: cursor.id, afterStamp: cursor.stamp } : {}), order: "updatedAt", descending: true,
      });
    const limit = rawLimit === undefined && !cursor ? undefined : parseListLimit(rawLimit);
    const hasMore = limit !== undefined && rows.length > limit;
    const page = limit === undefined ? rows : rows.slice(0, limit);
    if (hasMore && page.length) c.header("X-Next-Cursor", encodeListCursor(page.at(-1)!.updatedAt, page.at(-1)!.id));
    const jobs = [];
    for (const row of (limit === undefined ? page.reverse() : page)) jobs.push(await compute.status(tx, row));
    return jobs;
  }));
  route("getJob", (c) => repo.run(async (tx) => compute.status(tx, await getRow(tx, actor(c), "job", id(c, "jobId")))));
  route("previewPath", async (c) => {
    const body = await readBody(c, r.previewPath.body);
    return repo.run((tx) => previewPath(tx, actor(c), id(c, "businessId"), body));
  }, 202);
  route("importPath", async (c) => {
    const body = await readBody(c, r.importPath.body);
    return repo.run((tx) => confirmPath(tx, actor(c), id(c, "businessId"), body));
  }, 202);
  route("saveBrowserBatch", async (c) => {
    const body = await readBody(c, r.saveBrowserBatch.body);
    return repo.run((tx) => saveBrowserBatch(tx, actor(c), id(c, "businessId"), body));
  }, 201);
  route("createStyleReferenceLink", async (c) => {
    const body = await readBody(c, r.createStyleReferenceLink.body);
    return repo.run((tx) => styles.addLinkReference(tx, actor(c), id(c, "businessId"), body));
  }, 202);
  route("requestStyleReferenceUpload", async (c) => {
    const body = await readBody(c, r.requestStyleReferenceUpload.body);
    return repo.run((tx) => styles.reserveUpload(tx, actor(c), options.storage, id(c, "businessId"), body));
  }, 201);
  route("completeStyleReferenceUpload", async (c) => {
    const body = await readBody(c, r.completeStyleReferenceUpload.body);
    return repo.run((tx) => styles.completeUpload(tx, actor(c), options.storage, id(c, "businessId"), body));
  }, 202);
  const referenceId = (c: AppContext) => StyleReferenceId.parse(c.req.param("referenceId"));
  const styleId = (c: AppContext) => BusinessStyleId.parse(c.req.param("styleId"));
  route("listStyleReferences", (c) => repo.run((tx) => styles.listReferences(tx, actor(c), id(c, "businessId"))));
  route("getStyleReference", (c) => repo.run((tx) => styles.getReference(tx, actor(c), id(c, "businessId"), referenceId(c))));
  route("styleReferenceMedia", async (c) => {
    c.header("Cache-Control", "no-store");
    const businessId = id(c, "businessId");
    const reference = await repo.run((tx) => styles.getReference(tx, actor(c), businessId, referenceId(c)));
    return styles.resolveReferenceMedia(options.storage, businessId, reference);
  });
  route("updateStyleReference", async (c) => {
    const body = await readBody(c, r.updateStyleReference.body);
    return repo.run((tx) => styles.editReference(tx, actor(c), id(c, "businessId"), referenceId(c), body));
  });
  route("recordStyleAnalysis", async (c) => {
    const body = await readBody(c, r.recordStyleAnalysis.body);
    return repo.run((tx) => styles.editReference(tx, actor(c), id(c, "businessId"), referenceId(c), body));
  });
  route("deleteStyleReference", (c) => repo.run((tx) => styles.deleteReference(tx, actor(c), options.storage, id(c, "businessId"), referenceId(c))));
  route("listBusinessStyles", (c) => repo.run((tx) => styles.businessStyles(tx, actor(c), id(c, "businessId"))));
  route("getBusinessStyle", (c) => repo.run((tx) => styles.businessStyle(tx, actor(c), id(c, "businessId"), styleId(c))));
  route("saveBusinessStyle", async (c) => {
    const body = await readBody(c, r.saveBusinessStyle.body);
    return repo.run((tx) => styles.saveStyle(tx, actor(c), id(c, "businessId"), body));
  }, 201);
  route("updateBusinessStyle", async (c) => {
    const body = await readBody(c, r.updateBusinessStyle.body);
    return repo.run((tx) => styles.mutateBusinessStyle(tx, actor(c), id(c, "businessId"), styleId(c), body));
  });
  route("deleteBusinessStyle", (c) => repo.run(async (tx) => {
    await styles.mutateBusinessStyle(tx, actor(c), id(c, "businessId"), styleId(c));
    return { deleted: true };
  }));
  route("attachStyleToContent", async (c) => {
    const body = await readBody(c, r.attachStyleToContent.body);
    return repo.run((tx) => styles.attachStyle(tx, actor(c), id(c, "businessId"), id(c, "contentId"), body));
  });
  route("workerReferenceSource", (c) => {
    c.header("Cache-Control", "no-store");
    return repo.run(async (tx) => {
      const device = worker(c);
      await guardDevice(tx, device);
      const row = await getRow(tx, device, "job", id(c, "jobId"), true);
      await assertLease(tx, row.data, device.deviceId, attempt(c));
      return styles.sourceForJob(tx, device, row.data, options.storage);
    });
  });
  route("createPiece", async (c) => {
    const body = await readBody(c, r.createPiece.body);
    return repo.run((tx) => createPiece(tx, actor(c), id(c, "businessId"), body));
  }, 202);
  route("createJob", async (c) => {
    const body = await readBody(c, ComputeJobBody);
    if (body.compute !== "local") return compute.create(actor(c), body);
    return repo.run(async (tx) => {
      await requireScope(tx, actor(c), body.businessId);
      const supported = LocalWorkerJobType.safeParse(body.type);
      if (!supported.success) {
        throw new ApiFailure(422, "worker_unavailable", "No hay un ejecutor disponible para ese tipo de trabajo y destino.");
      }
      const type = supported.data;
      if (type === "analytics_public_sync") throw invalid("Solicita el respaldo desde Analíticas.");
      if (type === "analyze_reference" || type === "delete_reference") throw invalid("Usa las rutas de referencias de estilo.");
      if (type === "import_path") throw invalid("Usa el flujo de vista previa y confirmación de la carpeta.");
      if (type === "build_website") {
        return buildWebsite(tx, actor(c), body.businessId, BuildWebsiteBody.parse(body.input), body.idempotencyKey);
      }
      if (type === "render_final") throw invalid("La alta calidad se prepara al usar una versión.");
      if (type === "import_version") throw invalid("Sube el vídeo desde las versiones del contenido.");
      if (type === "render_preview") {
        const revision = await getRow(tx, actor(c), "revision", RevisionId.parse(body.input.revisionId));
        if (revision.businessId !== body.businessId) throw missing();
        const content = await getRow(tx, actor(c), "content", revision.data.contentId, true);
        // Renders the preview of the current version as it is; a rework goes through the revise route.
        assertAllowed(reworkBlocker({ ...content.data, status: "draft" }, revision.data));
        const existing = (await tx.list("job", [body.businessId])).find(({ data }) => data.type === type && data.compute === "local"
          && data.input.contentId === content.id && data.input.revisionId === revision.id
          && data.input.mode !== "replace" && data.status !== "cancelled");
        if (!existing || !isActivePreview(existing.data)) assertAllowed(newVersionBlocker(content.data));
        const plan = EditPlan.parse(revision.data.editPlan);
        const job = await enqueueRender(tx, { ...body, compute: "local", input: { ...body.input, revisionId: revision.id, contentId: content.id, plan, mode: "new" },
          idempotencyKey: existing?.data.idempotencyKey ?? "render_preview:" + body.businessId + ":" + hash(revision.id) });
        // A retry renders again: the content waits for it.
        if (isActivePreview(job) && content.data.status !== "rendering") {
          await compareAndPut(tx, "content", content, { ...content.data, status: "rendering", updatedAt: await tx.now() });
        }
        return { jobId: job.id, status: job.status };
      }
      const input = assetJobInputs[type].parse(body.input);
      const asset = await getRow(tx, actor(c), "asset", input.assetId);
      if (asset.businessId !== body.businessId) throw missing();
      const job = await enqueue(tx, { ...body, input, compute: "local" });
      return { jobId: job.id, status: job.status };
    });
  }, 202);
  route("workerClaim", async (c) => {
    const body = await readBody(c, r.workerClaim.body);
    const device = worker(c);
    if (body.deviceId && body.deviceId !== device.deviceId) throw new ApiFailure(403, "device_mismatch", "El dispositivo no coincide.");
    if (body.types.includes("analytics_public_sync") && Date.now() - (lastPublicScan.get(device.businessId) ?? 0) >= 60_000) {
      await repo.run((tx) => guardDevice(tx, device));
      const checkedAt = Date.now();
      lastPublicScan.set(device.businessId, checkedAt);
      try {
        await queuePublicSync(device, device.businessId);
      } catch (error) {
        lastPublicScan.delete(device.businessId);
        if (!(error instanceof ApiFailure && error.status === 404)) throw error;
      }
    }
    const { job, ended } = await repo.run(async (tx) => {
      const job = await tx.claimJob({
        ...body, types: body.types.filter((type) => LocalWorkerJobType.safeParse(type).success),
        worker: device.deviceId, businessIds: [device.businessId],
      });
      // Claiming can end jobs whose last lease expired.
      return { job, ended: await releaseEndedPreviews(tx, device.businessId) };
    });
    for (const upload of ended) await discardEndedUpload(options.storage, upload, publishedDeliverable);
    return { job };
  });
  route("workerAssetSource", async (c) => {
    c.header("Cache-Control", "no-store");
    const device = worker(c);
    const claimedAttempt = attempt(c);
    return repo.run(async (tx) => {
      await guardDevice(tx, device);
      const job = await getRow(tx, device, "job", id(c, "jobId"), true);
      await assertLease(tx, job.data, device.deviceId, claimedAttempt);
      const assetId = id(c, "assetId");
      const render = job.data.type === "render_preview" || job.data.type === "render_final";
      const permitted = render
        ? EditPlan.parse(job.data.input.plan).clips.some((clip) => clip.assetId === assetId)
        : Object.hasOwn(assetJobInputs, job.data.type) && job.data.input.assetId === assetId;
      if (!permitted) throw missing();
      const asset = sharedAsset((await getRow(tx, device, "asset", assetId)).data);
      if (!asset.objectKey) return { asset, source: { location: "local" } };
      if (!options.storage) return unavailable("storage_unavailable", "Configura Supabase Storage para descargar el original remoto.");
      const { file } = assetKeyParts(job.businessId, asset.objectKey);
      if (asset.objectKey !== [job.businessId, "asset", asset.id, asset.fileName].join("/")) throw missing();
      const source = await options.storage.signedUrl(job.businessId, "asset", asset.id, file);
      if (source.location !== "remote") throw missing();
      return { asset, source };
    });
  });
  route("workerVersionSource", async (c) => {
    c.header("Cache-Control", "no-store");
    const device = worker(c);
    const claimedAttempt = attempt(c);
    const job = await repo.run(async (tx) => {
      await guardDevice(tx, device);
      const row = await getRow(tx, device, "job", id(c, "jobId"), true);
      await assertLease(tx, row.data, device.deviceId, claimedAttempt);
      return row.data;
    });
    return { source: await versionSource(options.storage, job) };
  });
  route("jobProgress", async (c) => {
    const body = await readBody(c, r.jobProgress.body);
    const device = worker(c);
    const claimedAttempt = attempt(c);
    return repo.run(async (tx) => {
      await guardDevice(tx, device);
      const row = await getRow(tx, device, "job", id(c, "jobId"), true);
      const now = await assertLease(tx, row.data, device.deviceId, claimedAttempt);
      const saved = await tx.heartbeat(row, body.progress, body.label, now);
      if (!saved) throw conflict(row.data);
      return saved.data;
    });
  });
  route("jobComplete", async (c) => {
    const body = c.req.header("Content-Type") ? await readBody(c, completeBody) : completeBody.parse({});
    const device = worker(c);
    const claimedAttempt = attempt(c);
    const completionReceipt = { deviceId: device.deviceId, digest: completionDigest(body) };
    const repeated = (job: Job) => job.attempts === claimedAttempt && job.completionReceipt?.deviceId === device.deviceId
      && job.completionReceipt.digest === completionReceipt.digest && (job.status === "completed" || job.status === "failed");
    // The files of an uploaded version are checked before the transaction that publishes them (up to 500 MB).
    const claimed = await repo.run(async (tx) => {
      await guardDevice(tx, device);
      return (await getRow(tx, device, "job", id(c, "jobId"))).data;
    });
    if (claimed.type === "import_version" && !repeated(claimed)) {
      await repo.run(async (tx) => assertLease(tx, claimed, device.deviceId, claimedAttempt));
      await assertImportObjects(options.storage, claimed, importResult(body.result));
    }
    const finished = await repo.run(async (tx) => {
      await guardDevice(tx, device);
      const row = await getRow(tx, device, "job", id(c, "jobId"), true);
      if (repeated(row.data)) return row.data;
      await assertLease(tx, row.data, device.deviceId, claimedAttempt);
      if (row.data.type === "analytics_public_sync") {
        const batches = z.object({ batches: z.array(AnalyticsIngestBatch).max(2) }).parse(body.result).batches;
        if (batches.some(({ source }) => source !== "ytdlp" && source !== "instaloader")) throw invalid("Origen público no válido.");
        const { data: business } = await getRow(tx, device, "business", row.businessId);
        const readings = [];
        for (const batch of batches) readings.push(await analyticsService.ingest(business, batch));
        const now = await assertLease(tx, row.data, device.deviceId, claimedAttempt);
        return finishJob(tx, row, now, { status: "completed", result: { readings }, completionReceipt });
      }
      if (row.data.type === "analyze_reference") {
        if (body.status !== "completed") throw invalid("El análisis debe terminar antes de registrar su resultado.");
        const result = await styles.finishReference(tx, device, row.data, body.result);
        const now = await assertLease(tx, row.data, device.deviceId, claimedAttempt);
        return finishJob(tx, row, now, { status: "completed", result, completionReceipt });
      }
      if (row.data.type === "import_path") {
        if (body.status !== "completed") throw invalid("La importación debe terminar antes de registrar su resultado.");
        const result = await completePath(tx, row, device.deviceId, body.result, options.storage);
        const now = await assertLease(tx, row.data, device.deviceId, claimedAttempt);
        return finishJob(tx, row, now, { status: "completed", result, completionReceipt });
      }
      if (row.data.type === "build_website") {
        const result = WebsiteBuildResult.parse(body.result);
        const remote = result.zipSizeBytes <= MAX_UPLOAD_BYTES;
        if ((result.zipLocation === "remote") !== remote || body.status !== "completed") {
          throw invalid("La ubicación del ZIP no coincide con el resultado de la compilación.");
        }
        if (remote && await options.storage?.objectSize(row.businessId, "website", row.id, websiteArchive(claimedAttempt)) !== result.zipSizeBytes) {
          throw invalid("El ZIP remoto no coincide con los metadatos de la compilación.");
        }
        const now = await assertLease(tx, row.data, device.deviceId, claimedAttempt);
        return finishJob(tx, row, now, { status: "completed", result, completionReceipt });
      }
      if (row.data.type === "import_version") {
        const outcome = await publishUploadedVersion(tx, device, row.data, importResult(body.result));
        const now = await assertLease(tx, row.data, device.deviceId, claimedAttempt);
        return finishJob(tx, row, now, { ...outcome, completionReceipt });
      }
      const render = row.data.type === "render_preview" || row.data.type === "render_final";
      if (render) {
        const deliverable = Deliverable.parse(body.result?.deliverable);
        const name = row.data.type === "render_preview" ? "preview.mp4" : "final.mp4";
        await assertRenderObject(options.storage, row.businessId, deliverable, renderAttemptFile(row.data, name));
      }
      const outcome = render ? await publishRender(tx, device, row.data, body.result) : { status: body.status, result: body.result };
      const now = await assertLease(tx, row.data, device.deviceId, claimedAttempt);
      return finishJob(tx, row, now, { ...outcome, completionReceipt });
    });
    await discardEndedUpload(options.storage, finished, publishedDeliverable);
    return finished;
  });
  route("jobFail", async (c) => {
    const error = await readBody(c, z.object({ error: JobError }));
    const device = worker(c);
    const claimedAttempt = attempt(c);
    return repo.run(async (tx) => {
      await guardDevice(tx, device);
      const row = await getRow(tx, device, "job", id(c, "jobId"), true);
      const now = await assertLease(tx, row.data, device.deviceId, claimedAttempt);
      const failed = await finishJob(tx, row, now, { status: "failed", error: error.error });
      await releaseFailedPreview(tx, failed);
      return failed;
    }).then(async (failed) => {
      await discardEndedUpload(options.storage, failed, publishedDeliverable);
      return failed;
    });
  });
  route("listNotifications", (c) => repo.run(async (tx) => {
    const filter = BusinessId.optional().parse(c.req.query("businessId"));
    if (filter) await requireScope(tx, actor(c), filter);
    return (await tx.list("notification", filter ? [filter] : await scoped(tx, actor(c)))).reverse().map(({ data }) => data);
  }));
  route("markNotificationRead", (c) => repo.run(async (tx) => {
    const row = await getRow(tx, actor(c), "notification", id(c, "notificationId"), true);
    return row.data.read ? row.data : compareAndPut(tx, "notification", row, { ...row.data, read: true });
  }));
  route("listDevices", async (c) => {
    const businessId = id(c, "businessId");
    const identity = actor(c);
    if (identity.kind !== "user") throw new ApiFailure(403, "user_required", "Esta acción requiere una cuenta de usuario.");
    const { list, now } = await repo.run(async (tx) => {
      await requireScope(tx, identity, businessId);
      return { list: await tx.devices(businessId), now: await tx.now() };
    });
    const hasActiveExtension = list.some((device) => !device.revokedAt && (device.kind === "extension" || device.name === ANALYTICS_EXTENSION_NAME));
    if (!hasActiveExtension) return list;
    const summary = await analyticsService.extensionSummary(businessId, now);
    const nowMs = Date.parse(now);
    return list.map((device) => {
      if (device.revokedAt || (device.kind !== "extension" && device.name !== ANALYTICS_EXTENSION_NAME)) return device;
      const lastIngestAt = maxIso(device.metadata?.lastIngestAt, summary.latestCollectedAt);
      const lastReadAt = maxIso(device.metadata?.lastReadAt, device.lastSeenAt, lastIngestAt);
      const lastSeenAt = maxIso(device.lastSeenAt, lastReadAt);
      const online = Boolean(
        device.workerOnline
        || summary.recentCount24h > 0
        || (lastSeenAt && Date.parse(lastSeenAt) > nowMs - 86_400_000),
      );
      return {
        ...device,
        kind: "extension" as const,
        lastSeenAt,
        workerOnline: online,
        metadata: {
          ...(device.metadata ?? {}),
          ...(lastReadAt ? { lastReadAt } : {}),
          ...(lastIngestAt ? { lastIngestAt } : {}),
        },
      };
    });
  });
  route("revokeDevice", (c) => repo.run(async (tx) => {
    const identity = actor(c);
    if (identity.kind !== "user") throw new ApiFailure(403, "user_required", "Esta acción requiere una cuenta de usuario.");
    const device = await tx.deviceById(id(c, "deviceId"));
    if (!device) throw missing();
    await requireScope(tx, identity, device.businessId);
    return tx.revokeDevice(device.id);
  }));

  route("linkStart", async (c) => {
    const { businessId } = await readBody(c, r.linkStart.body);
    c.header("Cache-Control", "no-store");
    return link.start(actor(c), businessId);
  });
  route("linkComplete", async (c) => {
    const body = await readBody(c, r.linkComplete.body);
    c.header("Cache-Control", "no-store");
    const peer = peerAddress(c);
    return link.complete(body, peer);
  });
  route("syncPull", (c) => {
    const businessId = BusinessId.parse(c.req.query("businessId"));
    const since = IsoDate.optional().parse(c.req.query("since"));
    const limit = z.coerce.number().int().min(1).max(500).optional().parse(c.req.query("limit"));
    const page = z.string().max(512).regex(/^[\w-]+$/).optional().parse(c.req.query("page"));
    return repo.run((tx) => pullChanges(tx, actor(c), businessId, since, limit, page), { pull: true });
  });
  route("syncPush", async (c) => {
    const body = await readBody(c, r.syncPush.body);
    return applyPush(repo, actor(c), body, options.storage);
  });
  const chatOptions = { ...options, analyticsService };
  app.get(chatPaths.status, (c) => options.chat?.status(c)
    ?? c.json({ available: false, label: "MiniMax M4", maxInputChars: 4000 }, 200, { "Cache-Control": "no-store" }));
  app.post(chatPaths.confirm, (c) => options.chat?.confirm(c, chatOptions)
    ?? unavailable("minimax_unavailable", "La API de MiniMax no está configurada."));
  app.post(onboardingResearchPath, (c) => options.onboardingResearch
    ? options.onboardingResearch(c)
    : unavailable("minimax_unavailable", "La clave MINIMAX_API_KEY no está configurada en el servidor."));
  route("chat", (c) => options.chat ? options.chat(c, chatOptions) : unavailable("minimax_unavailable", "La API de MiniMax no está configurada."));
  return app;
}
