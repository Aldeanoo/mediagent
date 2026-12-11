import { expect, test, vi } from "vitest";
import { modalExecutor, type ModalRequest } from "../src/compute-modal.ts";

const origin = "https://storage.example";
const bucket = "private-fixture";
const env = {
  MOS_MODAL_URL: "https://fixture.modal.run",
  MOS_MODAL_PROXY_KEY: "fixture-key",
  MOS_MODAL_PROXY_SECRET: "fixture-proxy-secret",
  MOS_MODAL_WORKER_SECRET: "fixture-worker-secret".padEnd(32, "_"),
};
const media: ModalRequest = {
  businessId: "business", jobId: "job", assetId: "asset",
  fileName: "clip.mov", sizeBytes: 123, sha256: "a".repeat(64), frames: 6,
  sourceUrl: origin + "/read", uploadUrl: origin + "/upload",
};

test("requires explicit credentials, private storage and a matching executor handshake", async () => {
  const isPrivate = vi.fn(async () => false);
  const health = { protocol: "mos-contact-sheet-v1", storageOrigin: origin, bucket };
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(health));
  const storage = { origin, bucket, isPrivate };
  expect(modalExecutor({}, storage, fetcher)).toBeUndefined();
  expect(modalExecutor({ ...env, MOS_MODAL_URL: "https://fixture.modal.run.example" }, storage, fetcher)).toBeUndefined();
  const executor = modalExecutor(env, storage, fetcher)!;
  expect(await executor.ready()).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();

  isPrivate.mockResolvedValue(true);
  fetcher.mockResolvedValueOnce(Response.json({ ...health, bucket: "wrong-bucket" }));
  expect(await executor.ready()).toBe(false);
  fetcher.mockRejectedValueOnce(new Error("Fixture transport failure"));
  expect(await executor.ready()).toBe(false);
  expect(await executor.ready()).toBe(true);
  expect(fetcher).toHaveBeenLastCalledWith(new URL("/health", env.MOS_MODAL_URL),
    expect.objectContaining({ method: "GET", redirect: "error", signal: expect.any(AbortSignal) }));
});

test("dispatches the versioned contact sheet request and rejects an invalid result", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ status: "completed" }))
    .mockResolvedValueOnce(Response.json({ status: "queued" }));
  const executor = modalExecutor(env, { origin, bucket, isPrivate: async () => true }, fetcher)!;
  await expect(executor.execute(media)).resolves.toEqual({ status: "completed" });
  expect(fetcher).toHaveBeenCalledWith(new URL("/execute", env.MOS_MODAL_URL),
    expect.objectContaining({ method: "POST", redirect: "error", body: JSON.stringify({ protocol: "mos-contact-sheet-v1", ...media }) }));
  await expect(executor.execute(media)).rejects.toMatchObject({ code: "modal_unavailable" });
});
