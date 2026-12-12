import { createHash } from "node:crypto";
import {
  Deliverable, MAX_UPLOAD_BYTES, RenderJobInput, Revision, settleFinalRender, verifiedRender,
  type ContentItem, type Job, type RenderKind,
} from "@mos/schemas";
import { objectKey, StorageUnavailable, type ObjectStorage } from "@mos/storage";
import { z } from "zod";
import type { Actor } from "./auth.ts";
import { ApiFailure, conflict, invalid } from "./errors.ts";
import { compareAndPut, getRow } from "./operations.ts";
import type { Transaction } from "./repo.ts";
import { planDigest, releaseRendering, staleVersion } from "./versions.ts";

const RenderOutput = z.object({
  deliverable: Deliverable,
  posterPath: z.string().optional(),
  storyboardPaths: z.array(z.string()).max(10).optional(),
});

export const renderAttemptFile = (job: Pick<Job, "id" | "attempts">, file: string) => job.id + "-" + job.attempts + "-" + file;

export async function assertRenderObject(
  storage: Pick<ObjectStorage, "objectSize" | "readObject"> | undefined, businessId: string, file: Deliverable, expectedName: string,
) {
  if (!file.objectKey) return;
  if (file.objectKey !== objectKey(businessId, "deliverable", file.id, expectedName) || file.sizeBytes > MAX_UPLOAD_BYTES) {
    throw invalid("La clave del vídeo no corresponde al entregable.");
  }
  if (!storage) throw new StorageUnavailable("Configura Supabase Storage para verificar el vídeo.");
  const mismatch = () => invalid("El vídeo remoto no coincide con los metadatos del render.");
  if (await storage.objectSize(businessId, "deliverable", file.id, expectedName) !== file.sizeBytes) throw mismatch();
  const stream = await storage.readObject(businessId, "deliverable", file.id, expectedName);
  const reader = stream.getReader();
  const hash = createHash("sha256");
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read().catch(() => { throw new StorageUnavailable("No se pudo leer el vídeo."); });
      if (done) break;
      bytes += value.byteLength;
      if (bytes > file.sizeBytes) throw mismatch();
      hash.update(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  if (bytes !== file.sizeBytes || hash.digest("hex") !== file.sha256) throw mismatch();
}

/** A render only lands on the version as it was when it was asked for. */
function assertRenderTarget(kind: RenderKind, input: RenderJobInput & { planSha256?: unknown }, content: ContentItem, revision: Revision) {
  const { id } = revision;
  const changed = kind === "preview"
    ? content.currentRevisionId !== id || content.inUseRevisionId === id || content.pendingUseRevisionId === id
      || (input.mode === "replace" && revision.preview?.id !== input.replacesPreviewId)
    // An HQ render belongs to the version it was chosen from, whichever version is current now.
    : typeof input.planSha256 === "string" && input.planSha256 !== planDigest(revision.editPlan);
  if (changed) throw staleVersion();
}

type RenderOutcome =
  | { status: "completed"; result: NonNullable<Job["result"]> }
  | { status: "failed"; error: { code: string; message: string; retryable: boolean } };

/**
 * Record what a worker rendered, in the same transaction that finishes its job.
 * A preview that fails QA fails its job. A rework only replaces the version (plan, preview, images; its HQ file
 * is cleared) when its preview passed QA; otherwise the version keeps what it had.
 */
export async function publishRender(tx: Transaction, actor: Actor, job: Job, result: Job["result"]): Promise<RenderOutcome> {
  const parsed = RenderOutput.safeParse(result);
  if (!parsed.success) throw invalid("El ejecutor debe devolver los metadatos del entregable renderizado.");
  const { deliverable, posterPath, storyboardPaths } = parsed.data;
  const input = RenderJobInput.safeParse(job.input);
  if (!input.success) throw invalid("La tarea de render no identifica una versión válida.");
  const { revisionId, mode } = input.data;
  const kind = job.type === "render_preview" ? "preview" : "final";
  if (deliverable.kind !== kind || deliverable.revisionId !== revisionId || deliverable.mime !== "video/mp4"
    || !deliverable.sizeBytes || (!deliverable.path && !deliverable.objectKey)
    || (deliverable.location === "local") === Boolean(deliverable.objectKey)) {
    throw invalid("El entregable no coincide con la revisión o el tipo de render.");
  }
  const knownRevision = await getRow(tx, actor, "revision", revisionId);
  const content = await getRow(tx, actor, "content", knownRevision.data.contentId, true);
  const revision = await getRow(tx, actor, "revision", revisionId, true);
  if (revision.businessId !== job.businessId || content.id !== input.data.contentId) throw staleVersion();
  assertRenderTarget(kind, { ...input.data, planSha256: job.input.planSha256 }, content.data, revision.data);
  const passed = Boolean(verifiedRender({ ...revision.data, [kind]: deliverable }, kind));
  const qaFailed = {
    status: "failed", error: { code: "qa_failed", message: "La vista previa no superó los controles de calidad.", retryable: false },
  } as const;
  if (kind === "final") {
    if (!passed) throw new ApiFailure(409, "qa_failed", "El entregable final requiere controles de calidad aprobados.");
    if (verifiedRender(revision.data, "final")) throw new ApiFailure(409, "final_exists", "La revisión ya tiene un entregable final.");
  }
  const rework = kind === "preview" && mode === "replace";
  if (!rework || passed) {
    const previous = await tx.get("deliverable", deliverable.id, true);
    if (previous || !await tx.put("deliverable", deliverable.id, job.businessId, deliverable, null)) throw conflict(null);
    await compareAndPut(tx, "revision", revision, Revision.parse({
      ...revision.data, [kind]: deliverable,
      ...(kind === "preview" && {
        posterPath: posterPath ?? (rework ? undefined : revision.data.posterPath),
        storyboardPaths: storyboardPaths ?? (rework ? [] : revision.data.storyboardPaths),
      }),
      ...(rework && { editPlan: input.data.plan, renderInputs: input.data.renderInputs, final: undefined }),
    }));
  }
  if (kind === "final") {
    const next = settleFinalRender(content.data, revisionId);
    if (next !== content.data) await compareAndPut(tx, "content", content, { ...next, updatedAt: await tx.now() });
  } else {
    await releaseRendering(tx, content, job.id);
  }
  if (!passed) return qaFailed;
  return { status: "completed", result: { ...result, revisionId, deliverableId: deliverable.id } };
}
