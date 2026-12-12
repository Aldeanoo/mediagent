import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, mkdir, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import {
  ImportVersionJobInput, checkUploadedVideo, keptAsUploaded, newId, newVersionBlocker, uploadRefusal, uploadSizeBlocker, uploadedStyleQa,
  type ContentItem, type Deliverable, type Job, type MediaEngine, type Revision, type UploadedFile, type UploadIssue,
} from "@mos/schemas";
import { hashFile } from "@mos/media-engine";
import { Workspace, WorkspaceError, exists, nowIso, writeJson } from "@mos/workspace";
import { getEngine } from "./engine.ts";
import { validateLocalSource } from "./local-source.ts";
import { releaseRendering, withReviewLock } from "./ops.ts";

const rel = (ws: Workspace, abs: string) => relative(ws.dir, abs).split("\\").join("/");
const jobError = (code: string, message: string) => Object.assign(new Error(message), { code });

/** Codes of an upload that fails the same way when it runs again. */
export const UPLOAD_FINAL_ERRORS = ["upload_rejected", "source_changed", "source_not_authorized", "remote_source", "invalid_job_input"];

/** Queued or running processing of an uploaded video for this content. */
export async function activeUploadJob(ws: Workspace, contentId: string): Promise<Job | undefined> {
  return (await ws.jobs()).findLast((job) => job.type === "import_version" && job.input.contentId === contentId &&
    ["queued", "analyzing", "processing"].includes(job.status));
}

function refuse(blockers: readonly UploadIssue[]): never {
  throw new WorkspaceError("upload_rejected", uploadRefusal(blockers), { blockers });
}

/** A local file the workspace may read: a regular file inside an authorized source folder. */
async function authorizedFile(ws: Workspace, path: string) {
  const source = await validateLocalSource(path, "file");
  if (!(await ws.isAuthorizedSourcePath(source))) {
    throw new WorkspaceError("invalid", "El vídeo está fuera de las carpetas autorizadas. Autoriza su carpeta con add_source_folder.");
  }
  return source;
}

/**
 * Upload a finished video as the next version of a content. The file is probed first, so a horizontal, video-less,
 * unreadable, small or too large file is refused before anything changes. Otherwise the content is `rendering` and
 * `job` (type `import_version`) copies, checks and prepares it; the version appears when the job succeeds.
 */
export async function uploadVersion(
  ws: Workspace, contentId: string, path: string, options: { engine?: MediaEngine } = {},
): Promise<{ job: Job; warnings: UploadIssue[] }> {
  const source = await authorizedFile(ws, path);
  await ws.content(contentId);
  const tooLarge = uploadSizeBlocker((await stat(source)).size);
  if (tooLarge) refuse([tooLarge]);
  const engine = options.engine ?? await getEngine();
  const probed = await engine.probe(source);
  const tooLargeNow = uploadSizeBlocker(probed.sizeBytes);
  if (tooLargeNow) refuse([tooLargeNow]);
  const facts = probed.kind === "other" ? undefined
    : probed.kind === "video" || probed.kind === "live-photo-motion" ? probed.probe : { ...probed.probe, videoCodec: undefined };
  const { blockers, warnings } = checkUploadedVideo(facts);
  if (blockers.length) refuse(blockers);
  return withReviewLock(ws, contentId, async () => {
    const content = await ws.content(contentId);
    const running = await activeUploadJob(ws, contentId);
    if (running?.input.sha256 === probed.sha256) return { job: running, warnings };
    const blocker = newVersionBlocker(content);
    if (blocker) throw new WorkspaceError(blocker.code, blocker.message);
    const input: ImportVersionJobInput = {
      contentId, source: { location: "local", path: source }, fileName: basename(source), sizeBytes: probed.sizeBytes, sha256: probed.sha256,
    };
    await ws.setContentStatus(contentId, "rendering");
    try {
      const { job } = await ws.createJob({
        type: "import_version", input, idempotencyKey: `import_version:${contentId}:${probed.sha256}:${randomUUID()}`,
      });
      return { job, warnings };
    } catch (error) {
      await releaseRendering(ws, contentId);
      throw error;
    }
  });
}

const resultOf = (revision: Revision) => ({
  revisionId: revision.id, number: revision.number, converted: revision.upload?.converted, remuxed: revision.upload?.remuxed,
  warnings: revision.upload?.warnings.map(({ code }) => code), finalPath: revision.final?.path, previewPath: revision.preview?.path,
});

/** Handler of `import_version` on this device. The version is created only when every file passed its checks. */
export async function runImportVersion(
  ws: Workspace, job: Job, progress: (p: number, label?: string) => void, engine?: MediaEngine,
): Promise<Record<string, unknown>> {
  const parsed = ImportVersionJobInput.safeParse(job.input);
  if (!parsed.success) throw jobError("invalid_job_input", "La tarea no identifica un vídeo subido válido.");
  const input = parsed.data;
  const { contentId } = input;
  if (input.source.location !== "local") throw jobError("remote_source", "Este equipo solo procesa vídeos de sus carpetas locales.");
  const { done, content } = await withReviewLock(ws, contentId, async (): Promise<{ done?: Revision; content: ContentItem }> => {
    // Interrupted after the version was created: finish without doing it again.
    const done = (await ws.revisions(contentId)).find((revision) => revision.upload?.jobId === job.id);
    if (done) await releaseRendering(ws, contentId);
    else if ((await ws.content(contentId)).status !== "rendering") await ws.setContentStatus(contentId, "rendering");
    return { done, content: await ws.content(contentId) };
  });
  if (done) return resultOf(done);

  // Short folder: FFmpeg must open the paths below it.
  const stage = join(ws.contentDir(content.campaignId, content.id), "uploads", job.id.slice(-8));
  await rm(stage, { recursive: true, force: true });
  await mkdir(stage, { recursive: true });
  try {
    progress(0, "Copiando el vídeo");
    const source = await authorizedFile(ws, input.source.path).catch((error: Error) => {
      throw jobError("source_not_authorized", error.message);
    });
    const copy = join(stage, "source.mp4");
    await copyFile(source, copy, constants.COPYFILE_EXCL);
    if (await hashFile(copy) !== input.sha256) throw jobError("source_changed", "El vídeo cambió desde que se eligió. Súbelo otra vez.");
    const result = await (engine ?? await getEngine()).importVersion(copy, stage, {
      onProgress: (value, label) => progress(0.05 + value * 0.9, label ?? "Procesando vídeo"),
    });
    if (!result.ok) refuse(result.blockers);
    const finalPath = join(stage, "final.mp4");
    if (keptAsUploaded(result)) await rename(copy, finalPath);
    else await rm(copy, { force: true });
    const revision = await withReviewLock(ws, contentId, async () => (await ws.createRevision(contentId, async (dir, revisionId) => {
      // A folder without revision.json is the leftover of an interrupted upload.
      if (await exists(dir)) await rm(dir, { recursive: true, force: true });
      await mkdir(dirname(dir), { recursive: true });
      await rename(stage, dir);
      const at = (path: string) => rel(ws, join(dir, relative(stage, path)));
      const selection = await ws.content(contentId);
      const file = ({ deliverable }: UploadedFile, path: string): Deliverable => ({
        ...deliverable, qa: uploadedStyleQa(deliverable.qa, selection), id: newId("deliverable"), revisionId, path: at(path), createdAt: nowIso(),
      });
      const data = {
        origin: "upload" as const,
        upload: {
          fileName: input.fileName, sizeBytes: input.sizeBytes, sha256: input.sha256, converted: result.converted,
          remuxed: result.remuxed, sourceCodec: result.probe.videoCodec, warnings: result.warnings, jobId: job.id,
        },
        final: file(result.final, finalPath),
        preview: file(result.preview, result.preview.outputPath),
        posterPath: at(result.posterPath),
        storyboardPaths: result.storyboardPaths.slice(0, 10).map(at),
      };
      await writeJson(join(dir, "upload.json"), { ...data, commands: result.commands });
      return data;
    })).revision);
    return resultOf(revision);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
