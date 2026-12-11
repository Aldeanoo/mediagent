import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Job, MediaAsset, newId } from "@mos/schemas";
import { expect, test, vi } from "vitest";
import { createApiClient } from "@mos/sync";
import { workerLoop } from "../src/worker.ts";
import { prepareLocalJob } from "../src/worker-context.ts";

const modules = vi.hoisted(() => ({ workspaceModule: vi.fn() }));
vi.mock("../src/modules.ts", () => modules);

function stubJob() {
  const now = new Date().toISOString();
  return Job.parse({
    id: newId("job"), businessId: newId("business"), type: "proxy", status: "processing", attempts: 1,
    input: { assetId: newId("asset") }, idempotencyKey: "test", createdAt: now, updatedAt: now,
  });
}

test("reports a missing worker handler to the API", async () => {
  const job = stubJob();
  const calls: string[] = [];
  modules.workspaceModule.mockResolvedValue(undefined);
  const api = createApiClient({
    baseUrl: "https://api.example.test",
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname;
      calls.push(path);
      if (path === "/v1/worker/claim") return Response.json({ job });
      expect(new Headers(init?.headers).get("X-Job-Attempt")).toBe("1");
      const { error } = JSON.parse(String(init?.body));
      expect(error).toMatchObject({ code: "handler_missing", retryable: false });
      return Response.json({ ...job, status: "failed", error });
    },
  });
  const diagnostic = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    await workerLoop(api, { deviceId: newId("device"), once: true });
    expect(calls).toEqual(["/v1/worker/claim", "/v1/jobs/" + job.id + "/fail"]);
  } finally {
    diagnostic.mockRestore();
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
    const { deps } = await prepareLocalJob(createApiClient({ baseUrl: "https://api.example.test" }), job, {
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
