import type { ContentItem, ContentStatus, Deliverable, Revision } from "./content.ts";
import type { RenderKind } from "./edit-plan.ts";

/**
 * Rules of the versions of a content, shared by the local core and the API.
 * Pure: callers read the records, check their own files or locks, and store the result.
 */
export type VersionErrorCode = "content_rendering" | "stale_revision" | "version_in_use" | "preview_required";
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

/** Why this version cannot be rendered again in place. */
export function reworkBlocker(content: ContentItem, revisionId: string): VersionBlocker | undefined {
  if (content.currentRevisionId !== revisionId) return stale;
  if (content.inUseRevisionId === revisionId || content.pendingUseRevisionId === revisionId) {
    return { code: "version_in_use", message: "Esta versión está en uso. Crea otra versión para cambiarla." };
  }
  return newVersionBlocker(content);
}

/** Why feedback cannot be recorded on this version. */
export function feedbackBlocker(content: ContentItem, revisionId: string): VersionBlocker | undefined {
  return content.currentRevisionId !== revisionId ? stale : newVersionBlocker(content);
}

/** Why this version cannot be chosen. It can while ANOTHER version renders, never while its own files may change. */
export function useBlocker(content: ContentItem, revision: Revision): VersionBlocker | undefined {
  if (content.status === "rendering" && content.currentRevisionId === revision.id) return rendering;
  if (!verifiedRender(revision, "preview") && !verifiedRender(revision, "final")) {
    return { code: "preview_required", message: "Esta versión no tiene una vista previa que haya superado los controles de calidad." };
  }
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
