import { isDeepStrictEqual } from "node:util";
import {
  EditPlan, Revision, newId, newVersionBlocker, planBase, renderStylePlan, reworkBlocker, styleEditing, type Job, type MediaAsset, type ReviseContentBody, type ReviseContentResult,
} from "@mos/schemas";
import type { Actor } from "./auth.ts";
import { ApiFailure, conflict, invalid, missing } from "./errors.ts";
import { compareAndPut, getRow } from "./operations.ts";
import { digest } from "./digest.ts";
import { enqueue } from "./queue.ts";
import { resolveStyle } from "./style-references.ts";
import type { Repo, Transaction } from "./repo.ts";
import { activeRework, assertAllowed } from "./versions.ts";

function previewKey(revisionId: string) {
  return `render_preview:correction:${revisionId}`;
}

const handle = (job: Job) => ({ jobId: job.id, status: job.status });

/** What makes two rework requests the same one: a double submit gets the running job back. */
const reworkRequest = (input: ReviseContentBody, feedback: string | undefined) =>
  digest({ editPlan: input.editPlan ?? null, feedback: input.editPlan ? null : feedback ?? null });

async function correctionContext(tx: Transaction, actor: Actor, contentId: string, input: ReviseContentBody, lock = false) {
  const content = await getRow(tx, actor, "content", contentId, lock);
  const base = await tx.get("revision", input.revisionId, lock);
  if (!base || base.businessId !== content.businessId || base.data.contentId !== contentId) throw missing();
  const currentId = content.data.currentRevisionId;
  const { feedback } = base.data;
  let { editPlan } = base.data;
  /** The version whose plan the new one starts from: the current one, or the latest generated one after an upload. */
  let planSourceId = base.id;
  const request = reworkRequest(input, feedback);
  if (input.mode === "replace") {
    const running = await activeRework(tx, content.businessId, contentId, base.id);
    if (running?.input.request === request) return { existing: { revision: base.data, job: handle(running) } };
    assertAllowed(reworkBlocker(content.data, base.data));
  } else if (currentId !== base.id) {
    const jobs = await tx.list("job", [content.businessId]);
    const job = jobs.find(({ data }) => data.idempotencyKey === previewKey(base.id) && data.input.revisionId === currentId);
    const current = job && typeof currentId === "string" && await tx.get("revision", currentId);
    if (job && current) return { existing: { revision: current.data, job: handle(job.data) } };
    throw new ApiFailure(409, "stale_revision", "La versión seleccionada ya no es la actual.");
  } else {
    assertAllowed(newVersionBlocker(content.data));
    // After an uploaded version the plan comes from the latest generated one; with none, only uploads remain.
    const revisions = (await tx.list("revision", [content.businessId])).map(({ data }) => data).filter((item) => item.contentId === contentId);
    const source = planBase(revisions, currentId);
    assertAllowed(source.blocker);
    editPlan = source.base?.editPlan;
    planSourceId = source.base?.id ?? base.id;
  }
  if (!editPlan || (!input.editPlan && !feedback?.trim())) {
    throw new ApiFailure(409, "correction_missing", "Describe los cambios de esta versión antes de preparar otra.");
  }

  const [campaign, preferences, inventory] = await Promise.all([
    tx.get("campaign", content.data.campaignId),
    tx.get("preferences", content.businessId),
    tx.list("asset", [content.businessId]),
  ]);
  const allowedIds = new Set([
    ...editPlan.clips.map(({ assetId }) => assetId),
    ...(campaign?.businessId === content.businessId ? campaign.data.sourceAssetIds : []),
  ]);
  const assets = inventory.map(({ data }) => data).filter(({ id, kind }) =>
    allowedIds.has(id) && (kind === "video" || kind === "live-photo-motion"));
  const rules = (preferences?.data.rules ?? []).filter(({ active, scope }) => active && ["video", "all"].includes(scope));
  const style = await resolveStyle(tx, actor, content.businessId, content.data);
  return { content, base, planSourceId, plan: editPlan, feedback: feedback ?? "", request, preferences, rules, assets, style };
}

type Context = Extract<Awaited<ReturnType<typeof correctionContext>>, { plan: EditPlan }>;
type PlannerAsset = Pick<MediaAsset, "id" | "fileName" | "analysis"> & { durationSec?: number };
export type RevisionPlanner = (context: {
  plan: EditPlan;
  feedback: string;
  rules: Array<{ id: string; text: string }>;
  assets: PlannerAsset[];
}, signal?: AbortSignal) => Promise<EditPlan>;

function editData(plan: EditPlan) {
  const { title: _title, rulesApplied: _rules, clips, ...rest } = plan;
  return { ...rest, clips: clips.map(({ note: _note, ...clip }) => clip) };
}

function validatePlan(plan: EditPlan, previous: Context) {
  const assets = new Map(previous.assets.map((asset) => [asset.id, asset]));
  for (const clip of plan.clips) {
    const asset = assets.get(clip.assetId);
    if (!asset || (asset.probe.durationSec !== undefined && clip.end > asset.probe.durationSec + 0.001)) {
      throw invalid("Hay cortes que usan recursos fuera de la campaña o que superan la duración del original.");
    }
    if (typeof clip.crop !== "string" && (clip.crop.x + clip.crop.w > 1 || clip.crop.y + clip.crop.h > 1)) {
      throw invalid("Un recorte sale del fotograma original.");
    }
  }
  const expectedRules = previous.rules.map(({ id }) => id).sort();
  if (!isDeepStrictEqual([...new Set(plan.rulesApplied)].sort(), expectedRules)) {
    throw invalid("El plan debe usar las reglas activas de vídeo del negocio.");
  }
  if (plan.music && (plan.music.source !== previous.plan.music?.source || plan.music.trackRef !== previous.plan.music?.trackRef)) {
    throw invalid("La corrección debe conservar la pista autorizada o dejar el vídeo sin música.");
  }
  if (previous.plan.requireNarrationContinuity && !plan.requireNarrationContinuity) {
    throw invalid("La corrección debe conservar el control de continuidad de la narración.");
  }
  if (isDeepStrictEqual(editData(plan), editData(previous.plan))) {
    throw invalid("El plan repite el montaje anterior. Aplica la corrección antes de generar la revisión.");
  }
}

/**
 * mode "new" creates version n+1 from the current one and renders its preview.
 * mode "replace" reworks the current version: the plan travels in the job and replaces the version's plan,
 * preview and images only when the render succeeds and passes QA (see publishRender).
 */
export async function reviseContent(repo: Repo, actor: Actor, contentId: string, input: ReviseContentBody, options: {
  planner?: RevisionPlanner; signal?: AbortSignal;
} = {}): Promise<ReviseContentResult> {
  if (actor.kind !== "user") throw new ApiFailure(403, "user_required", "La revisión requiere una cuenta de usuario.");
  const previous = await repo.run((tx) => correctionContext(tx, actor, contentId, input));
  if (previous.existing) return previous.existing;

  let plan = input.editPlan;
  if (!plan) {
    if (!options.planner) throw new ApiFailure(503, "planner_unavailable", "El asistente de edición no está configurado. Puedes indicar un plan de edición manual.");
    plan = await options.planner({
      plan: { ...previous.plan, style: undefined, styleGrade: undefined },
      feedback: previous.feedback,
      rules: previous.rules.map(({ id, text }) => ({ id, text })),
      assets: previous.assets.map(({ id, fileName, analysis, probe }) => ({ id, fileName, analysis, durationSec: probe.durationSec })),
    }, options.signal);
  }
  const parsedPlan = EditPlan.parse(plan);
  const { style: _style, styleGrade: _grade, ...unstyled } = parsedPlan;
  options.signal?.throwIfAborted();

  return repo.run(async (tx) => {
    const current = await correctionContext(tx, actor, contentId, input, true);
    if (current.existing) return current.existing;
    if (current.base.version !== previous.base.version || current.content.version !== previous.content.version
      || current.preferences?.version !== previous.preferences?.version) throw conflict(current.content.data);
    if (!isDeepStrictEqual(current.style, previous.style)) throw conflict(current.content.data);
    const prefs = current.preferences?.data;
    const candidate = current.style && prefs
      ? renderStylePlan(parsedPlan, styleEditing(prefs.editing, current.style, prefs.rules), current.style, prefs.rules)
      : unstyled;
    validatePlan(candidate, current);
    const now = await tx.now();
    const { businessId } = current.content;
    if (input.mode === "replace") {
      const { base } = current;
      await compareAndPut(tx, "content", current.content, { ...current.content.data, status: "rendering", updatedAt: now });
      const job = await enqueue(tx, {
        businessId, compute: "local", type: "render_preview",
        idempotencyKey: `render_preview:rework:${base.id}:${newId("job")}`,
        input: {
          contentId, revisionId: base.id, mode: "replace", plan: candidate, replacesPreviewId: base.data.preview?.id, request: current.request,
        },
      });
      return { revision: base.data, job: handle(job) };
    }
    const revision = Revision.parse({
      id: newId("revision"), contentId, number: current.base.data.number + 1, editPlan: candidate, createdAt: now,
    });
    if (!await tx.put("revision", revision.id, businessId, revision, null)) throw conflict(null);
    await compareAndPut(tx, "content", current.content, {
      ...current.content.data, currentRevisionId: revision.id, status: "rendering", updatedAt: now,
    });
    const job = await enqueue(tx, {
      businessId, compute: "local", type: "render_preview",
      idempotencyKey: previewKey(current.base.id),
      input: { contentId, revisionId: revision.id, basedOnRevisionId: current.planSourceId, plan: candidate, mode: "new" },
    });
    return { revision, job: handle(job) };
  });
}
