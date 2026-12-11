import { createHash } from "node:crypto";
import { MediaAsset, newId } from "@mos/schemas";
import { expect, test, vi } from "vitest";
import { createApiClient } from "../../packages/sync/src/index.ts";
import { verifyInventoryUpload } from "../e2e-remote-upload.ts";

test("the remote E2E registers the exact uploaded bytes and reads the new asset from inventory", async () => {
  const video = Buffer.from("video fixture");
  const businessId = newId("business");
  const id = newId("asset");
  const fileName = "fixture-preview.mp4";
  const objectKey = `${businessId}/asset/${id}/${fileName}`;
  const uploadUrl = "https://storage.example.test/upload";
  const expiresAt = new Date().toISOString();
  const asset = MediaAsset.parse({
    id, businessId, fileName, objectKey, sizeBytes: video.length, location: "remote-only", kind: "video",
    sha256: createHash("sha256").update(video).digest("hex"), importedAt: expiresAt, probe: {},
  });
  const requests = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ uploadUrl, objectKey, expiresAt }))
    .mockResolvedValueOnce(new Response(null, { status: 200 }))
    .mockResolvedValueOnce(Response.json(asset))
    .mockResolvedValueOnce(Response.json([asset]));
  const call = createApiClient({ baseUrl: "https://api.example.test", token: "fixture", fetch: requests });
  await verifyInventoryUpload(call, businessId, video, requests);
  const base = `https://api.example.test/v1/businesses/${businessId}`;
  expect(requests.mock.calls.map(([url, opts]) => [String(url), opts?.method, opts?.body])).toEqual([
    [base + "/uploads", "POST", JSON.stringify({ fileName, mime: "video/mp4", sizeBytes: video.length })],
    [uploadUrl, "PUT", video],
    [base + "/uploads/complete", "POST", JSON.stringify({ objectKey })],
    [base + "/assets", "GET", undefined],
  ]);
});
