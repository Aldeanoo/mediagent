import type { ContentStatus, JobStatus } from "@mos/schemas";
import { Badge } from "@/components/ui/badge";
import {
  CAMPAIGN_STATUS_LABELS,
  CONTENT_STATUS_LABELS,
  JOB_STATUS_LABELS,
} from "@/lib/utils";

export function ContentStatusBadge({ status }: { status: ContentStatus }) {
  const variant =
    status === "ready" ? "success" : status === "rendering" ? "warning" : "neutral";

  return <Badge variant={variant}>{CONTENT_STATUS_LABELS[status] ?? status}</Badge>;
}

export function JobStatusBadge({ status }: { status: JobStatus }) {
  const variant =
    status === "completed"
      ? "success"
      : status === "processing" || status === "analyzing"
        ? "warning"
        : status === "failed"
          ? "error"
          : "neutral";

  return <Badge variant={variant}>{JOB_STATUS_LABELS[status] ?? status}</Badge>;
}

export function CampaignStatusBadge({ status }: { status: string }) {
  const variant =
    status === "done" || status === "scheduled"
      ? "success"
      : status === "producing"
        ? "warning"
        : "neutral";

  return <Badge variant={variant}>{CAMPAIGN_STATUS_LABELS[status] ?? status}</Badge>;
}
