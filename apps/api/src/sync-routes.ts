import { isDeepStrictEqual } from "node:util";
import { Business, Preferences, StyleRule, SyncChange, SyncPullResponse, SyncPushBody, SyncPushResponse } from "@mos/schemas";
import { z } from "zod";
import type { Actor } from "./auth.ts";
import { invalid, missing, ApiFailure } from "./errors.ts";
import { requireScope } from "./operations.ts";
import { entities, type Entity, type Transaction } from "./repo.ts";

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

async function ensureParent(tx: Transaction, entity: Entity, id: string, businessId: string) {
  const parent = await tx.get(entity, id);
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

export async function pushChanges(tx: Transaction, actor: Actor, input: Push): Promise<PushResponse> {
  const { businessId } = input;
  await requireScope(tx, actor, businessId);
  const items = input.changes.map((change) => ({ change, data: parseChange(change, businessId) }));
  items.sort((a, b) => order.indexOf(a.change.entity) - order.indexOf(b.change.entity));
  const result: PushResponse = { applied: [], conflicts: [] };

  for (const { change, data } of items) {
    const { entity, id, expectedVersion } = change;
    const ref = { entity, id };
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
    if (entity === "asset") {
      const { originalPath: _originalPath, derived: _derived, ...asset } = entities.asset.parse(value);
      const previous = current && entities.asset.parse(current.data);
      if ((!previous && await tx.get("asset_upload", id))
        || (asset.objectKey && asset.objectKey !== previous?.objectKey)
        || (previous?.objectKey && (asset.sha256 !== previous.sha256 || asset.sizeBytes !== previous.sizeBytes
          || asset.fileName !== previous.fileName || asset.kind !== previous.kind || !isDeepStrictEqual(asset.probe, previous.probe)))) {
        result.conflicts.push({ ...ref, current: conflictData(current?.data, current?.version) });
        continue;
      }
      value = { ...asset, derived: {}, objectKey: previous?.objectKey, location: previous?.objectKey ? "remote-only" : "local" };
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
      if (!["completed", "failed", "cancelled"].includes(job.status) || job.claimedBy || job.leaseUntil || job.error?.retryable) {
        throw invalid("Los trabajos activos se crean y actualizan mediante las rutas de la cola.");
      }
    }
    if (entity === "content") {
      const content = entities.content.parse(value);
      await ensureParent(tx, "campaign", content.campaignId, businessId);
      value = { ...content, updatedAt: now };
    }
    if (entity === "revision") {
      const revision = entities.revision.parse(value);
      await ensureParent(tx, "content", revision.contentId, businessId);
      if (current) {
        const previous = entities.revision.parse(current.data);
        if (!isDeepStrictEqual(previous.editPlan, revision.editPlan) || previous.contentId !== revision.contentId
          || previous.number !== revision.number || previous.createdAt !== revision.createdAt) {
          throw new ApiFailure(409, "immutable_revision", "Crea una revisión nueva para cambiar el plan de edición.");
        }
      }
      for (const kind of ["preview", "final"] as const) {
        const deliverable = revision[kind];
        if (deliverable && (deliverable.revisionId !== id || deliverable.kind !== kind)) {
          throw invalid("El entregable no coincide con su revisión.");
        }
      }
    }
    if (entity === "deliverable") {
      await ensureParent(tx, "revision", entities.deliverable.parse(value).revisionId, businessId);
    }
    const saved = await tx.put(entity, id, businessId, value, expectedVersion);
    if (saved) {
      result.applied.push({ ...ref, version: saved.version });
    } else {
      const latest = await tx.get(entity, id);
      result.conflicts.push({ ...ref, current: latest?.businessId === businessId ? conflictData(latest.data, latest.version) : null });
    }
  }
  return result;
}

export async function pullChanges(tx: Transaction, actor: Actor, businessId: string, since?: string): Promise<PullResponse> {
  await requireScope(tx, actor, businessId);
  const cursor = await tx.now();
  if (since && Date.parse(since) > Date.parse(cursor)) throw invalid("El cursor no puede estar en el futuro.");
  const changes: PullResponse["changes"] = [];
  for (const entity of order) {
    if (entity === "rule") continue;
    const rows = await tx.list(entity, [businessId], since, cursor);
    for (const row of rows) changes.push({ entity, id: row.id, data: row.data, version: row.version });
  }
  return { cursor, changes };
}
