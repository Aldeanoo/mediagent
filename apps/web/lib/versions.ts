import { verifiedRender, type ContentItem, type Revision } from "@mos/schemas";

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
