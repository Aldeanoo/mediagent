import { randomUUID } from "node:crypto";
import { WebsiteJobInput, type BuildWebsiteBody } from "@mos/schemas";
import { hash, type Actor } from "./auth.ts";
import { bundle } from "./operations.ts";
import { enqueue } from "./queue.ts";
import type { Transaction } from "./repo.ts";

export async function buildWebsite(
  tx: Transaction, actor: Actor, businessId: string, overrides: BuildWebsiteBody, requestId: string = randomUUID(),
) {
  const { business, preferences } = await bundle(tx, actor, businessId);
  const input = WebsiteJobInput.parse({ settings: { ...business.website, ...preferences.website, ...overrides } });
  const job = await enqueue(tx, {
    businessId, type: "build_website", compute: "local", input,
    idempotencyKey: "build_website:" + businessId + ":" + hash(JSON.stringify([overrides, requestId])),
  });
  return { jobId: job.id, status: job.status };
}

