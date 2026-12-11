import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { createApiClient } from "../packages/sync/src/index.ts";

export async function verifyInventoryUpload(
  call: ReturnType<typeof createApiClient>,
  businessId: string,
  video: Uint8Array,
  putFile: typeof fetch = fetch,
) {
  const params = { businessId };
  const fileName = "fixture-preview.mp4";
  const mime = "video/mp4";
  const ticket = await call("requestUpload", { params, body: { fileName, mime, sizeBytes: video.length } });
  const put = await putFile(ticket.uploadUrl, {
    method: "PUT", headers: { "Content-Type": mime }, body: Buffer.from(video),
    redirect: "error", signal: AbortSignal.timeout(90_000),
  });
  await put.body?.cancel();
  assert(put.ok, "Storage rechazó la subida de prueba (" + put.status + ").");
  const registered = await call("completeAssetUpload", { params, body: { objectKey: ticket.objectKey } });
  assert.equal(registered.businessId, businessId);
  assert.equal(registered.objectKey, ticket.objectKey);
  assert.equal(registered.fileName, fileName);
  assert.equal(registered.sizeBytes, video.length);
  assert.equal(registered.sha256, createHash("sha256").update(video).digest("hex"));
  assert.equal(registered.location, "remote-only");
  assert.deepEqual((await call("listAssets", { params })).find(({ id }) => id === registered.id), registered);
}
