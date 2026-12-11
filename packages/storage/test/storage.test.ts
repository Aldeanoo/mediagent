import { newId } from "@mos/schemas";
import { expect, test, vi } from "vitest";
import { ObjectStorage, MAX_UPLOAD_BYTES, type StorageProvider } from "../src/index.ts";

test("rejects oversized uploads and signs only existing scoped objects", async () => {
  const expiry = "2026-12-11T00:02:00Z";
  const provider: StorageProvider = {
    presignPut: vi.fn(async () => ({ url: "https://storage.example/upload", expiresAt: expiry })),
    presignGet: vi.fn(async () => ({ url: "https://storage.example/object", expiresAt: expiry })),
    head: vi.fn(async (key) => key.endsWith("/missing.mp4") ? null : { sizeBytes: 120 }),
    delete: vi.fn(async () => undefined),
  };
  const storage = new ObjectStorage(provider);
  const business = newId("business");
  const file = newId("deliverable");
  const input = { fileName: "final.mp4", sizeBytes: 120, mime: "video/mp4" };
  const ticket = await storage.upload(business, "deliverable", file, input);
  expect(ticket.objectKey).toBe(`${business}/deliverable/${file}/final.mp4`);
  expect(provider.presignPut).toHaveBeenCalledWith(ticket.objectKey);
  expect(await storage.deliverableUrl(business, file)).toEqual({ location: "local" });
  expect(await storage.deliverableUrl(business, file, ticket.objectKey.replace("final", "missing"))).toEqual({ location: "local" });
  expect(await storage.deliverableUrl(business, file, ticket.objectKey)).toMatchObject({ location: "remote" });
  expect(provider.presignGet).toHaveBeenCalledWith(ticket.objectKey, 120);
  await expect(storage.deliverableUrl(newId("business"), file, ticket.objectKey)).rejects.toThrow();
  await expect(storage.upload(business, "asset", file, { ...input, sizeBytes: MAX_UPLOAD_BYTES + 1 })).rejects.toThrow("50 MB");
  await expect(storage.upload(business, "asset", file, { ...input, fileName: "../final.mp4" })).rejects.toThrow();
});
