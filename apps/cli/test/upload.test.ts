import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newId } from "@mos/schemas";
import { createApiClient } from "@mos/sync";
import { afterEach, expect, test, vi } from "vitest";
import { uploadRender } from "../src/upload.ts";

const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const dirs: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function setup(size: number) {
  const dir = await mkdtemp(join(tmpdir(), "mos-cli-upload-"));
  dirs.push(dir);
  const bytes = Buffer.alloc(size, 7);
  await writeFile(join(dir, "final.mp4"), bytes);
  const businessId = newId("business");
  const id = newId("deliverable");
  const deliverable = {
    id, kind: "final" as const, location: "local" as const, path: "final.mp4", mime: "video/mp4", width: 1080, height: 1920,
    sizeBytes: size, sha256: sha(bytes), createdAt: new Date().toISOString(),
  };
  const client = createApiClient({ baseUrl: "https://api.example.test", fetch: async (url) => {
    const { pathname } = new URL(String(url));
    if (pathname.endsWith("/url")) return Response.json({ location: "remote", url: "https://storage.example.test/get", expiresAt: deliverable.createdAt });
    return Response.json({ objectKey: `${businessId}/deliverable/${id}/final.mp4`, uploadUrl: "https://storage.example.test/put", expiresAt: deliverable.createdAt });
  } });
  return { dir, bytes, businessId, deliverable, client };
}

test("streams a large render from disk with its exact length instead of reading it into memory", async () => {
  const t = await setup(3 * 1024 ** 2 + 5);
  const alloc = vi.spyOn(Buffer, "alloc");
  const puts: Array<{ body: unknown; length: string | null; bytes: Buffer }> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    puts.push({ body: init?.body, length: new Headers(init?.headers).get("Content-Length"), bytes: Buffer.from(await new Response(init?.body).arrayBuffer()) });
    return new Response(null, { status: 200 });
  });
  const published = await uploadRender(t.client, { businessId: t.businessId, workspaceDir: t.dir, deliverable: t.deliverable, maxBytes: 10 * 1024 ** 2 });
  expect(published).toMatchObject({ location: "synced", objectKey: expect.stringContaining("final.mp4") });
  expect(puts).toHaveLength(1);
  expect(puts[0]!.body).toBeInstanceOf(ReadableStream);
  expect(puts[0]!.length).toBe(String(t.bytes.length));
  expect(sha(puts[0]!.bytes)).toBe(t.deliverable.sha256);
  expect(alloc.mock.calls.filter(([size]) => size >= t.bytes.length)).toEqual([]);
});

test("fails when the file changes between its check and its upload", async () => {
  const t = await setup(64 * 1024);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    await writeFile(join(t.dir, "final.mp4"), Buffer.alloc(t.bytes.length, 9));
    await new Response(init?.body).arrayBuffer();
    return new Response(null, { status: 200 });
  });
  await expect(uploadRender(t.client, { businessId: t.businessId, workspaceDir: t.dir, deliverable: t.deliverable }))
    // The stream may already be reading when the file is rewritten: a short read or a different digest both refuse it.
    .rejects.toThrow(/^El archivo cambió durante la (subida|lectura)\.$/);
});

test("accepts an object a previous sync already stored when its streamed digest matches", async () => {
  const t = await setup(64 * 1024);
  const remote = vi.fn(async () => new Response(t.bytes));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    if (init?.method !== "PUT") return remote();
    await new Response(init.body).arrayBuffer();
    return new Response(null, { status: 409 });
  });
  await expect(uploadRender(t.client, { businessId: t.businessId, workspaceDir: t.dir, deliverable: t.deliverable }))
    .resolves.toMatchObject({ location: "synced" });
  remote.mockResolvedValueOnce(new Response("other bytes"));
  await expect(uploadRender(t.client, { businessId: t.businessId, workspaceDir: t.dir, deliverable: t.deliverable }))
    .rejects.toThrow("El objeto remoto no coincide con el archivo local.");
});

/** A storage PUT that takes one chunk of the body every `everyMs`, as a slow link does. */
const slowPut = (everyMs: number) => vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
  const reader = (init?.body as ReadableStream<Uint8Array>).getReader();
  const signal = init?.signal ?? undefined;
  for (;;) {
    signal?.throwIfAborted();
    const { done } = await reader.read();
    if (done) return new Response(null, { status: 200 });
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
});

test("a slow upload that keeps moving is never cut off, however long it takes", async () => {
  const t = await setup(4 * 1024 ** 2);
  slowPut(150);
  // Four chunks at 150 ms each take far longer than the 200 ms without progress that gives a transfer up.
  await expect(uploadRender(t.client, {
    businessId: t.businessId, workspaceDir: t.dir, deliverable: t.deliverable, maxBytes: 10 * 1024 ** 2, stallMs: 200,
  })).resolves.toMatchObject({ location: "synced" });
});

test("an upload that stops moving is given up without waiting for a size-based deadline", async () => {
  const t = await setup(64 * 1024);
  vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => new Promise((_resolve, reject) => {
    const signal = init!.signal!;
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }));
  const started = Date.now();
  await expect(uploadRender(t.client, { businessId: t.businessId, workspaceDir: t.dir, deliverable: t.deliverable, stallMs: 200 }))
    .rejects.toMatchObject({ name: "TimeoutError", message: "La subida no avanzó en 1 s." });
  expect(Date.now() - started).toBeLessThan(5_000);
}, 10_000);
