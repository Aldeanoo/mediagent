import { isDeepStrictEqual } from "node:util";
import {
  Business, BusinessId, IsoDate, Preferences, StyleRule, SyncChange, SyncPullResponse, SyncPushBody, SyncPushResponse,
  calendarEntryBlocker, checkedFileBlocker, isUploadedVersion, reworkBlocker, type Calendar, type ContentItem, type Deliverable,
} from "@mos/schemas";
import type { ObjectStorage } from "@mos/storage";
import { z } from "zod";
import type { Actor } from "./auth.ts";
import { invalid, missing, ApiFailure } from "./errors.ts";
import { compareAndPut, requireScope } from "./operations.ts";
import { assertRenderObject } from "./render-result.ts";
import { sharedAsset } from "./asset-upload.ts";
import { entities, type Entity, type Repo, type Transaction } from "./repo.ts";

type Push = z.output<typeof SyncPushBody>;
type Change = z.output<typeof SyncChange>;
type PushResponse = z.output<typeof SyncPushResponse>;
type PullResponse = z.output<typeof SyncPullResponse>;
const order = ["business", "brand", "preferences", "asset", "campaign", "content", "revision", "deliverable", "job", "calendar", "rule"] as const satisfies readonly Change["entity"][];

function parseChange(change: Change, businessId: string) {
  const schema = change.entity === "rule" ? StyleRule : entities[change.entity];
  const parsed = schema.parse(change.data);
  if (("businessId" in parsed && parsed.businessId !== businessId) || ("id" in parsed && parsed.id !== change.id)) {
    throw invalid("Los identificadores del cambio no coinciden.");
  }
  if ((change.entity === "business" || change.entity === "brand" || change.entity === "preferences" || change.entity === "calendar")
    && change.id !== businessId) throw invalid("Este registro usa el identificador del negocio.");
  return parsed;
}

async function ensureParent<E extends Entity>(tx: Transaction, entity: E, id: string, businessId: string, lock = false) {
  const parent = await tx.get(entity, id, lock);
  if (!parent || parent.businessId !== businessId) throw missing();
  return parent;
}

const conflictData = (data: object | undefined, version: number | undefined) =>
  data ? { ...data, version } : null;

function comparable(entity: Entity, input: object) {
  const { version, ...data } = JSON.parse(JSON.stringify(input));
  if (entity === "content" || entity === "business") delete data.updatedAt;
  if (entity === "business") {
    delete data.organizationId;
    delete data.createdAt;
  }
  return data;
}

/**
 * The versions a pushed content points at must be versions of that content with a file that passed QA.
 * Only pointers that changed are checked: rows stored before this rule keep syncing.
 */
async function assertChosenVersions(tx: Transaction, content: ContentItem, previous: ContentItem | undefined) {
  for (const key of ["inUseRevisionId", "pendingUseRevisionId"] as const) {
    const revisionId = content[key];
    if (!revisionId || revisionId === previous?.[key]) continue;
    const revision = await tx.get("revision", revisionId);
    if (!revision || revision.businessId !== content.businessId || revision.data.contentId !== content.id) {
      throw invalid("La versión elegida de «" + content.title + "» no es una versión de esa pieza.");
    }
    const blocker = checkedFileBlocker(revision.data);
    if (blocker) throw new ApiFailure(409, blocker.code, blocker.message);
  }
}

/** A confirmed date needs a content of the business with a version in use, as in the local workspace. */
async function assertCalendar(tx: Transaction, businessId: string, calendar: Calendar) {
  for (const entry of calendar.entries) {
    if (entry.status !== "confirmed") continue;
    const content = await tx.get("content", entry.contentId);
    if (!content || content.businessId !== businessId) {
      throw invalid("La entrada del calendario no coincide con un contenido elegible (" + entry.contentId + ").");
    }
    const blocker = calendarEntryBlocker(entry, content.data);
    if (blocker) throw invalid(blocker);
  }
}

type Refusal = NonNullable<PushResponse["conflicts"][number]["reason"]>;
type Storage = Pick<ObjectStorage, "objectSize" | "readObject">;
const changeKey = (ref: { entity: string; id: string }) => ref.entity + ":" + ref.id;

/** Some applied changes failed the checks that run once the whole push is in place. The transaction must roll back. */
class RefusedChanges extends Error {
  constructor(readonly refusals: ReadonlyMap<string, Refusal>) {
    super("Some changes of the push were refused.");
  }
}

/**
 * Applies a push. A change that fails its own check (a content pointing at a version that is not valid,
 * a confirmed date without a version in use) is refused alone: the push runs again without it and reports
 * it as a conflict with its reason, so the rest of the queue keeps syncing and no invalid pointer is stored.
 */
export async function applyPush(repo: Repo, actor: Actor, input: Push, storage?: Storage): Promise<PushResponse> {
  const refused = new Map<string, Refusal>();
  for (;;) {
    try {
      return await repo.run((tx) => pushChanges(tx, actor, input, storage, refused));
    } catch (error) {
      if (!(error instanceof RefusedChanges)) throw error;
      // Each round refuses at least one more change, so this ends.
      for (const [key, reason] of error.refusals) refused.set(key, reason);
    }
  }
}

async function pushChanges(
  tx: Transaction, actor: Actor, input: Push, storage: Storage | undefined, refused: ReadonlyMap<string, Refusal>,
): Promise<PushResponse> {
  const { businessId } = input;
  await requireScope(tx, actor, businessId);
  const items = input.changes.map((change) => ({ change, data: parseChange(change, businessId) }));
  items.sort((a, b) => order.indexOf(a.change.entity) - order.indexOf(b.change.entity));
  const result: PushResponse = { applied: [], conflicts: [] };
  // Checked once every change is in place: a content may arrive with the revisions it points at.
  const checks: Array<{ ref: { entity: string; id: string }; run: () => Promise<void> }> = [];
  // Each content as the server had it before this push, to judge which versions were already in use or pending.
  const contentsBefore = new Map<string, ContentItem | undefined>();

  const checkFile = async (file: Deliverable, previous?: Deliverable) => {
    if (previous?.id === file.id && (previous.sha256 !== file.sha256 || previous.sizeBytes !== file.sizeBytes
      || (previous.objectKey && previous.objectKey !== file.objectKey))) {
      throw new ApiFailure(409, "immutable_deliverable", "El entregable existente conserva sus bytes y su clave remota.");
    }
    if (file.objectKey && file.objectKey !== previous?.objectKey) {
      await assertRenderObject(storage, businessId, file, file.kind + ".mp4");
    }
  };

  for (const { change, data } of items) {
    const { entity, id, expectedVersion } = change;
    const ref = { entity, id };
    const reason = refused.get(changeKey(ref));
    if (reason) {
      const latest = entity === "rule" ? undefined : await tx.get(entity, id);
      const current = latest?.businessId === businessId ? conflictData(latest.data, latest.version) : null;
      result.conflicts.push({ ...ref, current, reason });
      continue;
    }
    if (entity === "rule") {
      const row = await tx.get("preferences", businessId, true);
      if (!row) throw missing();
      const rule = StyleRule.parse(data);
      const current = row.data.rules.find((item) => item.id === id);
      if (row.version !== expectedVersion) {
        result.conflicts.push({ ...ref, current: conflictData(current, row.version) ?? { version: row.version } });
        continue;
      }
      const rules = current ? row.data.rules.map((item) => item.id === id ? rule : item) : [...row.data.rules, rule];
      const saved = await tx.put("preferences", businessId, businessId, Preferences.parse({ ...row.data, rules }), row.version);
      result.applied.push({ ...ref, version: saved!.version });
      continue;
    }

    const content = entity === "revision"
      ? (await ensureParent(tx, "content", entities.revision.parse(data).contentId, businessId, true)).data
      : undefined;
    const current = await tx.get(entity, id, true);
    if (current && current.businessId !== businessId) throw missing();
    if ((current?.version ?? null) !== expectedVersion) {
      if (current && isDeepStrictEqual(comparable(entity, current.data), comparable(entity, data))) {
        // A previous request may have committed even if the client lost the response.
        result.applied.push({ ...ref, version: current.version });
      } else {
        result.conflicts.push({ ...ref, current: conflictData(current?.data, current?.version) });
      }
      continue;
    }
    const now = await tx.now();
    let value = entities[entity].parse(data);
    let updateRevision: (() => Promise<unknown>) | undefined;
    let check: (() => Promise<void>) | undefined;
    if (entity === "asset") {
      const asset = entities.asset.parse(value);
      const previous = current && entities.asset.parse(current.data);
      if ((!previous && await tx.get("asset_upload", id))
        || (asset.objectKey && asset.objectKey !== previous?.objectKey)
        || (previous?.objectKey && (asset.sha256 !== previous.sha256 || asset.sizeBytes !== previous.sizeBytes
          || asset.fileName !== previous.fileName || asset.kind !== previous.kind || !isDeepStrictEqual(asset.probe, previous.probe)))) {
        result.conflicts.push({ ...ref, current: conflictData(current?.data, current?.version) });
        continue;
      }
      value = sharedAsset({
        ...asset, objectKey: previous?.objectKey, sourceDeviceId: previous?.sourceDeviceId,
        remoteDerivatives: previous?.remoteDerivatives,
      });
    }
    if (entity === "business") {
      if (!current) throw missing();
      const prior = Business.parse(current.data);
      value = Business.parse({ ...value, organizationId: prior.organizationId, createdAt: prior.createdAt, updatedAt: now });
    }
    if (entity === "job") {
      // Job execution state is authoritative on the server. Legacy local history can be imported.
      if (current) {
        result.conflicts.push({ ...ref, current: conflictData(current.data, current.version) });
        continue;
      }
      const job = entities.job.parse(data);
      if (job.type === "analyze_reference" || job.type === "delete_reference") throw invalid("Las tareas de referencia se gestionan mediante sus propias rutas.");
      if (job.type === "import_path" || job.type === "intake_batch") throw invalid("La ingesta se registra mediante las rutas de contenido.");
      if (!["completed", "failed", "cancelled"].includes(job.status) || job.claimedBy || job.leaseUntil || job.error?.retryable) {
        throw invalid("Los trabajos activos se crean y actualizan mediante las rutas de la cola.");
      }
    }
    if (entity === "content") {
      const content = entities.content.parse(value);
      await ensureParent(tx, "campaign", content.campaignId, businessId);
      value = { ...content, updatedAt: now };
      const previous = current && entities.content.parse(current.data);
      if (!contentsBefore.has(id)) contentsBefore.set(id, previous);
      check = () => assertChosenVersions(tx, content, previous);
    }
    if (entity === "calendar") {
      const calendar = entities.calendar.parse(value);
      check = () => assertCalendar(tx, businessId, calendar);
    }
    if (entity === "revision") {
      const revision = entities.revision.parse(value);
      const previous = current && entities.revision.parse(current.data);
      // The version in use, or the one waiting for its HQ file, keeps its plan and its files. It is protected when it
      // was chosen before this push and still is after it: the push may carry "rework X, then use X" or "use another
      // version, then rework X", both valid on the device, which only reworks a version that is not chosen at that moment.
      const before = contentsBefore.has(revision.contentId) ? contentsBefore.get(revision.contentId) : content;
      const chosenIn = (item: ContentItem | undefined) => item?.inUseRevisionId === id || item?.pendingUseRevisionId === id;
      const chosen = chosenIn(before) && chosenIn(content);
      // A version made from an uploaded video has its upload record and no plan, as the device created it.
      if (isUploadedVersion(revision) !== Boolean(revision.upload) || (isUploadedVersion(revision) && (revision.editPlan || revision.renderInputs))) {
        throw invalid("Una versión subida conserva los datos de su vídeo y no tiene plan de edición.");
      }
      if (previous) {
        if (previous.contentId !== revision.contentId || previous.number !== revision.number || previous.createdAt !== revision.createdAt
          || previous.origin !== revision.origin || !isDeepStrictEqual(previous.upload, revision.upload)) {
          throw new ApiFailure(409, "immutable_revision", "Crea otra versión para cambiar el plan de edición de esta.");
        }
        const replanned = !isDeepStrictEqual(previous.editPlan, revision.editPlan);
        if (replanned && chosen) {
          // Refused alone: the rest of the push still syncs.
          const blocker = reworkBlocker({ ...before!, currentRevisionId: id, status: "ready" }, previous)!;
          throw new RefusedChanges(new Map([[changeKey(ref), { code: blocker.code, message: blocker.message }]]));
        }
        // A rework replaces the plan together with a new preview and without the old HQ file.
        const reworked = revision.preview?.id !== previous.preview?.id && !revision.final;
        if (replanned && !reworked) {
          throw new ApiFailure(409, "immutable_revision", "Crea otra versión para cambiar el plan de edición de esta.");
        }
      }
      for (const kind of ["preview", "final"] as const) {
        const deliverable = revision[kind];
        const prior = previous?.[kind];
        if (chosen && prior && (!deliverable || deliverable.id !== prior.id
          || !isDeepStrictEqual(prior.qa, deliverable.qa))) {
          throw new ApiFailure(409, "immutable_deliverable", "La versión en uso conserva sus archivos y sus controles.");
        }
        if (deliverable && (deliverable.revisionId !== id || deliverable.kind !== kind)) {
          throw invalid("El entregable no coincide con su revisión.");
        }
        if (deliverable) await checkFile(deliverable, prior);
      }
    }
    if (entity === "deliverable") {
      const file = entities.deliverable.parse(value);
      const revision = await tx.get("revision", file.revisionId, true);
      if (!revision || revision.businessId !== businessId) throw missing();
      const previous = current && entities.deliverable.parse(current.data);
      if (previous && (previous.revisionId !== file.revisionId || previous.kind !== file.kind)) throw invalid("El entregable pertenece a otra revisión.");
      const embedded = revision.data[file.kind];
      if (embedded && (embedded.id !== file.id || !isDeepStrictEqual(embedded.qa, file.qa))) {
        throw invalid("El entregable no coincide con los controles de su revisión.");
      }
      await checkFile(file, previous ?? embedded);
      if (!isDeepStrictEqual(embedded, file)) {
        updateRevision = () => compareAndPut(tx, "revision", revision, { ...revision.data, [file.kind]: file });
      }
    }
    const saved = await tx.put(entity, id, businessId, value, expectedVersion);
    if (saved) {
      await updateRevision?.();
      if (check) checks.push({ ref, run: check });
      result.applied.push({ ...ref, version: saved.version });
    } else {
      const latest = await tx.get(entity, id);
      result.conflicts.push({ ...ref, current: latest?.businessId === businessId ? conflictData(latest.data, latest.version) : null });
    }
  }
  const refusals = new Map<string, Refusal>();
  for (const check of checks) {
    try {
      await check.run();
    } catch (error) {
      if (!(error instanceof ApiFailure)) throw error;
      refusals.set(changeKey(check.ref), { code: error.code, message: error.message });
    }
  }
  if (refusals.size) throw new RefusedChanges(refusals);
  return result;
}

const PageCursor = z.object({
  businessId: BusinessId, since: IsoDate.optional(), cursor: IsoDate,
  entity: z.enum(order).exclude(["rule"]), after: z.string().regex(/^[a-z]{3}_[0-9A-HJKMNP-TV-Z]{26}$/).optional(),
});

export async function pullChanges(
  tx: Transaction, actor: Actor, businessId: string, since?: string, limit?: number, page?: string,
): Promise<PullResponse> {
  await requireScope(tx, actor, businessId);
  const now = await tx.now();
  let resume: z.output<typeof PageCursor> | undefined;
  if (page) {
    try { resume = PageCursor.parse(JSON.parse(Buffer.from(page, "base64url").toString("utf8"))); }
    catch { throw invalid("El cursor de página no es válido."); }
    if (!limit || resume.businessId !== businessId || resume.since !== since) throw invalid("La página no corresponde a esta sincronización.");
  }
  const cursor = resume?.cursor ?? now;
  if ((since && Date.parse(since) > Date.parse(cursor)) || Date.parse(cursor) > Date.parse(now)) {
    throw invalid("El cursor no puede estar en el futuro.");
  }
  const changes: PullResponse["changes"] = [];
  for (const entity of order.slice(resume ? order.indexOf(resume.entity) : 0)) {
    if (entity === "rule") continue;
    const after = resume?.entity === entity ? resume.after : undefined;
    const remaining = limit === undefined ? undefined : limit - changes.length;
    const rows = await tx.list(entity, [businessId], since, cursor, remaining === undefined ? undefined : { after, limit: remaining + 1 });
    const included = remaining === undefined ? rows : rows.slice(0, remaining);
    for (const row of included) {
      if (entity === "job") {
        const { type } = entities.job.parse(row.data);
        if (type === "analyze_reference" || type === "delete_reference") continue;
      }
      const data = entity === "asset" ? sharedAsset(entities.asset.parse(row.data)) : row.data;
      changes.push({ entity, id: row.id, data, version: row.version });
    }
    if (included.length < rows.length) {
      const state = { businessId, since, cursor, entity, after: included.at(-1)?.id ?? after };
      return { cursor, changes, nextPage: Buffer.from(JSON.stringify(state)).toString("base64url") };
    }
  }
  return { cursor, changes };
}
