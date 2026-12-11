import { createHash } from "node:crypto";
import { Deliverable, MAX_UPLOAD_BYTES, RevisionId, type Job } from "@mos/schemas";
import { objectKey, StorageUnavailable, type ObjectStorage } from "@mos/storage";
import { z } from "zod";
import type { Actor } from "./auth.ts";
import { ApiFailure, conflict, invalid } from "./errors.ts";
import { compareAndPut, getRow, hasPassedQa } from "./operations.ts";
import type { Transaction } from "./repo.ts";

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

export async function publishRender(
  tx: Transaction, actor: Actor, job: Job, result: Job["result"],
): Promise<{ status: "review" | "completed"; result: NonNullable<Job["result"]> }> {
  const parsed = RenderOutput.safeParse(result);
  if (!parsed.success) throw invalid("El ejecutor debe devolver los metadatos del entregable renderizado.");
  const { deliverable, posterPath, storyboardPaths } = parsed.data;
  const revisionId = RevisionId.parse(job.input.revisionId ?? deliverable.revisionId);
  const kind = job.type === "render_preview" ? "preview" : "final";
  if (deliverable.kind !== kind || deliverable.revisionId !== revisionId || deliverable.mime !== "video/mp4"
    || !deliverable.sizeBytes || (!deliverable.path && !deliverable.objectKey)
    || (deliverable.location === "local") === Boolean(deliverable.objectKey)) {
    throw invalid("El entregable no coincide con la revisión o el tipo de render.");
  }
  if (kind === "final" && !hasPassedQa(deliverable)) {
    throw new ApiFailure(409, "qa_failed", "El entregable final requiere controles de calidad aprobados.");
  }
  const knownRevision = await getRow(tx, actor, "revision", revisionId);
  const content = await getRow(tx, actor, "content", knownRevision.data.contentId, true);
  const revision = await getRow(tx, actor, "revision", revisionId, true);
  if (revision.businessId !== job.businessId || content.data.currentRevisionId !== revisionId
    || (kind === "final" && content.data.approvedRevisionId !== revisionId)
    || (kind === "preview" && ["approved", "final_ready", "scheduled", "published"].includes(content.data.status))) {
    throw new ApiFailure(409, "stale_revision", "El trabajo corresponde a una revisión que ya cambió.");
  }
  if (kind === "final" && revision.data.final) {
    throw new ApiFailure(409, "final_exists", "La revisión ya tiene un entregable final.");
  }
  const previous = await tx.get("deliverable", deliverable.id, true);
  if (previous || !await tx.put("deliverable", deliverable.id, job.businessId, deliverable, null)) throw conflict(null);
  await compareAndPut(tx, "revision", revision, {
    ...revision.data, [kind]: deliverable,
    ...(kind === "preview" ? {
      posterPath: posterPath ?? revision.data.posterPath,
      storyboardPaths: storyboardPaths ?? revision.data.storyboardPaths,
    } : {}),
  });
  await compareAndPut(tx, "content", content, {
    ...content.data, status: kind === "preview" ? "in_review" : "final_ready", updatedAt: await tx.now(),
  });
  return {
    status: kind === "preview" ? "review" : "completed",
    result: { ...result, revisionId, deliverableId: deliverable.id },
  };
}
