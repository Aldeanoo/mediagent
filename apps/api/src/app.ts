import { getConnInfo } from "@hono/node-server/conninfo";
import { deviceLink } from "./link.ts";
import { StorageInputError, StorageUnavailable, MAX_UPLOAD_BYTES } from "@mos/storage";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { z } from "zod";
import {
  API_ROUTES, AnalyticsQuery, AssetId, BuildWebsiteBody, BusinessId, Calendar, CampaignId, ContentId, DeliverableId, DeviceId, WebsiteBuildResult,
  IsoDate, JobError, JobId, NotificationId, RevisionId, RuleId, newId, websiteArchive, type Deliverable, type SignedUrl, type UploadRequestBody, type UploadTicket,
} from "@mos/schemas";
import { type Actor, type VerifyUser, authenticate, scoped } from "./auth.ts";
import { ApiFailure, conflict, invalid, missing } from "./errors.ts";
import { BrandPatch, CreateBusinessInput, RuleBody, addRule, approve, bundle, compareAndPut, createBusiness, feedback, getRow,
  patchBrand, patchBusiness, renderFinal, requireScope, setRuleActive, updatePreferences,
} from "./operations.ts";
import { assertLease, enqueue, finishJob } from "./queue.ts";
import { publishRender } from "./render-result.ts";
import { pullChanges, pushChanges } from "./sync-routes.ts";
import type { Repo, Transaction } from "./repo.ts";
import { buildWebsite } from "./website.ts";
import { reviseContent, type RevisionPlanner } from "./revise.ts";
import { editorialAnalytics } from "./analytics-report.ts";
import { umamiTraffic } from "./analytics-umami.ts";

interface Storage {
  upload(businessId: string, kind: string, id: string, input: z.output<typeof UploadRequestBody>): Promise<z.output<typeof UploadTicket>>;
  deliverableUrl(businessId: string, id: string, objectKey?: string): Promise<z.output<typeof SignedUrl>>;
  signedUrl(businessId: string, kind: string, id: string, file: string): Promise<z.output<typeof SignedUrl>>;
  objectSize(businessId: string, kind: string, id: string, file: string): Promise<number | null>;
}

export interface AppOptions {
  repo: Repo;
  verifyUser: VerifyUser;
  storage?: Storage;
  webOrigin?: string;
  chat?: (context: AppContext, options: AppOptions) => Promise<Response>;
  linkVerifyUrl?: string;
  revisionPlanner?: RevisionPlanner;
  analytics?: ReturnType<typeof editorialAnalytics>;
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
  jobId: JobId, deliverableId: DeliverableId, assetId: AssetId, ruleId: RuleId, notificationId: NotificationId, deviceId: DeviceId };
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
const completeBody = z.object({ status: z.enum(["completed", "review"]).default("completed"), result: objectData.optional() });
const imageFile = z.string().regex(/^(?:poster|storyboard-(?:0[1-9]|10))$/);

async function findDeliverable(tx: Transaction, who: Actor, deliverableId: string) {
  const row = await tx.get("deliverable", deliverableId);
  if (row) {
    await requireScope(tx, who, row.businessId);
    return { businessId: row.businessId, file: row.data };
  }
  for (const revision of await tx.list("revision", await scoped(tx, who))) {
    const file = [revision.data.preview, revision.data.final].find((item) => item?.id === deliverableId);
    if (file) return { businessId: revision.businessId, file };
  }
  throw missing();
}

function staysLocal(file: Deliverable) {
  return file.sizeBytes > MAX_UPLOAD_BYTES;
}

export function createApp(options: AppOptions) {
  const { repo } = options;
  const app = new Hono<Env>();
  const r = API_ROUTES;
  const link = deviceLink(repo, options.linkVerifyUrl ?? new URL("/app/settings", options.webOrigin ?? "http://localhost:3000").href);
  const analytics = options.analytics ?? editorialAnalytics(
    repo, umamiTraffic(process.env), process.env.MOS_ANALYTICS_MANUAL_PREPARATION !== "0",
  );

  app.use("/v1/*", cors({
    origin: options.webOrigin ? ["http://localhost:3000", options.webOrigin] : "http://localhost:3000",
    allowHeaders: ["Content-Type", "Authorization", "X-Job-Attempt", "Idempotency-Key"],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "OPTIONS"],
    exposeHeaders: ["x-vercel-ai-ui-message-stream"],
  }));
  app.use("/v1/*", async (c, next) => {
    const path = c.req.path;
    if ((path === r.health.path && c.req.method === "GET") || (path === r.linkComplete.path && c.req.method === "POST")) return next();
    c.set("actor", await authenticate(repo, options.verifyUser, c.req.header("Authorization")));
    return next();
  });
  app.use("/v1/*", (c, next) => bodyLimit({
    maxSize: c.req.path === r.chat.path ? 512 * 1024 : 16 * 1024 ** 2,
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
  route("listBusinesses", (c) => repo.run(async (tx) => (await tx.list("business", await scoped(tx, actor(c)))).map((row) => row.data)));
  route("createBusiness", async (c) => {
    const body = await readBody(c, CreateBusinessInput);
    return repo.run((tx) => createBusiness(tx, actor(c), body));
  }, 201);
  route("getBusiness", (c) => repo.run((tx) => bundle(tx, actor(c), id(c, "businessId"))));
  route("analyticsReport", (c) => {
    c.header("Cache-Control", "no-store");
    const { days } = AnalyticsQuery.parse(c.req.query());
    return analytics.report({ businessId: id(c, "businessId"), actor: actor(c), days: Number(days) });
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

  route("listAssets", (c) => repo.run(async (tx) => {
    const businessId = id(c, "businessId");
    await requireScope(tx, actor(c), businessId);
    return (await tx.list("asset", [businessId])).map((row) => row.data);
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
      return (await tx.list("job", [businessId])).map(({ data }) => data)
        .filter(({ type }) => type === "build_website")
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id))[0];
    });
    if (!job) return null;
    const { id: jobId, status, progress, progressLabel, error } = job;
    const result = status === "completed" ? WebsiteBuildResult.safeParse(job.result).data : undefined;
    const zip = result && (result.zipLocation === "remote" && options.storage
      ? await options.storage.signedUrl(businessId, "website", jobId, websiteArchive(job.attempts))
      : { location: "local" as const });
    return { jobId, status, progress, progressLabel, error, result, zip };
  });
  route("requestUpload", async (c) => {
    const businessId = id(c, "businessId");
    const body = await readBody(c, r.requestUpload.body);
    if (body.sizeBytes > MAX_UPLOAD_BYTES) throw invalid("El archivo supera el límite de 50 MB y debe quedarse en el espacio de trabajo local.");
    const kind = z.enum(["asset", "deliverable", "asset-poster", "revision-image", "website"]).default("asset").parse(c.req.query("kind"));
    const objectId = kind === "asset"
      ? AssetId.optional().parse(c.req.query("id")) ?? newId("asset")
      : (kind === "asset-poster" ? AssetId : kind === "revision-image" ? RevisionId : kind === "website" ? JobId : DeliverableId).parse(c.req.query("id"));
    await repo.run(async (tx) => {
      await requireScope(tx, actor(c), businessId);
      if (kind === "website") {
        const device = worker(c);
        const job = await getRow(tx, device, "job", objectId);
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
          const job = await getRow(tx, device, "job", jobId);
          if (job.businessId !== businessId) throw missing();
          await assertLease(tx, job.data, device.deviceId, attempt(c));
          const expected = job.data.type === "render_preview" ? "preview.mp4"
            : job.data.type === "render_final" ? "final.mp4" : undefined;
          if (!expected || !((body.fileName === expected && body.mime === "video/mp4")
            || (body.fileName === "poster.jpg" && body.mime === "image/jpeg"))) {
            throw invalid("El archivo no corresponde al render reservado.");
          }
          return;
        }
        const record = await findDeliverable(tx, actor(c), objectId);
        if (record.businessId !== businessId) throw missing();
        if (staysLocal(record.file)) throw invalid("Los archivos mayores de 50 MB se quedan en el espacio de trabajo local.");
        if (!((body.fileName === record.file.kind + ".mp4" && body.mime === "video/mp4" && body.sizeBytes === record.file.sizeBytes)
          || (body.fileName === "poster.jpg" && body.mime === "image/jpeg"))) {
          throw invalid("El archivo no coincide con los metadatos del entregable.");
        }
      }
      if (kind === "asset-poster" || kind === "revision-image") {
        const row = await getRow(tx, actor(c), kind === "asset-poster" ? "asset" : "revision", objectId);
        if (row.businessId !== businessId) throw missing();
        const valid = kind === "asset-poster" ? body.fileName === "poster.jpg" : /^(?:poster|storyboard-(?:0[1-9]|10))\.jpg$/.test(body.fileName);
        if (!valid || body.mime !== "image/jpeg") throw invalid("La imagen debe ser JPEG y usar el nombre de archivo de su vista previa.");
      }
    });
    if (!options.storage) return unavailable("storage_unavailable", "Configura Supabase Storage para solicitar una subida.");
    return options.storage.upload(businessId, kind, objectId, body);
  });
  route("listCampaigns", (c) => repo.run(async (tx) => {
    const businessId = id(c, "businessId");
    await requireScope(tx, actor(c), businessId);
    return (await tx.list("campaign", [businessId])).map((row) => row.data);
  }));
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
          preview: files.find((file) => file.id === revision.preview?.id)
            ?? revision.preview ?? files.find((file) => file.kind === "preview"),
          final: files.find((file) => file.id === revision.final?.id)
            ?? revision.final ?? files.find((file) => file.kind === "final"),
        };
      });
    return { content: row.data, revisions };
  }));
  route("sendFeedback", async (c) => {
    const body = await readBody(c, r.sendFeedback.body);
    return repo.run((tx) => feedback(tx, actor(c), id(c, "contentId"), body));
  });
  route("reviseContent", async (c) => reviseContent(repo, actor(c), id(c, "contentId"),
    await readBody(c, r.reviseContent.body), { planner: options.revisionPlanner, signal: c.req.raw.signal }), 202);
  route("approve", async (c) => {
    const { revisionId } = await readBody(c, r.approve.body);
    return repo.run((tx) => approve(tx, actor(c), id(c, "contentId"), revisionId));
  });
  route("renderFinal", (c) => repo.run((tx) => renderFinal(tx, actor(c), id(c, "revisionId"))), 202);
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
    if (!record.file.objectKey || record.file.location === "local" || staysLocal(record.file)) return { location: "local" };
    if (!options.storage) return unavailable("storage_unavailable", "Configura Supabase Storage para abrir el entregable.");
    return options.storage.deliverableUrl(record.businessId, deliverableId, record.file.objectKey);
  });
  route("assetPosterUrl", async (c) => {
    const row = await repo.run((tx) => getRow(tx, actor(c), "asset", id(c, "assetId")));
    return options.storage?.signedUrl(row.businessId, "asset-poster", row.id, "poster.jpg") ?? { location: "local" };
  });
  route("revisionImageUrl", async (c) => {
    const file = imageFile.parse(c.req.query("file") ?? "poster") + ".jpg";
    const row = await repo.run((tx) => getRow(tx, actor(c), "revision", id(c, "revisionId")));
    if (!options.storage) return { location: "local" };
    if (file === "poster.jpg" && row.data.preview?.objectKey) {
      const poster = await options.storage.signedUrl(row.businessId, "deliverable", row.data.preview.id, file);
      if (poster.location === "remote") return poster;
    }
    return options.storage.signedUrl(row.businessId, "revision-image", row.id, file);
  });
  route("getCalendar", (c) => repo.run(async (tx) => {
    const businessId = id(c, "businessId");
    await requireScope(tx, actor(c), businessId);
    return (await tx.get("calendar", businessId))?.data ?? Calendar.parse({ businessId });
  }));

  route("listJobs", (c) => repo.run(async (tx) => {
    const filter = BusinessId.optional().parse(c.req.query("businessId"));
    if (filter) await requireScope(tx, actor(c), filter);
    return (await tx.list("job", filter ? [filter] : await scoped(tx, actor(c)))).reverse().map(({ data }) => data);
  }));
  route("getJob", (c) => repo.run(async (tx) => (await getRow(tx, actor(c), "job", id(c, "jobId"))).data));
  route("createJob", async (c) => {
    const body = await readBody(c, r.createJob.body);
    return repo.run(async (tx) => {
      await requireScope(tx, actor(c), body.businessId);
      if (body.type === "build_website") {
        return buildWebsite(tx, actor(c), body.businessId, BuildWebsiteBody.parse(body.input), body.idempotencyKey);
      }
      if (body.type === "render_final") {
        const revisionId = RevisionId.parse(body.input.revisionId);
        const revision = await getRow(tx, actor(c), "revision", revisionId);
        if (revision.businessId !== body.businessId) throw missing();
        return renderFinal(tx, actor(c), revisionId);
      }
      if (body.type === "render_preview") {
        const revision = await getRow(tx, actor(c), "revision", RevisionId.parse(body.input.revisionId));
        if (revision.businessId !== body.businessId) throw missing();
        const content = await getRow(tx, actor(c), "content", revision.data.contentId);
        if (content.data.currentRevisionId !== revision.id || content.data.approvedRevisionId === revision.id) {
          throw new ApiFailure(409, "stale_revision", "El render requiere una revisión actual pendiente de aprobación.");
        }
        body.input = { revisionId: revision.id, contentId: content.id, plan: revision.data.editPlan };
      }
      const job = await enqueue(tx, body);
      return { jobId: job.id, status: job.status };
    });
  }, 202);
  route("workerClaim", async (c) => {
    const body = await readBody(c, r.workerClaim.body);
    const device = worker(c);
    if (body.deviceId && body.deviceId !== device.deviceId) throw new ApiFailure(403, "device_mismatch", "El dispositivo no coincide.");
    return repo.run(async (tx) => ({ job: await tx.claimJob({
      ...body, worker: device.deviceId, businessIds: [device.businessId],
    }) }));
  });
  route("jobProgress", async (c) => {
    const body = await readBody(c, r.jobProgress.body);
    const device = worker(c);
    const claimedAttempt = attempt(c);
    return repo.run(async (tx) => {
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
    return repo.run(async (tx) => {
      const row = await getRow(tx, device, "job", id(c, "jobId"), true);
      const now = await assertLease(tx, row.data, device.deviceId, claimedAttempt);
      if (row.data.type === "build_website") {
        const result = WebsiteBuildResult.parse(body.result);
        const remote = result.zipSizeBytes <= MAX_UPLOAD_BYTES;
        if ((result.zipLocation === "remote") !== remote || body.status !== "completed") {
          throw invalid("La ubicación del ZIP no coincide con el resultado de la compilación.");
        }
        if (remote && await options.storage?.objectSize(row.businessId, "website", row.id, websiteArchive(claimedAttempt)) !== result.zipSizeBytes) {
          throw invalid("El ZIP remoto no coincide con los metadatos de la compilación.");
        }
        return finishJob(tx, row, now, { status: "completed", result });
      }
      const render = row.data.type === "render_preview" || row.data.type === "render_final";
      const outcome = render ? await publishRender(tx, device, row.data, body.result) : { ...body, result: body.result };
      return finishJob(tx, row, now, outcome);
    });
  });
  route("jobFail", async (c) => {
    const error = await readBody(c, z.object({ error: JobError }));
    const device = worker(c);
    const claimedAttempt = attempt(c);
    return repo.run(async (tx) => {
      const row = await getRow(tx, device, "job", id(c, "jobId"), true);
      const now = await assertLease(tx, row.data, device.deviceId, claimedAttempt);
      return finishJob(tx, row, now, { status: "failed", error: error.error });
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
  route("listDevices", (c) => repo.run(async (tx) => {
    const businessId = id(c, "businessId");
    const identity = actor(c);
    if (identity.kind !== "user") throw new ApiFailure(403, "user_required", "Esta acción requiere una cuenta de usuario.");
    await requireScope(tx, identity, businessId);
    return tx.devices(businessId);
  }));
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
    let peer = "local";
    if (c.env && typeof c.env === "object" && "incoming" in c.env) peer = getConnInfo(c).remote.address ?? peer;
    return link.complete(body, peer);
  });
  route("syncPull", (c) => {
    const businessId = BusinessId.parse(c.req.query("businessId"));
    const since = IsoDate.optional().parse(c.req.query("since"));
    return repo.run((tx) => pullChanges(tx, actor(c), businessId, since), { pull: true });
  });
  route("syncPush", async (c) => {
    const body = await readBody(c, r.syncPush.body);
    return repo.run((tx) => pushChanges(tx, actor(c), body));
  });
  route("chat", (c) => options.chat ? options.chat(c, options) : unavailable("minimax_unavailable", "Configura MINIMAX_API_KEY para habilitar el chat."));
  return app;
}
