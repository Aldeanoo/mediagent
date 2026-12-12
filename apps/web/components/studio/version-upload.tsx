"use client";

import * as React from "react";
import { AlertTriangle, Info } from "lucide-react";
import { isInformativeNotice, uploadNotices, type RevisionUpload, type UploadIssue, type UploadVersionResult } from "@mos/schemas";
import { Progress } from "@/components/ui/progress";
import type { UploadSession } from "@/lib/intake-upload";
import { cn, formatBytes } from "@/lib/utils";
import { uploadVersionFile, VERSION_ACCEPT, versionFileIssue } from "@/lib/version-upload";

type UploadState =
  | { phase: "idle"; error?: string }
  | { phase: "uploading"; fileName: string; sizeBytes: number; progress: number };

const fileKey = (file: File) => JSON.stringify([file.name, file.size, file.lastModified]);

/**
 * Upload of a finished video as the next version of a content. The file is checked in the browser first (format and
 * size); the API checks it again and refuses it with the same messages. `onUploaded` receives the processing job.
 */
export function useVersionUpload(contentId: string, onUploaded: (result: UploadVersionResult) => void | Promise<void>) {
  const [state, setState] = React.useState<UploadState>({ phase: "idle" });
  const input = React.useRef<HTMLInputElement>(null);
  const controller = React.useRef<AbortController | null>(null);
  /** The ticket and offset of the last file, so choosing it again after an interruption resumes it. */
  const session = React.useRef<{ key: string; value: UploadSession } | null>(null);
  React.useEffect(() => () => controller.current?.abort(), []);

  async function upload(file: File) {
    if (controller.current) return;
    const issue = versionFileIssue(file);
    if (issue) {
      setState({ phase: "idle", error: issue });
      return;
    }
    const key = fileKey(file);
    if (session.current?.key !== key) session.current = { key, value: {} };
    const active = new AbortController();
    controller.current = active;
    setState({ phase: "uploading", fileName: file.name, sizeBytes: file.size, progress: 0 });
    try {
      const result = await uploadVersionFile(contentId, file, session.current.value,
        (progress) => setState((current) => current.phase === "uploading" ? { ...current, progress } : current), active.signal);
      session.current = null;
      if (active.signal.aborted) return;
      await onUploaded(result);
      setState({ phase: "idle" });
    } catch (reason) {
      if (active.signal.aborted) {
        setState({ phase: "idle", error: "Subida cancelada. Vuelve a elegir el vídeo para continuar." });
        return;
      }
      setState({ phase: "idle", error: reason instanceof Error ? reason.message : "No se pudo subir el vídeo." });
    } finally {
      controller.current = null;
    }
  }

  const element = (
    <input
      hidden
      ref={input}
      type="file"
      aria-label="Vídeo para la nueva versión"
      accept={VERSION_ACCEPT}
      onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void upload(file);
      }}
    />
  );

  return {
    state,
    input: element,
    pick: () => input.current?.click(),
    cancel: () => controller.current?.abort(),
    clearError: () => setState((current) => current.phase === "idle" ? { phase: "idle" } : current),
  };
}

/** Progress of the upload in flight. */
export function VersionUploadProgress({ fileName, sizeBytes, progress }: { fileName: string; sizeBytes: number; progress: number }) {
  const percent = Math.round(progress * 100);
  return (
    <div role="status" className="flex flex-col gap-2 rounded-lg border border-border bg-secondary/35 p-3 text-xs">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 break-all font-medium text-foreground">{fileName}</span>
        <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
          {formatBytes(sizeBytes)} · {percent} %
        </span>
      </div>
      <Progress value={percent} aria-label={`Progreso de ${fileName}`} className="h-1.5" />
    </div>
  );
}

/** Warnings of an uploaded video and how it was published (conversion, repackaging), the latter as information. */
export function UploadNoticeList({ notices, className }: { notices: readonly UploadIssue[]; className?: string }) {
  if (!notices.length) return null;
  return (
    <ul className={cn("flex flex-col gap-1.5", className)}>
      {notices.map((notice) => {
        const informative = isInformativeNotice(notice);
        const Icon = informative ? Info : AlertTriangle;
        return (
          <li
            key={notice.code + notice.message}
            data-notice={informative ? "info" : "warning"}
            className="flex items-start gap-2 text-xs leading-relaxed text-foreground"
          >
            <Icon aria-hidden="true" className={cn("mt-0.5 size-3.5 shrink-0", informative ? "text-primary" : "text-warning-foreground")} />
            <span>{notice.message}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** What the person sees on a version made from an uploaded video. */
export function UploadedVersionSummary({ upload }: { upload: RevisionUpload | undefined }) {
  const notices = uploadNotices(upload);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-secondary/35 px-3.5 py-2.5 text-xs">
      <p className="text-muted-foreground">
        Vídeo subido{upload ? <> · <span className="break-all font-medium text-foreground">{upload.fileName}</span></> : null}. No tiene plan de edición: para cambiarlo, crea otra versión o sube otro vídeo.
      </p>
      <UploadNoticeList notices={notices} />
    </div>
  );
}
