import { API_ROUTES, BusinessBundle, Job, JobHandle, LinkCompleteResponse, LinkStartResponse, MediaAsset, newId } from "@mos/schemas";
import { ObjectStorage, objectKey } from "@mos/storage";
import { expect, test, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { createCompute } from "../src/compute.ts";
import type { ModalExecutor } from "../src/compute-modal.ts";
import { MemoryRepo } from "../src/memory-repo.ts";

const user = "compute-test-user";
const otherUser = "other-test-user";
const jobPath = API_ROUTES.createJob.path;
const capabilitiesPath = (businessId: string) => "/v1/businesses/" + businessId + "/compute/capabilities";

async function setup(configured = false) {
  let now = Date.parse("2026-07-14T11:00:00Z");
  const repo = new MemoryRepo(() => now);
  const businessId = newId("business");
  const assetId = newId("asset");
  const fileName = "clip.mov";
  const assetKey = objectKey(businessId, "asset", assetId, fileName);
  const bytes = 1024;
  const objects = new Map<string, number>();
  const expiresAt = new Date(now + 120_000).toISOString();
  const storage = new ObjectStorage({
    presignPut: async () => ({ url: "https://storage.example/upload", expiresAt }),
    presignGet: async (_key, _seconds) => ({ url: "https://storage.example/download", expiresAt }),
    head: async (key) => objects.has(key) ? { sizeBytes: objects.get(key)! } : null,
    delete: async (key) => { objects.delete(key); },
  });
  const executor = {
    ready: vi.fn<ModalExecutor["ready"]>().mockResolvedValue(true),
    execute: vi.fn<ModalExecutor["execute"]>().mockImplementation(async ({ jobId }) => {
      objects.set(objectKey(businessId, "compute-output", jobId, "contact-sheet.jpg"), 512);
      return { status: "completed" };
    }),
  };
  const compute = configured ? createCompute(repo, {
    executor, storage, businesses: new Set([businessId]), isPrivate: async () => true,
  }) : undefined;
  const app = createApp({ repo, storage, compute, verifyUser: async (token) => [user, otherUser].includes(token) ? token : null });
  function request(method: string, path: string, data?: unknown, token = user) {
    return app.request(path, {
      method,
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  }
  const creation = await request("POST", API_ROUTES.createBusiness.path, { business: { id: businessId, name: "Compute test", slug: "compute-test" } });
  expect(creation.status).toBe(201);
  expect(BusinessBundle.parse(await creation.json()).business.id).toBe(businessId);
  const asset = MediaAsset.parse({
    id: assetId, businessId, fileName, sizeBytes: bytes, kind: "video", sha256: "a".repeat(64),
    location: "synced", objectKey: assetKey, probe: {}, importedAt: new Date(now).toISOString(),
  });
  const body = { businessId, compute: "modal", type: "contact_sheet", idempotencyKey: "contact-sheet", input: { assetId } };
  async function seedAsset(location: MediaAsset["location"] = "synced", expectedVersion: number | null = null) {
    await repo.run((tx) => tx.put("asset", assetId, businessId, { ...asset, location }, expectedVersion));
  }
  async function linkDevice() {
    const start = await request("POST", API_ROUTES.linkStart.path, { businessId });
    const { code } = LinkStartResponse.parse(await start.json());
    const response = await request("POST", API_ROUTES.linkComplete.path, { code, deviceName: "Local" }, "");
    return LinkCompleteResponse.parse(await response.json()).deviceToken;
  }
  return {
    asset, body, businessId, assetKey, bytes, objects, executor, compute, request, repo, seedAsset, linkDevice,
    advance: (ms: number) => { now += ms; },
  };
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error: { code } });
}

test("reports disabled providers, rejects remote creation without a queue entry and still claims local work", async () => {
  const { body, businessId, request, repo, linkDevice, seedAsset } = await setup();
  const path = capabilitiesPath(businessId);
  expect(await (await request("GET", path)).json()).toEqual({
    local: { available: false },
    modal: { available: false, types: [], reason: expect.any(String) },
    colab: { available: false, types: [], reason: expect.any(String) },
  });
  expect((await request("GET", path, undefined, otherUser)).status).toBe(404);
  await expectError(await request("POST", jobPath, body), 409, "modal_unavailable");
  await expectError(await request("POST", jobPath, { ...body, type: "build_website" }), 409, "modal_unavailable");
  await expectError(await request("POST", jobPath, { ...body, compute: "colab" }), 409, "colab_unavailable");
  expect(await repo.run((tx) => tx.list("job", [businessId]))).toEqual([]);

  await expectError(await request("POST", jobPath, { ...body, compute: undefined }), 404, "not_found");
  await seedAsset("local");
  const local = await request("POST", jobPath, { ...body, compute: undefined });
  expect(local.status).toBe(202);
  const handle = JobHandle.parse(await local.json());
  const token = await linkDevice();
  const claimed = await request("POST", API_ROUTES.workerClaim.path, { types: ["contact_sheet"] }, token);
  expect(await claimed.json()).toMatchObject({ job: { id: handle.jobId, compute: "local", status: "processing" } });
  expect(await (await request("GET", path)).json()).toMatchObject({ local: { available: true } });
});

test("requires a ready executor and a registered private copy, then stores and signs a completed result", async () => {
  const { body, businessId, assetKey, bytes, objects, executor, compute, request, repo, seedAsset, linkDevice } = await setup(true);
  const path = capabilitiesPath(businessId);
  executor.ready.mockResolvedValue(false);
  expect(await (await request("GET", path)).json()).toMatchObject({ modal: { available: false, types: [] } });
  await expectError(await request("POST", jobPath, body), 409, "modal_unavailable");
  executor.ready.mockResolvedValue(true);
  expect(await (await request("GET", path)).json()).toMatchObject({ modal: { available: true, types: ["contact_sheet"] } });
  await expectError(await request("POST", jobPath, { ...body, type: "proxy" }), 400, "compute_type_unsupported");
  await expectError(await request("POST", jobPath, body, otherUser), 404, "not_found");
  await expectError(await request("POST", jobPath, body, await linkDevice()), 403, "user_required");
  await expectError(await request("POST", jobPath, body), 404, "not_found");
  await seedAsset("local");
  objects.set(assetKey, bytes);
  await expectError(await request("POST", jobPath, body), 409, "remote_asset_required");
  await seedAsset("synced", 1);
  objects.set(assetKey, bytes - 1);
  await expectError(await request("POST", jobPath, body), 409, "remote_asset_required");
  expect(await repo.run((tx) => tx.list("job", [businessId]))).toEqual([]);

  objects.set(assetKey, bytes);
  const create = await request("POST", jobPath, body);
  expect(create.status).toBe(202);
  const handle = JobHandle.parse(await create.json());
  expect(await (await request("POST", jobPath, body)).json()).toEqual(handle);
  await expectError(await request("POST", jobPath, { ...body, compute: "local" }), 409, "job_key_conflict");
  const outputPath = jobPath + "/" + handle.jobId + "/compute/output";
  await expectError(await request("GET", outputPath), 404, "not_found");
  const queuePath = jobPath + "/" + handle.jobId;
  await compute!.tick();
  const job = Job.parse(await (await request("GET", queuePath)).json());
  expect(job).toMatchObject({ status: "completed", progress: 1, attempts: 1, result: { frames: 12, mime: "image/jpeg", sizeBytes: 512 } });
  expect(JSON.stringify(job)).not.toContain("https://storage.example");
  expect(executor.execute).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    businessId, jobId: job.id, sourceUrl: "https://storage.example/download", uploadUrl: "https://storage.example/upload",
  }));
  await expectError(await request("GET", outputPath, undefined, otherUser), 404, "not_found");
  const output = await request("GET", outputPath);
  expect(output.headers.get("Cache-Control")).toBe("no-store");
  expect(await output.json()).toMatchObject({ location: "remote", url: "https://storage.example/download" });
});

test("reconciles legacy jobs and recovers a lost Modal response without dispatching twice", async () => {
  const { body, businessId, assetKey, bytes, objects, executor, compute, request, repo, seedAsset, advance } = await setup(true);
  const id = newId("job");
  await repo.run(async (tx) => {
    const now = await tx.now();
    await tx.createJob(Job.parse({ ...body, id, idempotencyKey: "old-modal", status: "queued", createdAt: now, updatedAt: now }));
  });
  const list = await request("GET", jobPath + "?businessId=" + businessId);
  expect(await list.json()).toMatchObject([{ id, status: "failed", error: { code: "compute_legacy", retryable: false } }]);

  await seedAsset();
  objects.set(assetKey, bytes);
  const { jobId } = JobHandle.parse(await (await request("POST", jobPath, body)).json());
  executor.execute.mockImplementationOnce(async () => {
    objects.set(objectKey(businessId, "compute-output", jobId, "contact-sheet.jpg"), 256);
    throw new Error("Fixture transport failure");
  });
  await compute!.tick();
  const path = jobPath + "/" + jobId;
  expect(await (await request("GET", path)).json()).toMatchObject({ status: "processing" });
  advance(151_000);
  await compute!.tick();
  expect(await (await request("GET", path)).json()).toMatchObject({ status: "completed", result: { sizeBytes: 256 } });
  expect(executor.execute).toHaveBeenCalledTimes(1);
});
