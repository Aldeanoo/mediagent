import { canTransition, Job, type CreateJobBody, type JobStatus, type JobError, newId } from "@mos/schemas";
import type { z } from "zod";
import { unauthorized, type Actor } from "./auth.ts";
import { ApiFailure, conflict } from "./errors.ts";
import type { Row, Transaction } from "./repo.ts";

export function transition(job: Job, status: JobStatus): Job {
  if (!canTransition(job.status, status)) {
    throw new ApiFailure(409, "invalid_transition", "El estado del trabajo no permite esa transición.");
  }
  return { ...job, status };
}

export async function enqueue(tx: Transaction, input: z.output<typeof CreateJobBody>): Promise<Job> {
  const now = await tx.now();
  const job = await tx.createJob(Job.parse({
    ...input, id: newId("job"), status: "queued", createdAt: now, updatedAt: now,
  }));
  if (job.compute !== input.compute) {
    throw new ApiFailure(409, "job_key_conflict", "La clave de idempotencia ya se usó para otro destino de cómputo.");
  }
  return job;
}

export async function enqueueRender(tx: Transaction, input: z.output<typeof CreateJobBody>): Promise<Job> {
  const job = await enqueue(tx, input);
  if (job.status !== "failed" || job.error?.retryable) return job;
  const row = await tx.get("job", job.id, true);
  if (!row) throw conflict(null);
  if (row.data.status !== "failed" || row.data.error?.retryable) return row.data;
  const saved = await tx.put("job", row.id, row.businessId, {
    ...transition(row.data, "queued"),
    progress: 0, progressLabel: undefined, finishedAt: undefined, error: undefined, result: undefined,
    completionReceipt: undefined, claimedBy: undefined, leaseUntil: undefined,
    maxAttempts: row.data.attempts + 3, updatedAt: await tx.now(),
  }, row.version);
  if (!saved) throw conflict(row.data);
  return saved.data;
}

export async function guardDevice(tx: Transaction, actor: Extract<Actor, { kind: "device" }>) {
  if (!await tx.activeDevice(actor.deviceId, actor.businessId)) throw unauthorized();
}

export async function assertLease(tx: Transaction, job: Job, worker: string, attempt: number): Promise<string> {
  const now = await tx.now();
  if (job.claimedBy !== worker || job.attempts !== attempt || !job.leaseUntil
    || Date.parse(job.leaseUntil) <= Date.parse(now) || job.status !== "processing") {
    throw new ApiFailure(409, "lease_lost", "La reserva de este intento ya no está activa.");
  }
  return now;
}

export async function finishJob(
  tx: Transaction, row: Row<"job">, now: string,
  outcome: { status: "completed"; result: Job["result"]; completionReceipt: Job["completionReceipt"] }
    | { status: "failed"; error: z.output<typeof JobError>; completionReceipt?: Job["completionReceipt"] },
): Promise<Job> {
  const data = Job.parse({
    ...transition(row.data, outcome.status),
    ...(outcome.status === "failed"
      ? { error: { ...outcome.error, retryable: outcome.error.retryable && row.data.attempts < row.data.maxAttempts },
        completionReceipt: outcome.completionReceipt }
      : { result: outcome.result, completionReceipt: outcome.completionReceipt }),
    ...(outcome.status === "failed" ? {} : { progress: 1 }),
    updatedAt: now,
    finishedAt: now,
    claimedBy: undefined,
    leaseUntil: undefined,
  });
  const saved = await tx.put("job", row.id, row.businessId, data, row.version);
  if (!saved) throw conflict(row.data);
  return saved.data;
}

export const addSeconds = (stamp: string, seconds: number): string =>
  new Date(Date.parse(stamp) + seconds * 1000).toISOString();
