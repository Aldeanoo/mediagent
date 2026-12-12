import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Job, MediaAsset, newId } from "@mos/schemas";
import { expect, test, vi } from "vitest";
import { createApiClient } from "@mos/sync";
import { workerLoop } from "../src/worker.ts";
import { prepareLocalJob } from "../src/worker-context.ts";

const modules = vi.hoisted(() => ({ workspaceModule: vi.fn(), detectDeviceCapabilities: vi.fn(async () => undefined),
  detectDeviceMetadata: vi.fn(async () => ({})) }));
vi.mock("../src/modules.ts", () => modules);

function stubJob() {
  const now = new Date().toISOString();
  return Job.parse({
    id: newId("job"), businessId: newId("business"), type: "proxy", status: "processing", attempts: 1,
    input: { assetId: newId("asset") }, idempotencyKey: "test", createdAt: now, updatedAt: now,
  });
}

test("does not claim work without a worker handler", async () => {
  modules.workspaceModule.mockResolvedValue(undefined);
  const fetch = vi.fn();
  const api = createApiClient({ baseUrl: "https://api.example.test", fetch });
  await expect(workerLoop(api, { deviceId: newId("device"), once: true })).rejects.toThrow("@mos/worker-local");
  expect(fetch).not.toHaveBeenCalled();
});

test("fails a job whose media tool ran out of time with media_timeout and the setting to raise", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mos-worker-timeout-"));
  const job = stubJob();
  // The shape of MediaTimeout from @mos/media-engine; its message names the executable, which may be a local path.
  const timeout = Object.assign(new Error("C:\\tools\\ffmpeg.exe no terminó en 1200 s"), {
    name: "MediaTimeout", code: "media_timeout", timeoutMs: 1_200_000, setting: "MOS_DECODE_TIMEOUT_MS",
  });
  modules.workspaceModule.mockImplementation(async (name: string) => name === "@mos/worker-local"
    ? { runJob: async () => { throw timeout; } }
    : { Workspace: { open: async () => ({ dir, sources: async () => [], asset: async () => undefined }) } });
  const failures: unknown[] = [];
  const api = createApiClient({ baseUrl: "https://api.example.test", fetch: async (url, init) => {
    const { pathname } = new URL(String(url));
    if (pathname.endsWith("/claim")) return Response.json({ job });
    if (pathname.endsWith("/fail")) {
      failures.push(JSON.parse(String(init?.body)));
      return Response.json({ ...job, status: "failed" });
    }
    return Response.json({});
  } });
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    await workerLoop(api, { deviceId: newId("device"), once: true, types: ["proxy"] });
    expect(failures).toEqual([{ error: {
      code: "media_timeout", retryable: false,
      message: "El equipo enlazado no terminó de analizar el vídeo en 1200 s. Amplía MOS_DECODE_TIMEOUT_MS en ese equipo y vuelve a intentarlo.",
    } }]);
  } finally {
    error.mockRestore();
    modules.workspaceModule.mockReset();
    await rm(dir, { recursive: true, force: true });
  }
});

test("resolves originals only under a locally authorized source", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "mos-worker-test-"));
  try {
    const workspace = join(scratch, "workspace");
    const source = join(scratch, "source");
    await Promise.all([mkdir(workspace), mkdir(source)]);
    let originalPath = join(source, "original.mov");
    await writeFile(originalPath, "media fixture");
    const job = stubJob();
    modules.workspaceModule.mockResolvedValue({
      Workspace: {
        open: async () => ({
          dir: workspace,
          async sources() { return [{ path: source, addedAt: job.createdAt, readOnly: true }]; },
          async asset(id: string) {
            return MediaAsset.parse({
              id, businessId: job.businessId, sha256: "f".repeat(64), kind: "video", fileName: "original.mov",
              sizeBytes: 13, originalPath, probe: {}, importedAt: job.createdAt,
            });
          },
        }),
      },
    });
    const client = createApiClient({ baseUrl: "https://api.example.test", fetch: async () => new Response(null, { status: 404 }) });
    const { deps } = await prepareLocalJob(client, job, {
      signal: new AbortController().signal, onProgress() {},
    });
    expect((await deps.getAsset(String(job.input.assetId))).originalPath).toBe(originalPath);
    originalPath = join(scratch, "outside.mov");
    await writeFile(originalPath, "outside fixture");
    await expect(deps.getAsset(String(job.input.assetId))).rejects.toMatchObject({ code: "source_not_authorized" });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

test("downloads verified bytes inside the attempt and cleans up its remote source copies", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mos-remote-source-test-"));
  const job = stubJob();
  const assetId = String(job.input.assetId);
  const bytes = "remote media";
  const asset = MediaAsset.parse({
    id: assetId, businessId: job.businessId, sha256: createHash("sha256").update(bytes).digest("hex"),
    fileName: "clip.mov", sizeBytes: bytes.length, kind: "video", probe: {}, importedAt: job.createdAt, location: "remote-only",
  });
  const download = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(bytes));
  modules.workspaceModule.mockResolvedValue({ Workspace: { open: async () => ({
    dir, sources: async () => [], asset: async () => asset,
  }) } });
  const client = createApiClient({ baseUrl: "https://api.example.test", fetch: async (url, init) => {
    expect(new URL(String(url)).pathname).toBe("/v1/jobs/" + job.id + "/assets/" + assetId + "/source");
    expect(new Headers(init?.headers).get("X-Job-Attempt")).toBe("1");
    return Response.json({ asset, source: { location: "remote", url: "https://storage.example.test/file", expiresAt: job.createdAt } });
  } });
  const options = { signal: new AbortController().signal, onProgress() {} };
  try {
    const { deps } = await prepareLocalJob(client, job, options);
    const resolved = await deps.getAsset(assetId);
    expect(resolved.originalPath).toBe(join(dir, "jobs", job.id, "1", "sources", assetId + ".mov"));
    expect(await readFile(resolved.originalPath!, "utf8")).toBe(bytes);
    await deps.cleanupSources?.();
    await expect(readFile(resolved.originalPath!)).rejects.toMatchObject({ code: "ENOENT" });
    download.mockResolvedValueOnce(new Response("wrong bytes!"));
    const next = await prepareLocalJob(client, job, options);
    await expect(next.deps.getAsset(assetId)).rejects.toMatchObject({ code: "invalid_remote_source" });
    await next.deps.cleanupSources?.();
  } finally {
    download.mockRestore();
    await rm(dir, { recursive: true, force: true });
  }
});
