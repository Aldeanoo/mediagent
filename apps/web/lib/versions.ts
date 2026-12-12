import { verifiedRender, type ContentItem, type Job, type Revision } from "@mos/schemas";

/**
 * How the web reads the versions of a content. The rules themselves live in @mos/schemas (versions.ts);
 * this module only names what the screens show.
 */

/** Status of a version in search results, the same values the API search returns. */
export type RevisionSearchStatus = "in_use" | "pending_use" | "ready" | "draft";

export const REVISION_STATUS_LABELS: Record<RevisionSearchStatus, string> = {
  in_use: "En uso",
  pending_use: "Preparando alta calidad",
  ready: "Lista",
  draft: "Borrador",
};

export function revisionSearchStatus(content: ContentItem | undefined, revision: Revision): RevisionSearchStatus {
  if (content?.inUseRevisionId === revision.id) return "in_use";
  if (content?.pendingUseRevisionId === revision.id) return "pending_use";
  return verifiedRender(revision, "preview") ? "ready" : "draft";
}

const ACTIVE_STATUSES: readonly Job["status"][] = ["queued", "analyzing", "processing"];

/** A job that is queued, running, or failed and waiting for its automatic retry. */
export function isJobActive(job: Pick<Job, "status" | "attempts" | "maxAttempts" | "error">): boolean {
  return ACTIVE_STATUSES.includes(job.status)
    || (job.status === "failed" && job.error?.retryable === true && job.attempts < job.maxAttempts);
}

/** The latest HQ render asked for this version, if any. */
export function latestFinalJob(jobs: readonly Job[], revisionId: string): Job | undefined {
  return jobs
    .filter((job) => job.type === "render_final" && job.input.revisionId === revisionId)
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt) || b.updatedAt.localeCompare(a.updatedAt))[0];
}

/**
 * HQ state of the version waiting to be in use: "preparing" while its render may still finish,
 * "failed" when only the person can start it again.
 */
export function pendingUseState(content: ContentItem, jobs: readonly Job[]): "preparing" | "failed" | undefined {
  const revisionId = content.pendingUseRevisionId;
  if (!revisionId) return undefined;
  const job = latestFinalJob(jobs, revisionId);
  // A completed job means the content is about to show the new version in use.
  return job && !isJobActive(job) && (job.status === "failed" || job.status === "cancelled") ? "failed" : "preparing";
}
