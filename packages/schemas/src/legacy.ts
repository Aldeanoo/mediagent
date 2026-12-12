/**
 * The only place that knows how records stored before "version in use" looked.
 * The schemas call these while parsing, so every reader of stored data gets the current shape.
 */
const renamed = (names: Record<string, string>) => (value: unknown) =>
  typeof value === "string" && Object.hasOwn(names, value) ? names[value] : value;

export const normalizeContentStatus = renamed({
  rejected: "draft",
  in_review: "ready",
  changes_requested: "ready",
  approved: "ready",
  final_ready: "ready",
  scheduled: "ready",
  published: "ready",
});

/** Workers that are not updated yet still report "review" when a preview is done. */
export const normalizeJobStatus = renamed({ review: "completed", approved: "completed" });

export const normalizeCampaignStatus = renamed({ in_review: "producing", approved: "producing" });

export function normalizeContent(value: unknown): unknown {
  if (!value || typeof value !== "object" || !("approvedRevisionId" in value)) return value;
  const { approvedRevisionId, ...content } = value as Record<string, unknown>;
  // A rejected piece was never published. Keeping its approval would put it back on the website.
  if (!approvedRevisionId || content.status === "rejected") return content;
  return { ...content, inUseRevisionId: content.inUseRevisionId ?? approvedRevisionId };
}
