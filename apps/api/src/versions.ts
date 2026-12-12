import {
  EditPlan, Revision, StyleRule, chooseVersion, feedbackBlocker, isJobActive, isUploadedVersion, newId, settledContentStatus, versionUseBlocker,
  verifiedRender, withFeedback, type ContentItem, type FeedbackBody, type Job, type JobHandle, type VersionBlocker,
} from "@mos/schemas";
import type { z } from "zod";
import { hash, type Actor } from "./auth.ts";
import { digest } from "./digest.ts";
import { ApiFailure, missing } from "./errors.ts";
import { compareAndPut, getRow } from "./operations.ts";
import { enqueue } from "./queue.ts";
import type { Row, Transaction } from "./repo.ts";

/**
 * Versions of a content in the API. The rules come from @mos/schemas (versions.ts), shared with the local core;
 * this module reads and writes the rows they need.
 */

export function assertAllowed(blocker: VersionBlocker | undefined) {
  if (blocker) throw new ApiFailure(409, blocker.code, blocker.message);
}

export const staleVersion = () => new ApiFailure(409, "stale_revision", "La tarea corresponde a una versión que ya cambió.");

const handle = (job: Job): JobHandle => ({ jobId: job.id, status: job.status });

/** Digest of the plan an HQ render was asked for. A version reworked since then no longer matches. */
export const planDigest = (plan: EditPlan | undefined) => digest(plan ?? null);

/** Content and one of its versions, both locked. */
export async function contentVersion(tx: Transaction, actor: Actor, contentId: string, revisionId: string) {
  const content = await getRow(tx, actor, "content", contentId, true);
  const revision = await tx.get("revision", revisionId, true);
  if (!revision || revision.businessId !== content.businessId || revision.data.contentId !== contentId) throw missing();
  return { content, revision };
}

/** A preview render that is queued, running, or failed and waiting for its automatic retry. */
export function isActivePreview(job: Job) {
  return job.type === "render_preview" && isJobActive(job);
}

async function previewJobs(tx: Transaction, businessId: string, contentId: string, revisionId?: string) {
  return (await tx.list("job", [businessId])).filter(({ data }) => data.type === "render_preview"
    && data.input.contentId === contentId && (revisionId === undefined || data.input.revisionId === revisionId));
}

/** Processing of an uploaded video for this content (`import_version`): it holds the content until it ends. */
async function importJobs(tx: Transaction, businessId: string, contentId: string) {
  return (await tx.list("job", [businessId])).filter(({ data }) => data.type === "import_version" && data.input.contentId === contentId);
}

/** The running rework of this version, if any. */
export async function activeRework(tx: Transaction, businessId: string, contentId: string, revisionId: string) {
  return (await previewJobs(tx, businessId, contentId, revisionId))
    .find(({ data }) => data.input.mode === "replace" && isActivePreview(data))?.data;
}

/**
 * Leave `rendering` for the status the current version's preview supports, unless a preview render of
 * that version is still active. `finishing` is a job that is ending in this same transaction.
 */
export async function releaseRendering(tx: Transaction, content: Row<"content">, finishing?: string): Promise<ContentItem> {
  if (content.data.status !== "rendering") return content.data;
  const currentId = content.data.currentRevisionId;
  const holding = [
    ...currentId ? (await previewJobs(tx, content.businessId, content.id, currentId)).filter(({ data }) => isActivePreview(data)) : [],
    ...(await importJobs(tx, content.businessId, content.id)).filter(({ data }) => isJobActive(data)),
  ];
  if (holding.some(({ id }) => id !== finishing)) return content.data;
  const current = currentId ? await tx.get("revision", currentId) : undefined;
  return compareAndPut(tx, "content", content, {
    ...content.data, status: settledContentStatus(current?.data), updatedAt: await tx.now(),
  });
}

/**
 * Release contents whose preview render or uploaded video processing ended without passing through the API, for
 * example when the queue marks a job as failed after its last lease expired. Contents without any such API job are
 * left alone: a local workspace may be rendering them. An ended upload only counts when nothing changed the content
 * after it ended.
 */
export async function releaseEndedPreviews(tx: Transaction, businessId: string): Promise<Job[]> {
  const rendering = (await tx.list("content", [businessId])).filter(({ data }) => data.status === "rendering");
  if (!rendering.length) return [];
  const endedUploads: Job[] = [];
  const jobs = (await tx.list("job", [businessId])).filter(({ data }) => data.type === "render_preview" || data.type === "import_version");
  for (const { id, data } of rendering) {
    const own = jobs.filter((job) => job.data.input.contentId === id && (job.data.type === "render_preview"
      ? job.data.input.revisionId === data.currentRevisionId
      : isJobActive(job.data) || Date.parse(job.data.updatedAt) >= Date.parse(data.updatedAt)));
    if (!own.length || own.some((job) => isJobActive(job.data))) continue;
    const content = await tx.get("content", id, true);
    if (content) await releaseRendering(tx, content);
    endedUploads.push(...own.filter((job) => job.data.type === "import_version").map(({ data }) => data));
  }
  /** uploads that ended here, so their objects can be discarded once this transaction commits */
  return endedUploads;
}

/** A preview job, or the processing of an uploaded video, ended as failed in this transaction. */
export async function releaseFailedPreview(tx: Transaction, job: Job) {
  if ((job.type !== "render_preview" && job.type !== "import_version") || typeof job.input.contentId !== "string") return;
  const content = await tx.get("content", job.input.contentId, true);
  // An upload creates its version only when it succeeds, so it held the content whatever its current version is.
  if (content?.businessId === job.businessId && (job.type === "import_version" || content.data.currentRevisionId === job.input.revisionId)) {
    await releaseRendering(tx, content);
  }
}

type Feedback = z.output<typeof FeedbackBody>;

/** Feedback on the current version. It never changes the content; the same text again changes nothing. */
export async function recordFeedback(tx: Transaction, actor: Actor, contentId: string, body: Feedback) {
  const { content, revision } = await contentVersion(tx, actor, contentId, body.revisionId);
  assertAllowed(feedbackBlocker(content.data, revision.id));
  const text = (body.ruleText?.trim() || body.feedback.trim()).slice(0, 300);
  const learned = (await tx.get("preferences", content.businessId))?.data.rules.find((rule) =>
    revision.data.learnedRuleIds.includes(rule.id) && rule.source.kind === "correction" && rule.source.feedback === body.feedback);
  let rule = learned;
  if (!rule && body.learnRule && text.length >= 3) {
    rule = StyleRule.parse({
      id: newId("rule"), scope: "video", text, createdAt: await tx.now(),
      source: { kind: "correction", contentId, revisionId: revision.id, feedback: body.feedback },
    });
    const prefs = await getRow(tx, actor, "preferences", content.businessId, true);
    await compareAndPut(tx, "preferences", prefs, { ...prefs.data, rules: [...prefs.data.rules, rule] });
  }
  const next = withFeedback(revision.data, body.feedback, rule?.id);
  if (next.feedback !== revision.data.feedback || next.learnedRuleIds.length !== revision.data.learnedRuleIds.length) {
    await compareAndPut(tx, "revision", revision, Revision.parse(next));
  }
  return { rule };
}

const legacyVersion = () => new ApiFailure(409, "render_inputs_missing",
  "Esta versión es antigua y no conserva los datos con los que se generó. Crea otra versión para poder usarla en alta calidad.");

/**
 * Put a version in use. With a verified HQ file it happens now. Without one the version waits as pending,
 * `job` renders its HQ file, and the version in use does not change until that render succeeds.
 */
export async function useRevision(tx: Transaction, actor: Actor, contentId: string, revisionId: string) {
  const { content, revision } = await contentVersion(tx, actor, contentId, revisionId);
  const hasFinal = Boolean(verifiedRender(revision.data, "final"));
  // An uploaded version is used with its own file: it has no plan to render one from.
  if (!hasFinal && isUploadedVersion(revision.data)) {
    throw new ApiFailure(409, "upload_missing", "El vídeo subido de esta versión no superó sus controles. Súbelo otra vez.");
  }
  if (!hasFinal && !revision.data.editPlan) throw legacyVersion();
  assertAllowed(versionUseBlocker(content.data, revision.data));
  // Queue first: a choice without its job would wait forever, a job without its choice only stores a file.
  const job = hasFinal ? undefined : await queueFinalRender(tx, content, revision);
  const next = chooseVersion(content.data, revision.id, hasFinal);
  const unchanged = next.inUseRevisionId === content.data.inUseRevisionId && next.pendingUseRevisionId === content.data.pendingUseRevisionId;
  return {
    content: unchanged ? content.data : await compareAndPut(tx, "content", content, { ...next, updatedAt: await tx.now() }),
    job: job && handle(job),
  };
}

async function queueFinalRender(tx: Transaction, content: Row<"content">, revision: Row<"revision">) {
  const plan = EditPlan.parse(revision.data.editPlan);
  const planSha256 = planDigest(plan);
  const render = {
    type: "render_final", businessId: content.businessId, compute: "local",
    input: { contentId: content.id, revisionId: revision.id, plan, planSha256 },
    idempotencyKey: "render_final:" + content.businessId + ":" + hash(revision.id + ":" + planSha256),
  } as const;
  let job = await enqueue(tx, render);
  // A failed job that the queue will not retry, or a finished one whose file is gone, gets a successor.
  // Everyone asking again converges on the same one.
  while ((job.status === "failed" && !(job.error?.retryable && job.attempts < job.maxAttempts)) || job.status === "completed"
    || job.status === "cancelled") {
    job = await enqueue(tx, { ...render, idempotencyKey: render.idempotencyKey + ":" + job.id });
  }
  return job;
}
