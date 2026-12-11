import {
  AddRuleBody, Brand, Business, BusinessId, Calendar, ContentItem, CreateBusinessBody, FeedbackBody, Preferences, Revision, RuleAttachment, StyleRule, UpdateBrandBody, UpdateBusinessBody, UpdateRuleAttachmentBody, newId,
  type BusinessBundle, type Deliverable,
} from "@mos/schemas";
import { z } from "zod";
import { type Actor, hash, scoped } from "./auth.ts";
import { ApiFailure, conflict, invalid, missing } from "./errors.ts";
import { enqueue, transition } from "./queue.ts";
import type { Entity, EntityData, Row, Transaction } from "./repo.ts";

export const expectedVersion = z.number().int().nonnegative();
export const BrandPatch = UpdateBrandBody.extend({ expectedVersion: expectedVersion.optional() });
export const RuleBody = AddRuleBody.extend({ expectedVersion: expectedVersion.optional(), check: StyleRule.shape.check });
export const CreateBusinessInput = CreateBusinessBody.extend({
  business: CreateBusinessBody.shape.business.extend({ id: BusinessId.optional() }),
});
type Feedback = z.output<typeof FeedbackBody>;

export async function requireScope(tx: Transaction, actor: Actor, businessId: string) {
  if (!(await scoped(tx, actor)).includes(businessId)) throw missing();
}

export async function getRow<E extends Entity>(tx: Transaction, actor: Actor, entity: E, id: string, lock = false) {
  const row = await tx.get(entity, id);
  if (!row) throw missing();
  await requireScope(tx, actor, row.businessId);
  if (!lock) return row;
  const locked = await tx.get(entity, id, true);
  if (!locked || locked.businessId !== row.businessId) throw missing();
  return locked;
}

export async function compareAndPut<E extends Entity>(
  tx: Transaction, entity: E, row: Row<E>, data: EntityData<E>, expected = row.version,
) {
  if (expected !== row.version) throw conflict(row.data);
  const updated = await tx.put(entity, row.id, row.businessId, data, expected);
  if (!updated) throw conflict((await tx.get(entity, row.id))?.data ?? null);
  return updated.data;
}

export async function bundle(tx: Transaction, actor: Actor, id: string): Promise<BusinessBundle> {
  const { data: business } = await getRow(tx, actor, "business", id);
  const brand = (await tx.get("brand", id))?.data ?? Brand.parse({ businessId: id });
  const preferences = (await tx.get("preferences", id))?.data ?? Preferences.parse({ businessId: id });
  return { business, brand, preferences };
}

export async function createBusiness(tx: Transaction, actor: Actor, body: z.output<typeof CreateBusinessInput>) {
  if (actor.kind !== "user") throw new ApiFailure(403, "user_required", "Esta acción requiere una cuenta de usuario.");
  const organizationId = body.business.organizationId ?? newId("organization");
  if (body.business.organizationId) {
    if (!(await tx.isMember(actor.userId, organizationId))) throw missing();
  } else {
    await tx.createOrganization(organizationId, body.business.name, actor.userId);
  }
  const id = body.business.id ?? newId("business");
  const now = await tx.now();
  const business = Business.parse({ ...body.business, id, organizationId, createdAt: now, updatedAt: now });
  if ((await tx.list("business", await scoped(tx, actor))).some((row) =>
    row.data.organizationId === organizationId && row.data.slug === business.slug)) {
    throw new ApiFailure(409, "slug_conflict", "Ya existe ese identificador de negocio.");
  }
  if (!(await tx.put("business", id, id, business, null))) {
    throw new ApiFailure(409, "business_exists", "Ya existe un negocio con esos datos.");
  }
  const brand = Brand.parse({ ...body.brand, businessId: id });
  const preferences = Preferences.parse({ ...body.preferences, businessId: id });
  await tx.put("brand", id, id, brand, null);
  await tx.put("preferences", id, id, preferences, null);
  await tx.put("calendar", id, id, Calendar.parse({ businessId: id }), null);
  return { business, brand, preferences };
}

export async function patchBusiness(tx: Transaction, actor: Actor, id: string, body: UpdateBusinessBody) {
  const row = await getRow(tx, actor, "business", id, true);
  const { expectedVersion: expected, organizationId, ...patch } = body;
  if (organizationId !== undefined && organizationId !== row.data.organizationId) throw invalid("La organización del negocio no puede cambiar.");
  return compareAndPut(tx, "business", row, Business.parse({ ...row.data, ...patch, updatedAt: await tx.now() }), expected);
}

export async function patchBrand(tx: Transaction, actor: Actor, id: string, body: z.output<typeof BrandPatch>) {
  const row = await getRow(tx, actor, "brand", id, true);
  const { expectedVersion: expected, ...patch } = body;
  return compareAndPut(tx, "brand", row, Brand.parse({ ...row.data, ...patch }), expected);
}

export async function setRuleActive(tx: Transaction, actor: Actor, id: string, ruleId: string, active: boolean, expected?: number) {
  const row = await getRow(tx, actor, "preferences", id, true);
  const current = row.data.rules.find((rule) => rule.id === ruleId);
  if (!current) throw missing();
  const updated = { ...current, active };
  await compareAndPut(tx, "preferences", row, {
    ...row.data, rules: row.data.rules.map((rule) => rule.id === ruleId ? updated : rule),
  }, expected);
  return updated;
}
export async function updatePreferences(tx: Transaction, actor: Actor, id: string, body: Preferences, expected = body.version) {
  const row = await getRow(tx, actor, "preferences", id, true);
  if (body.businessId !== id) throw invalid("El identificador del negocio no coincide.");
  return compareAndPut(tx, "preferences", row, body, expected);
}

export async function addRule(tx: Transaction, actor: Actor, id: string, input: z.output<typeof RuleBody>) {
  const row = await getRow(tx, actor, "preferences", id, true);
  const { expectedVersion: expected, ...fields } = input;
  const rule = StyleRule.parse({ ...fields, id: newId("rule"), source: { kind: "manual" }, createdAt: await tx.now() });
  await compareAndPut(tx, "preferences", row, { ...row.data, rules: [...row.data.rules, rule] }, expected);
  return rule;
}

export async function attachRuleImageToPreferences(
  tx: Transaction,
  actor: Actor,
  businessId: string,
  ruleId: string,
  attachment: RuleAttachment
) {
  const row = await getRow(tx, actor, "preferences", businessId, true);
  const current = row.data.rules.find((rule) => rule.id === ruleId);
  if (!current) throw missing();
  const existing = current.attachments.find((att) => att.id === attachment.id);
  if (existing) return existing;
  if (current.attachments.length >= 20) {
    throw invalid("Cada regla admite como máximo 20 imágenes adjuntas.");
  }
  const updatedRule = StyleRule.parse({
    ...current,
    attachments: [...current.attachments, attachment],
  });
  await compareAndPut(tx, "preferences", row, {
    ...row.data,
    rules: row.data.rules.map((rule) => (rule.id === ruleId ? updatedRule : rule)),
  });
  return attachment;
}

export async function updateRuleAttachment(
  tx: Transaction,
  actor: Actor,
  businessId: string,
  ruleId: string,
  attachmentId: string,
  body: UpdateRuleAttachmentBody
) {
  const row = await getRow(tx, actor, "preferences", businessId, true);
  const current = row.data.rules.find((rule) => rule.id === ruleId);
  if (!current) throw missing();
  const target = current.attachments.find((att) => att.id === attachmentId);
  if (!target) throw missing();
  const updatedAttachment = RuleAttachment.parse({
    ...target,
    ...(body.kind !== undefined && { kind: body.kind }),
    ...(body.caption !== undefined && { caption: body.caption.trim() || undefined }),
  });
  const updatedRule = StyleRule.parse({
    ...current,
    attachments: current.attachments.map((att) => (att.id === attachmentId ? updatedAttachment : att)),
  });
  await compareAndPut(
    tx,
    "preferences",
    row,
    {
      ...row.data,
      rules: row.data.rules.map((rule) => (rule.id === ruleId ? updatedRule : rule)),
    },
    body.expectedVersion
  );
  const record = await tx.get("rule_attachment", attachmentId, true);
  if (record && record.businessId === businessId) {
    await compareAndPut(tx, "rule_attachment", record, {
      ...record.data,
      kind: updatedAttachment.kind,
      caption: updatedAttachment.caption,
    });
  }
  return updatedAttachment;
}

export async function deleteRuleAttachment(
  tx: Transaction,
  actor: Actor,
  businessId: string,
  ruleId: string,
  attachmentId: string,
  expectedVersion?: number
) {
  const row = await getRow(tx, actor, "preferences", businessId, true);
  const current = row.data.rules.find((rule) => rule.id === ruleId);
  if (!current) throw missing();
  const target = current.attachments.find((att) => att.id === attachmentId);
  if (!target) throw missing();
  const updatedRule = StyleRule.parse({
    ...current,
    attachments: current.attachments.filter((att) => att.id !== attachmentId),
  });
  await compareAndPut(
    tx,
    "preferences",
    row,
    {
      ...row.data,
      rules: row.data.rules.map((rule) => (rule.id === ruleId ? updatedRule : rule)),
    },
    expectedVersion
  );
  const record = await tx.get("rule_attachment", attachmentId, true);
  if (record && record.businessId === businessId) {
    await compareAndPut(tx, "rule_attachment", record, {
      ...record.data,
      status: "deleted",
    });
  }
  return updatedRule;
}

async function currentReview(tx: Transaction, actor: Actor, contentId: string, revisionId: string) {
  const content = await getRow(tx, actor, "content", contentId, true);
  const revision = await tx.get("revision", revisionId, true);
  if (!revision || revision.businessId !== content.businessId || revision.data.contentId !== contentId) throw missing();
  if (content.data.currentRevisionId !== revisionId) {
    throw new ApiFailure(409, "stale_revision", "La revisión seleccionada ya no es la actual.");
  }
  return { content, revision };
}

export async function feedback(tx: Transaction, actor: Actor, contentId: string, body: Feedback) {
  const { content, revision } = await currentReview(tx, actor, contentId, body.revisionId);
  if (content.data.status !== "in_review" && content.data.status !== "changes_requested") {
    throw new ApiFailure(409, "not_in_review", "El contenido no está pendiente de revisión.");
  }
  if (revision.data.feedback) {
    if (revision.data.feedback !== body.feedback) throw new ApiFailure(409, "feedback_exists", "La revisión ya recibió una corrección.");
    const prefs = (await tx.get("preferences", content.businessId))?.data;
    const rule = prefs?.rules.find(({ id }) => revision.data.learnedRuleIds.includes(id));
    return { rule };
  }
  const now = await tx.now();
  const text = body.ruleText?.trim() || body.feedback.trim();
  const rule = body.learnRule && text.length >= 3 ? StyleRule.parse({
    id: newId("rule"), scope: "video", text: text.slice(0, 300), createdAt: now,
    source: { kind: "correction", contentId, revisionId: revision.id, feedback: body.feedback },
  }) : undefined;
  if (rule) {
    const prefs = await getRow(tx, actor, "preferences", content.businessId, true);
    await compareAndPut(tx, "preferences", prefs, { ...prefs.data, rules: [...prefs.data.rules, rule] });
  }
  await compareAndPut(tx, "revision", revision, Revision.parse({
    ...revision.data, feedback: body.feedback, learnedRuleIds: rule ? [...revision.data.learnedRuleIds, rule.id] : revision.data.learnedRuleIds,
  }));
  await compareAndPut(tx, "content", content, { ...content.data, status: "changes_requested", updatedAt: now });
  return { rule };
}

export function hasPassedQa(file: Deliverable) {
  const { qa } = file;
  return qa?.passed === true && (!qa.fileSha256 || qa.fileSha256 === file.sha256)
    && qa.checks.every((check) => check.passed || check.severity !== "blocker");
}

function assertReviewable(revision: Revision) {
  const { preview } = revision;
  if (!preview || preview.revisionId !== revision.id || preview.kind !== "preview"
    || !(preview.sizeBytes > 0) || (!preview.path && !preview.objectKey)) {
    throw new ApiFailure(409, "preview_required", "Genera la vista previa antes de aprobar la revisión.");
  }
  if (!hasPassedQa(preview)) throw new ApiFailure(409, "qa_failed", "La vista previa requiere controles de calidad aprobados.");
}

export async function approve(tx: Transaction, actor: Actor, contentId: string, revisionId: string) {
  const { content, revision } = await currentReview(tx, actor, contentId, revisionId);
  assertReviewable(revision.data);
  if (content.data.approvedRevisionId === revision.id && content.data.status !== "in_review") return content.data;
  if (content.data.status !== "in_review") {
    throw new ApiFailure(409, "not_in_review", "El contenido no está pendiente de revisión.");
  }
  const previewJobs = (await tx.list("job", [content.businessId])).filter(({ data }) =>
    data.type === "render_preview" && data.status === "review" && data.result?.revisionId === revision.id);
  for (const { id } of previewJobs) {
    const row = await tx.get("job", id, true);
    if (row?.data.status === "review") {
      await compareAndPut(tx, "job", row, { ...transition(row.data, "approved"), updatedAt: await tx.now() });
    }
  }
  return compareAndPut(tx, "content", content, ContentItem.parse({
    ...content.data, updatedAt: await tx.now(), status: "approved", approvedRevisionId: revision.id,
  }));
}

export async function renderFinal(tx: Transaction, actor: Actor, revisionId: string, input: Record<string, unknown> = {}) {
  const known = await getRow(tx, actor, "revision", revisionId);
  const { content, revision } = await currentReview(tx, actor, known.data.contentId, revisionId);
  if (content.data.approvedRevisionId !== revisionId || !["approved", "final_ready"].includes(content.data.status)) {
    throw new ApiFailure(409, "revision_not_approved", "Aprueba la revisión antes de solicitar el render final.");
  }
  assertReviewable(revision.data);
  if (!revision.data.editPlan) throw invalid("La revisión no tiene un plan de edición válido.");
  if (revision.data.final) {
    const finalId = revision.data.final.id;
    const completed = (await tx.list("job", [content.businessId])).find(({ data }) =>
      data.type === "render_final" && data.status === "completed" && data.result?.deliverableId === finalId);
    if (!completed) throw new ApiFailure(409, "final_exists", "La revisión ya tiene un entregable final.");
    return { jobId: completed.id, status: completed.data.status };
  }
  const render = {
    type: "render_final", businessId: content.businessId,
    input: { ...input, contentId: content.id, revisionId, plan: revision.data.editPlan },
    compute: "local", idempotencyKey: "render_final:" + content.businessId + ":" + hash(revisionId),
  } as const;
  let job = await enqueue(tx, render);
  while (job.status === "failed" && (!job.error?.retryable || job.attempts >= job.maxAttempts)) {
    // All requests retrying this terminal job converge on the same successor.
    job = await enqueue(tx, { ...render, idempotencyKey: render.idempotencyKey + ":" + job.id });
  }
  return { jobId: job.id, status: job.status };
}
