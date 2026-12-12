import { rename } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import {
  ImportVersionJobInput, ImportVersionJobResult, MAX_VERSION_UPLOAD_BYTES, keptAsUploaded, newId, uploadRefusal, versionStorageLimitIssue,
  type ImportedVersion, type Job, type UploadedFile,
} from "@mos/schemas";
import { ApiClientError, type createApiClient } from "@mos/sync";
import { uploadRender } from "./upload.ts";
import { JobSetupError } from "./worker-context.ts";

type Client = ReturnType<typeof createApiClient>;

/**
 * Turns what the media engine checked and made for an uploaded video into the result the API publishes: a blocked file
 * fails the job for good, the preview (and a converted final file) go to storage, and a final file kept as uploaded is
 * the object the browser already stored. Paths are relative to this device's workspace.
 */
export async function publishImport(client: Client, job: Job, input: {
  workspaceDir: string; outDir: string; imported: ImportedVersion; signal?: AbortSignal;
}): Promise<ImportVersionJobResult> {
  const { workspaceDir, outDir, imported, signal } = input;
  if (!imported.ok) throw new JobSetupError("upload_rejected", uploadRefusal(imported.blockers));
  const { source, maxFinalBytes = MAX_VERSION_UPLOAD_BYTES } = ImportVersionJobInput.parse(job.input);
  if ([imported.final, imported.preview].some(({ deliverable }) => deliverable.sizeBytes > maxFinalBytes)) {
    const issue = versionStorageLimitIssue(maxFinalBytes);
    throw new JobSetupError(issue.code, issue.message);
  }
  if (source.location !== "remote") throw new JobSetupError("invalid_job_input", "La tarea no identifica un vídeo subido válido.");
  const inWorkspace = (path: string) => {
    const rest = relative(workspaceDir, path);
    if (!rest || rest === ".." || rest.startsWith(".." + sep) || isAbsolute(rest)) {
      throw new JobSetupError("invalid_path", "El motor devolvió un archivo fuera del espacio de trabajo.");
    }
    return rest.split(sep).join("/");
  };
  const createdAt = new Date().toISOString();
  const file = ({ deliverable }: UploadedFile, id: string, path: string) => ({ ...deliverable, id, path: inWorkspace(path), createdAt });

  // Kept as uploaded: the downloaded copy becomes this attempt's final file, next to its preview.
  const kept = keptAsUploaded(imported);
  let finalPath = imported.final.outputPath;
  if (kept) {
    finalPath = join(outDir, "final.mp4");
    await rename(imported.final.outputPath, finalPath);
  }
  const upload = <D extends Parameters<typeof uploadRender>[1]["deliverable"]>(deliverable: D, posterPath?: string, maxBytes?: number) =>
    uploadRender(client, { businessId: job.businessId, workspaceDir, deliverable, posterPath, job, signal, maxBytes }).catch((error: unknown) => {
      if (error instanceof ApiClientError && error.status === 400) {
        throw new JobSetupError(error.code, error.message);
      }
      throw new JobSetupError("upload_failed", "No se pudo subir el vídeo procesado.", true);
    });
  const preview = await upload(file(imported.preview, newId("deliverable"), imported.preview.outputPath), inWorkspace(imported.posterPath));
  const final = !kept
    ? await upload(file(imported.final, newId("deliverable"), finalPath), undefined, MAX_VERSION_UPLOAD_BYTES)
    : { ...file(imported.final, source.objectKey.split("/")[2] ?? "", finalPath), objectKey: source.objectKey, location: "synced" as const };
  if (!preview.objectKey || !final.objectKey) {
    throw new JobSetupError("upload_failed", "El vídeo procesado supera el tamaño que admite el almacenamiento.");
  }
  return ImportVersionJobResult.parse({
    converted: imported.converted, remuxed: imported.remuxed, sourceCodec: imported.probe.videoCodec, warnings: imported.warnings, final, preview,
    posterPath: inWorkspace(imported.posterPath), storyboardPaths: imported.storyboardPaths.map(inWorkspace),
  });
}
