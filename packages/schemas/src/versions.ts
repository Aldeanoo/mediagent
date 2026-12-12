import type { Calendar, ContentItem, ContentStatus, Deliverable, Revision } from "./content.ts";
import type { RenderKind } from "./edit-plan.ts";
import type { Job } from "./jobs.ts";

/**
 * Rules of the versions of a content, shared by the local core and the API.
 * Pure: callers read the records, check their own files or locks, and store the result.
 */
export type VersionErrorCode =
  | "content_rendering" | "stale_revision" | "version_in_use" | "preview_required" | "final_exists"
  | "uploaded_version" | "no_generated_version";
export interface VersionBlocker { code: VersionErrorCode; message: string }

const rendering: VersionBlocker = {
  code: "content_rendering", message: "La versión actual se está generando. Espera a que termine.",
};
const stale: VersionBlocker = { code: "stale_revision", message: "La versión seleccionada ya no es la actual." };

/** The preview or HQ file of a version, only when its QA passed for that same file. */
export function verifiedRender(revision: Revision | undefined, kind: RenderKind): Deliverable | undefined {
  const file = revision?.[kind];
  if (!file || file.kind !== kind || file.revisionId !== revision.id || !(file.sizeBytes > 0) || (!file.path && !file.objectKey)) return;
  const { qa } = file;
  return qa?.passed && (!qa.fileSha256 || qa.fileSha256 === file.sha256)
    && qa.checks.every((check) => check.passed || check.severity !== "blocker") ? file : undefined;
}

/** Status of a content whose current version is not being rendered. */
export function settledContentStatus(current: Revision | undefined): Exclude<ContentStatus, "rendering"> {
  return verifiedRender(current, "preview") ? "ready" : "draft";
}

/** Why another version cannot be created now. */
export function newVersionBlocker(content: ContentItem): VersionBlocker | undefined {
  return content.status === "rendering" ? rendering : undefined;
}

/** A version made from an uploaded video: it has no plan, so it is never rendered again. */
export function isUploadedVersion(revision: Pick<Revision, "origin"> | undefined): boolean {
  return revision?.origin === "upload";
}

/** Why this version cannot be rendered again in place. */
export function reworkBlocker(content: ContentItem, revision: Pick<Revision, "id" | "origin">): VersionBlocker | undefined {
  const revisionId = revision.id;
  if (content.currentRevisionId !== revisionId) return stale;
  if (content.inUseRevisionId === revisionId || content.pendingUseRevisionId === revisionId) {
    return { code: "version_in_use", message: "Esta versión está en uso. Crea otra versión para cambiarla." };
  }
  if (isUploadedVersion(revision)) {
    return { code: "uploaded_version", message: "Esta versión es un vídeo subido y no se puede editar. Crea otra versión o sube otro vídeo." };
  }
  return newVersionBlocker(content);
}

/**
 * The version whose plan another version starts from: the current one, or the latest generated one when the current
 * version was uploaded. Without any generated version only another upload is possible (`no_generated_version`).
 * Without a current version there is no base and no blocker: the first version brings its own plan.
 */
export function planBase<R extends Pick<Revision, "id" | "number" | "origin">>(
  revisions: readonly R[], currentRevisionId: string | undefined,
): { base?: R; blocker?: VersionBlocker } {
  const current = revisions.find(({ id }) => id === currentRevisionId);
  if (!current) return {};
  if (!isUploadedVersion(current)) return { base: current };
  const base = revisions.filter((revision) => !isUploadedVersion(revision)).toSorted((a, b) => b.number - a.number)[0];
  return base ? { base } : {
    blocker: { code: "no_generated_version", message: "Este contenido solo tiene vídeos subidos. Sube otro vídeo para crear otra versión." },
  };
}

/** Why feedback cannot be recorded on this version. */
export function feedbackBlocker(content: ContentItem, revisionId: string): VersionBlocker | undefined {
  return content.currentRevisionId !== revisionId ? stale : newVersionBlocker(content);
}

/** Why this version cannot be in use or waiting to be: it needs a preview or HQ file that passed QA. */
export function checkedFileBlocker(revision: Revision): VersionBlocker | undefined {
  if (!verifiedRender(revision, "preview") && !verifiedRender(revision, "final")) {
    return { code: "preview_required", message: "Esta versión no tiene una vista previa que haya superado los controles de calidad." };
  }
}

/** Why this version cannot be chosen. It can while ANOTHER version renders, never while its own files may change. */
export function versionUseBlocker(content: ContentItem, revision: Revision): VersionBlocker | undefined {
  if (content.status === "rendering" && content.currentRevisionId === revision.id) return rendering;
  return checkedFileBlocker(revision);
}

/**
 * Why a finished render can no longer land on its version. A preview only lands on the current version while it is
 * neither in use nor pending (a rework also on the preview it replaces). An HQ file lands on the version it was chosen
 * from, whichever is current, when that version still has the plan it was asked for (`samePlan`) and no HQ file yet.
 */
export function renderTargetBlocker(
  kind: RenderKind, input: { mode?: unknown; replacesPreviewId?: unknown }, content: ContentItem, revision: Revision, samePlan: boolean,
): VersionBlocker | undefined {
  const { id } = revision;
  const changed = kind === "preview"
    ? content.currentRevisionId !== id || content.inUseRevisionId === id || content.pendingUseRevisionId === id
      || (input.mode === "replace" && revision.preview?.id !== input.replacesPreviewId)
    : !samePlan;
  if (changed) return { code: "stale_revision", message: "La tarea corresponde a una versión que ya cambió." };
  if (kind === "final" && verifiedRender(revision, "final")) {
    return { code: "final_exists", message: "La revisión ya tiene un entregable final." };
  }
}

/** Why a calendar entry cannot be saved for this content: a confirmed date needs a version in use. */
export function calendarEntryBlocker(
  entry: Pick<Calendar["entries"][number], "status">, content: Pick<ContentItem, "title" | "inUseRevisionId">,
): string | undefined {
  if (entry.status === "confirmed" && !content.inUseRevisionId) {
    return `Elige una versión en uso de «${content.title}» antes de confirmar su fecha.`;
  }
}

const ACTIVE_JOB_STATUSES: readonly Job["status"][] = ["queued", "analyzing", "processing"];

/** A job that is queued, running, or failed and waiting for its automatic retry. */
export function isJobActive(job: Pick<Job, "status" | "attempts" | "maxAttempts" | "error">): boolean {
  return ACTIVE_JOB_STATUSES.includes(job.status)
    || (job.status === "failed" && job.error?.retryable === true && job.attempts < job.maxAttempts);
}

/** The latest HQ render asked for this version, if any. */
export function latestFinalJob<J extends Pick<Job, "type" | "input" | "createdAt" | "updatedAt">>(jobs: readonly J[], revisionId: string): J | undefined {
  return jobs
    .filter((job) => job.type === "render_final" && job.input.revisionId === revisionId)
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt) || b.updatedAt.localeCompare(a.updatedAt))[0];
}

/** HQ state of a version waiting to be in use. */
export type PendingUseState = "preparing" | "failed";

/**
 * HQ state of the version waiting to be in use: "preparing" while its render may still finish,
 * "failed" when only the person can start it again, also when no render of it is known (lost or never synced).
 */
export function pendingUseState(content: Pick<ContentItem, "pendingUseRevisionId">, jobs: readonly Job[]): PendingUseState | undefined {
  const revisionId = content.pendingUseRevisionId;
  if (!revisionId) return undefined;
  const job = latestFinalJob(jobs, revisionId);
  if (!job) return "failed";
  // A completed job means the content is about to show the new version in use.
  return !isJobActive(job) && (job.status === "failed" || job.status === "cancelled") ? "failed" : "preparing";
}

/** The person chose a version. Without an HQ file it waits as pending, and the version in use stays in use. */
export function chooseVersion(content: ContentItem, revisionId: string, hasFinal: boolean): ContentItem {
  return hasFinal
    ? { ...content, inUseRevisionId: revisionId, pendingUseRevisionId: undefined }
    : { ...content, pendingUseRevisionId: revisionId };
}

/** An HQ render was stored. It only changes the version in use when the person still waits for that version. */
export function settleFinalRender(content: ContentItem, revisionId: string): ContentItem {
  return content.pendingUseRevisionId === revisionId ? chooseVersion(content, revisionId, true) : content;
}

/** Keeps the latest text in `feedback` and the replaced one in `previousFeedback`. Repeating the same text changes nothing. */
export function withFeedback(revision: Revision, feedback: string, ruleId?: string): Revision {
  const replaced = revision.feedback && revision.feedback !== feedback ? [revision.feedback] : [];
  const learnedRuleIds = ruleId && !revision.learnedRuleIds.includes(ruleId) ? [...revision.learnedRuleIds, ruleId] : revision.learnedRuleIds;
  return { ...revision, feedback, previousFeedback: [...revision.previousFeedback, ...replaced], learnedRuleIds };
}
