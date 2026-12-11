"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { ContentDetail } from "@/components/studio/content-detail";

function ContentDetailPageInner() {
  const params = useParams<{ contentId: string }>();
  const searchParams = useSearchParams();
  const initialRev = searchParams.get("rev") ?? undefined;
  const { activeBundle, jobs, refreshAll, refreshLive } = useWorkspace();

  const contentId = params.contentId;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/app/studio"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
          Volver a Content Studio
        </Link>
      </div>

      <ContentDetail
        contentId={contentId}
        rules={activeBundle?.preferences.rules ?? []}
        jobs={jobs}
        initialRevisionId={initialRev}
        onDataChanged={() => {
          void refreshAll();
          void refreshLive();
        }}
      />
    </div>
  );
}

export default function ContentDetailPage() {
  return (
    <React.Suspense fallback={<div className="h-96 rounded-xl bg-muted" />}>
      <ContentDetailPageInner />
    </React.Suspense>
  );
}
