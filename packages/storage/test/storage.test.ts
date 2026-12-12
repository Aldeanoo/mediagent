import { newId } from "@mos/schemas";
import { expect, test, vi } from "vitest";
import { ObjectStorage, MAX_UPLOAD_BYTES, MAX_VERSION_UPLOAD_BYTES, type StorageProvider } from "../src/index.ts";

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

test("lets only a version upload reach 500 MB and signs objects up to that size", async () => {
  const provider: StorageProvider = {
    presignPut: vi.fn(async () => ({ url: "https://storage.example/upload", expiresAt: "2026-12-11T00:02:00Z" })),
    presignGet: vi.fn(async () => ({ url: "https://storage.example/object", expiresAt: "2026-12-11T00:02:00Z" })),
    head: vi.fn(async () => ({ sizeBytes: MAX_VERSION_UPLOAD_BYTES })),
    delete: vi.fn(async () => undefined),
  };
  const storage = new ObjectStorage(provider);
  const business = newId("business");
  const file = newId("deliverable");
  const input = { fileName: "reel.mp4", sizeBytes: MAX_VERSION_UPLOAD_BYTES, mime: "video/mp4" };
  await expect(storage.upload(business, "deliverable", file, input)).rejects.toThrow("50 MB");
  expect((await storage.upload(business, "deliverable", file, input, { maxBytes: MAX_VERSION_UPLOAD_BYTES })).objectKey).toContain(file);
  await expect(storage.upload(business, "deliverable", file, { ...input, sizeBytes: MAX_VERSION_UPLOAD_BYTES + 1 },
    { maxBytes: MAX_VERSION_UPLOAD_BYTES })).rejects.toThrow("500 MB");
  await expect(storage.upload(business, "deliverable", file, { ...input, sizeBytes: MAX_VERSION_UPLOAD_BYTES + 1 },
    { maxBytes: Infinity })).rejects.toThrow("500 MB");
  expect(await storage.signedUrl(business, "deliverable", file, "reel.mp4")).toMatchObject({ location: "remote" });
});

test("removes only a scoped object", async () => {
  const provider: StorageProvider = {
    presignPut: vi.fn(), presignGet: vi.fn(), head: vi.fn(async () => null), delete: vi.fn(async () => undefined),
  };
  const storage = new ObjectStorage(provider);
  const business = newId("business");
  const file = newId("deliverable");
  await storage.remove(business, "deliverable", file, "reel.mp4");
  expect(provider.delete).toHaveBeenCalledWith(`${business}/deliverable/${file}/reel.mp4`);
  await expect(storage.remove(business, "deliverable", file, "../reel.mp4")).rejects.toThrow();
});
