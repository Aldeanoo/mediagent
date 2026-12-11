import { AssetId, BusinessId, ComputeTarget, CreateJobBody, Job, newId, Sha256, type JobHandle } from "@mos/schemas";
import { MAX_UPLOAD_BYTES, objectKey, type ObjectStorage } from "@mos/storage";
import { z } from "zod";
import type { Actor } from "./auth.ts";
import { modalUnavailable, type ModalExecutor } from "./compute-modal.ts";
import { ApiFailure } from "./errors.ts";
import { getRow, requireScope } from "./operations.ts";
import { addSeconds, finishJob, transition } from "./queue.ts";
import type { Repo, Row, Transaction } from "./repo.ts";

const requestInput = z.strictObject({ assetId: AssetId, frames: z.number().int().min(1).max(12).default(12) });
export const ComputeJobBody = CreateJobBody.extend({ compute: ComputeTarget.default("local") });
const storedInput = requestInput.extend({
  contract: z.literal("contact-sheet-v1"),
  fileName: z.string().regex(/^[^/\\\u0000-\u001f\u007f]+\.(?:mp4|mov)$/i).refine((name) => Buffer.byteLength(name) <= 255),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  sha256: Sha256,
}).required();
const outputKind = "compute-output";
const outputFile = "contact-sheet.jpg";
const processingSeconds = 150;
const queueSeconds = 600;
const colabUnavailable = "Colab experimental no tiene un proveedor de cómputo configurado.";
const errors = {
  source_unavailable: "La copia privada del vídeo ya no está disponible.",
  source_changed: "La copia privada no coincide con el vídeo registrado.",
  unsupported_media: "El archivo no contiene un vídeo compatible con el mosaico remoto.",
  render_failed: "Modal no pudo crear la hoja de contacto.",
  upload_failed: "Modal no pudo guardar la hoja de contacto en Storage privado.",
  modal_unavailable: "El ejecutor autorizado de Modal dejó de responder.",
  compute_expired: "Venció el plazo del trabajo remoto.",
  compute_legacy: "El trabajo remoto se creó sin un ejecutor compatible. Solicítalo de nuevo.",
} as const;
type ErrorCode = keyof typeof errors;
type ComputeStorage = Pick<ObjectStorage, "objectSize" | "signedUrl" | "upload">;
type Modal = {
  executor: ModalExecutor;
  storage: ComputeStorage;
  businesses: ReadonlySet<string>;
  isPrivate(): Promise<boolean>;
};

export function modalBusinessIds(value: string | undefined) {
  if (!value) return new Set<string>();
  const parsed = z.array(BusinessId).safeParse(value.split(",").map((id) => id.trim()));
  return new Set<string>(parsed.success ? parsed.data : []);
}

function accepted(job: Job): JobHandle {
  return { jobId: job.id, status: job.status };
}

function fail(tx: Transaction, row: Row<"job">, now: string, code: ErrorCode) {
  return finishJob(tx, row, now, { status: "failed", error: { code, message: errors[code], retryable: false } });
}

function isActive(job: Job) {
  return job.status === "queued" || job.status === "processing" || job.status === "analyzing";
}

function isSupported(job: Job) {
  return job.compute === "modal" && job.type === "contact_sheet" && storedInput.safeParse(job.input).success;
}

export function createCompute(repo: Repo, modal?: Modal) {
  async function capabilities(actor: Actor, businessId: string) {
    const devices = await repo.run(async (tx) => {
      await requireScope(tx, actor, businessId);
      return tx.devices(businessId);
    });
    const available = actor.kind === "user" && !!modal?.businesses.has(businessId) && await modal.executor.ready();
    return {
      local: { available: devices.some((device) => device.workerOnline) },
      modal: available
        ? { available: true, types: ["contact_sheet" as const] }
        : { available: false, types: [], reason: modalUnavailable().message },
      colab: { available: false, types: [], reason: colabUnavailable },
    };
  }

  async function create(actor: Actor, body: z.output<typeof ComputeJobBody>): Promise<JobHandle> {
    await repo.run((tx) => requireScope(tx, actor, body.businessId));
    if (body.compute === "colab") {
      throw new ApiFailure(409, "colab_unavailable", colabUnavailable);
    }
    if (actor.kind !== "user") throw new ApiFailure(403, "user_required", "El cómputo remoto requiere una cuenta de usuario.");
    if (!modal?.businesses.has(body.businessId) || !(await modal.executor.ready())) throw modalUnavailable();
    if (body.compute !== "modal" || body.type !== "contact_sheet") {
      throw new ApiFailure(400, "compute_type_unsupported", "Modal solo ejecuta hojas de contacto de vídeo.");
    }
    const input = requestInput.parse(body.input);
    const key = z.string().min(1).max(256).parse(body.idempotencyKey);
    function replay(job: Job) {
      if (!isSupported(job) || job.input.assetId !== input.assetId || job.input.frames !== input.frames) {
        throw new ApiFailure(409, "job_key_conflict", "La clave de idempotencia ya se usó para otro trabajo.");
      }
      return accepted(job);
    }
    const existing = await repo.run(async (tx) => (await tx.list("job", [body.businessId]))
      .find(({ data }) => data.idempotencyKey === key));
    if (existing) return replay(existing.data);
    const { data: asset } = await repo.run((tx) => getRow(tx, actor, "asset", input.assetId));
    if (asset.businessId !== body.businessId || asset.id !== input.assetId) {
      throw new ApiFailure(404, "not_found", "No se encontró el recurso.");
    }
    const snapshot = storedInput.safeParse({
      ...input, contract: "contact-sheet-v1", fileName: asset.fileName, sha256: asset.sha256, sizeBytes: asset.sizeBytes,
    });
    if (!snapshot.success || (asset.kind !== "video" && asset.kind !== "live-photo-motion")
      || (asset.location !== "synced" && asset.location !== "remote-only")
      || asset.objectKey !== objectKey(body.businessId, "asset", input.assetId, asset.fileName)
      || await modal.storage.objectSize(body.businessId, "asset", input.assetId, asset.fileName) !== snapshot.data.sizeBytes) {
      throw new ApiFailure(409, "remote_asset_required", "Sube y registra el vídeo en Storage privado antes de solicitar el cómputo remoto.");
    }
    return repo.run(async (tx) => {
      await requireScope(tx, actor, body.businessId);
      const current = await tx.get("asset", input.assetId, true);
      if (current?.businessId !== body.businessId || current.data.sha256 !== asset.sha256
        || current.data.objectKey !== asset.objectKey || current.data.location !== asset.location
        || current.data.sizeBytes !== asset.sizeBytes || current.data.fileName !== asset.fileName || current.data.kind !== asset.kind) {
        throw new ApiFailure(409, "remote_asset_required", "El vídeo registrado cambió. Comprueba su copia privada y vuelve a intentarlo.");
      }
      const now = await tx.now();
      return replay(await tx.createJob(Job.parse({
        id: newId("job"), businessId: body.businessId, type: body.type, compute: "modal", status: "queued",
        idempotencyKey: key, input: snapshot.data, maxAttempts: 1, createdAt: now, updatedAt: now,
      })));
    });
  }

  async function status(tx: Transaction, row: Row<"job">): Promise<Job> {
    const job = row.data;
    if (job.compute === "local" || !isActive(job)) return job;
    const now = await tx.now();
    if (!isSupported(job)) return fail(tx, row, now, "compute_legacy");
    // Let an active runner recover an upload before marking an expired job failed.
    const canRecover = modal?.businesses.has(job.businessId);
    const deadline = job.status === "processing" ? addSeconds(job.updatedAt, processingSeconds) : addSeconds(job.createdAt, queueSeconds);
    if (!canRecover && Date.parse(deadline) <= Date.parse(now)) return fail(tx, row, now, "compute_expired");
    return job;
  }

  async function output(actor: Actor, jobId: string) {
    const { data: job } = await repo.run((tx) => getRow(tx, actor, "job", jobId));
    if (!isSupported(job) || job.status !== "completed") {
      throw new ApiFailure(404, "not_found", "No se encontró la hoja de contacto.");
    }
    if (!modal?.businesses.has(job.businessId) || !(await modal.isPrivate())) throw modalUnavailable();
    const signed = await modal.storage.signedUrl(job.businessId, outputKind, job.id, outputFile);
    if (signed.location !== "remote") throw new ApiFailure(404, "not_found", "No se encontró la hoja de contacto.");
    return signed;
  }

  async function settle(row: Row<"job">, error?: ErrorCode, recover = false) {
    if (!modal) return;
    const job = row.data;
    const input = storedInput.parse(job.input);
    const size = !error || recover ? await modal.storage.objectSize(job.businessId, outputKind, job.id, outputFile) : null;
    const validOutput = size !== null && size > 0 && size <= MAX_UPLOAD_BYTES;
    await repo.run(async (tx) => {
      const latest = await tx.get("job", job.id);
      if (!latest || latest.version !== row.version || latest.data.status !== "processing") return;
      const now = await tx.now();
      if (!validOutput) {
        await fail(tx, latest, now, error ?? "upload_failed");
        return;
      }
      await finishJob(tx, latest, now, {
        status: "completed",
        completionReceipt: undefined,
        result: {
          assetId: input.assetId, frames: input.frames, sizeBytes: size, mime: "image/jpeg",
          objectKey: objectKey(job.businessId, outputKind, job.id, outputFile),
        },
      });
    });
  }

  async function execute(row: Row<"job">, provider: Modal) {
    const job = row.data;
    const input = storedInput.parse(job.input);
    let error: ErrorCode | undefined;
    try {
      const asset = (await repo.run((tx) => tx.get("asset", input.assetId)))?.data;
      if (!asset || asset.businessId !== job.businessId || asset.sha256 !== input.sha256
        || asset.sizeBytes !== input.sizeBytes || asset.fileName !== input.fileName
        || asset.location === "local" || asset.objectKey !== objectKey(job.businessId, "asset", input.assetId, input.fileName)) {
        error = "source_changed";
      } else if (!(await provider.executor.ready())) {
        error = "modal_unavailable";
      } else if (await provider.storage.objectSize(job.businessId, "asset", input.assetId, input.fileName) !== input.sizeBytes) {
        error = "source_unavailable";
      } else {
        const source = await provider.storage.signedUrl(job.businessId, "asset", input.assetId, input.fileName);
        if (source.location !== "remote" || !source.url) {
          error = "source_unavailable";
        } else {
          const output = await provider.storage.upload(job.businessId, outputKind, job.id, {
            fileName: outputFile, mime: "image/jpeg", sizeBytes: MAX_UPLOAD_BYTES,
          });
          const result = await provider.executor.execute({
            businessId: job.businessId, jobId: job.id, assetId: input.assetId, frames: input.frames,
            fileName: input.fileName, sha256: input.sha256, sizeBytes: input.sizeBytes,
            sourceUrl: source.url, uploadUrl: output.uploadUrl,
          }).catch(() => undefined);
          // A lost response may follow a successful upload. Recover it after
          // the processing deadline without dispatching the job again.
          if (!result) return;
          if (result.status === "failed") error = result.code;
        }
      }
    } catch { error = "upload_failed"; }
    await settle(row, error);
  }

  let running = false;
  async function tick() {
    if (!modal?.businesses.size || running) return;
    running = true;
    try {
      const rows = await repo.run((tx) => tx.list("job", [...modal.businesses]));
      for (const candidate of rows) {
        if (candidate.data.compute === "local" || !isActive(candidate.data)) continue;
        const action = await repo.run(async (tx) => {
          const row = await tx.get("job", candidate.id);
          if (!row || row.version !== candidate.version || !isActive(row.data)) return;
          const now = await tx.now();
          const job = row.data;
          if (!isSupported(job)) {
            await fail(tx, row, now, "compute_legacy");
          } else if (job.status === "processing") {
            if (Date.parse(addSeconds(job.updatedAt, processingSeconds)) <= Date.parse(now)) return { recover: row };
          } else if (job.status !== "queued" || Date.parse(addSeconds(job.createdAt, queueSeconds)) <= Date.parse(now)) {
            await fail(tx, row, now, "compute_expired");
          } else {
            const claimed = await tx.put("job", row.id, row.businessId, {
              ...transition(job, "processing"), attempts: 1, progressLabel: "Creando hoja de contacto en Modal", updatedAt: now,
            }, row.version);
            return { claimed };
          }
        });
        if (action?.recover) {
          try { await settle(action.recover, "modal_unavailable", true); }
          catch {
            // A Storage outage must not keep an expired reservation alive.
            await repo.run(async (tx) => {
              const latest = await tx.get("job", action.recover.id);
              if (latest?.version === action.recover.version) await fail(tx, latest, await tx.now(), "upload_failed");
            });
          }
        }
        if (action?.claimed) {
          await execute(action.claimed, modal);
          break;
        }
      }
    } finally { running = false; }
  }

  function start() {
    if (!modal?.businesses.size) return;
    const timer = setInterval(() => {
      void tick().catch(() => console.warn("No se pudo actualizar la cola de Modal."));
    }, 2000);
    timer.unref();
  }

  return { capabilities, create, output, status, tick, start };
}

export type Compute = ReturnType<typeof createCompute>;
