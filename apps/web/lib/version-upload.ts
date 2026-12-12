import { uploadSizeBlocker, type UploadVersionResult } from "@mos/schemas";
import { api, ApiClientError } from "./api.ts";
import { demoTransfer, transferFile, type UploadSession } from "./intake-upload.ts";
import { isExpired } from "./signed-media.ts";

/**
 * A finished video uploaded from the browser as the next version of a content. The rules live in @mos/schemas
 * (version-upload.ts); the API repeats every check, this module only refuses early what the browser already knows.
 */

/** The API takes MP4 and MOV for a version. */
export const VERSION_ACCEPT = ".mp4,.mov";
const versionExtensions = VERSION_ACCEPT.split(",");
const UNSUPPORTED = "Sube un vídeo MP4 o MOV.";

/** Why this file cannot be uploaded as a version, before sending a byte. */
export function versionFileIssue(file: File): string | undefined {
  const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (!versionExtensions.includes(extension)) return UNSUPPORTED;
  if (!file.size) return "El archivo está vacío.";
  return uploadSizeBlocker(file.size)?.message;
}

/** After these answers the same ticket can no longer be confirmed: the next attempt starts a new upload. */
const restarts = (error: ApiClientError) => [404, 410, 415, 422].includes(error.status) || error.code === "upload_incomplete";

/**
 * Uploads `file` and confirms it. `session` keeps the ticket and the TUS offset of this page, so that trying again
 * after an interruption resumes instead of sending the file twice.
 */
export async function uploadVersionFile(contentId: string, file: File, session: UploadSession,
  progress: (value: number) => void, signal: AbortSignal): Promise<UploadVersionResult> {
  const issue = versionFileIssue(file);
  if (issue) throw new ApiClientError(422, "upload_rejected", issue);
  if (api.isMock) {
    await demoTransfer(progress, signal);
    progress(1);
    return api.demoVersionUpload(contentId, file);
  }
  const mime = file.type || "application/octet-stream";
  if (!session.ticket || (!session.uploaded && isExpired(session.ticket.expiresAt))) {
    session.ticket = await api.requestVersionUpload(contentId, { fileName: file.name, sizeBytes: file.size, mime });
    session.offsetUrl = undefined;
    session.uploaded = false;
  }
  await transferFile(file, session.ticket, mime, session, progress, signal, () => undefined);
  try {
    return await api.completeVersionUpload(contentId, session.ticket.objectKey);
  } catch (error) {
    if (error instanceof ApiClientError && restarts(error)) {
      Object.assign(session, { ticket: undefined, offsetUrl: undefined, uploaded: false });
    }
    throw error;
  }
}
