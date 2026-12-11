import type { ContentStatus, JobStatus } from "@mos/schemas";
import { Badge } from "./badge.tsx";
import {
  CAMPAIGN_STATUS_LABELS,
  CONTENT_STATUS_LABELS,
  JOB_STATUS_LABELS,
} from "@/lib/utils";

export function ContentStatusBadge({ status }: { status: ContentStatus }) {
  const variant =
    status === "approved" || status === "final_ready" || status === "published"
      ? "ok"
      : status === "in_review" || status === "changes_requested" || status === "rendering"
        ? "warn"
        : status === "rejected"
          ? "error"
          : "neutral";

  return <Badge variant={variant}>{CONTENT_STATUS_LABELS[status] ?? status}</Badge>;
}

export function JobStatusBadge({ status }: { status: JobStatus }) {
  const variant =
    status === "completed" || status === "approved"
      ? "ok"
      : status === "review" || status === "processing" || status === "analyzing"
        ? "warn"
        : status === "failed"
          ? "error"
          : "neutral";

  return <Badge variant={variant}>{JOB_STATUS_LABELS[status] ?? status}</Badge>;
}

export function CampaignStatusBadge({ status }: { status: string }) {
  const variant =
    status === "approved" || status === "done" || status === "scheduled"
      ? "ok"
      : status === "in_review" || status === "producing"
        ? "warn"
        : "neutral";

  return <Badge variant={variant}>{CAMPAIGN_STATUS_LABELS[status] ?? status}</Badge>;
}
