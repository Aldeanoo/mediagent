import { canTransition, Job, type CreateJobBody, type JobStatus, type JobError, newId } from "@mos/schemas";
import type { z } from "zod";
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
  outcome: { status: "completed" | "review"; result: Job["result"] } | { status: "failed"; error: z.output<typeof JobError> },
): Promise<Job> {
  const data = Job.parse({
    ...transition(row.data, outcome.status),
    ...(outcome.status === "failed"
      ? { error: { ...outcome.error, retryable: outcome.error.retryable && row.data.attempts < row.data.maxAttempts } }
      : { result: outcome.result }),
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
