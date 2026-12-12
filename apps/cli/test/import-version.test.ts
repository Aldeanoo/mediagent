import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Job, UPLOAD_BLOCKERS, newId, type ImportedVersion } from "@mos/schemas";
import { createApiClient } from "@mos/sync";
import { expect, test, vi } from "vitest";
import { publishImport } from "../src/import-version.ts";
import { prepareLocalJob } from "../src/worker-context.ts";

const modules = vi.hoisted(() => ({ workspaceModule: vi.fn() }));
vi.mock("../src/modules.ts", () => modules);

const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const qa = (bytes: string) => ({ passed: true, checks: [], at: new Date().toISOString(), fileSha256: sha(bytes) });

test("downloads the uploaded video into the attempt, publishes its preview and keeps the upload as the final file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mos-cli-import-"));
  const businessId = newId("business");
  const sourceId = newId("deliverable");
  const bytes = "uploaded video bytes";
  const objectKey = `${businessId}/deliverable/${sourceId}/reel.mp4`;
  const now = new Date().toISOString();
  const job = Job.parse({
    id: newId("job"), businessId, type: "import_version", status: "processing", attempts: 1, idempotencyKey: "import", createdAt: now, updatedAt: now,
    input: { contentId: newId("content"), source: { location: "remote", objectKey }, fileName: "reel.mp4", sizeBytes: bytes.length, sha256: sha(bytes) },
  });
  modules.workspaceModule.mockResolvedValue({ Workspace: { open: async () => ({ dir, sources: async () => [], asset: async () => undefined }) } });
  const tickets: Array<{ query: string; body: { fileName: string; sizeBytes: number } }> = [];
  const client = createApiClient({ baseUrl: "https://api.example.test", fetch: async (url, init) => {
    const { pathname, search } = new URL(String(url));
    expect(new Headers(init?.headers).get("X-Job-Attempt")).toBe("1");
    if (pathname === "/v1/jobs/" + job.id + "/version-source") {
      return Response.json({ source: { location: "remote", url: "https://storage.example.test/upload", expiresAt: now } });
    }
    expect(pathname).toBe("/v1/businesses/" + businessId + "/uploads");
    const body = JSON.parse(String(init?.body));
    tickets.push({ query: search, body });
    const id = new URLSearchParams(search).get("id");
    return Response.json({ objectKey: `${businessId}/deliverable/${id}/${job.id}-1-${body.fileName}`, uploadUrl: "https://storage.example.test/put", expiresAt: now });
  } });
  // A storage PUT reads the whole body before it answers, as the real one does.
  const stored: string[] = [];
  const network = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    if (init?.method !== "PUT") return new Response(bytes);
    stored.push(await new Response(init.body).text());
    return new Response(null, { status: 200 });
  });
  try {
    const { deps } = await prepareLocalJob(client, job, { signal: new AbortController().signal, onProgress() {} });
    const { sourcePath, outDir } = await deps.getVersionSource!(job);
    expect(sourcePath).toBe(join(dir, "jobs", job.id, "1", "sources", "upload.mp4"));
    expect(outDir).toBe(join(dir, "jobs", job.id, "1"));
    expect(await readFile(sourcePath, "utf8")).toBe(bytes);

    const preview = "preview bytes";
    await writeFile(join(outDir, "preview.mp4"), preview);
    await writeFile(join(outDir, "poster.jpg"), "poster");
    const deliverable = (kind: "preview" | "final", content: string) => ({
      kind, location: "local" as const, mime: "video/mp4", width: 720, height: 1280, sizeBytes: content.length, sha256: sha(content), qa: qa(content),
    });
    const imported: ImportedVersion = {
      ok: true, sha256: sha(bytes), sizeBytes: bytes.length, probe: { videoCodec: "h264", hdr: null } as never, warnings: [], converted: false, remuxed: false,
      final: { outputPath: sourcePath, deliverable: deliverable("final", bytes) },
      preview: { outputPath: join(outDir, "preview.mp4"), deliverable: deliverable("preview", preview) },
      posterPath: join(outDir, "poster.jpg"), storyboardPaths: [join(outDir, "storyboard", "01.jpg")], commands: [],
    };
    const capped = { ...job, input: { ...job.input, maxFinalBytes: 10 } };
    await expect(publishImport(client, capped, { workspaceDir: deps.workspaceDir, outDir, imported }))
      .rejects.toMatchObject({ code: "storage_size_limit", retryable: false });
    expect(tickets).toEqual([]);

    const result = await publishImport(client, job, { workspaceDir: deps.workspaceDir, outDir, imported });
    const base = `jobs/${job.id}/1/`;
    expect(result).toMatchObject({
      converted: false, sourceCodec: "h264", posterPath: base + "poster.jpg", storyboardPaths: [base + "storyboard/01.jpg"],
      final: { id: sourceId, objectKey, sha256: sha(bytes), path: base + "final.mp4", location: "synced" },
      preview: { path: base + "preview.mp4", location: "synced", objectKey: expect.stringContaining(job.id + "-1-preview.mp4") },
    });
    // The upload is now this attempt's final file; the downloaded copy is gone.
    expect(await readFile(join(outDir, "final.mp4"), "utf8")).toBe(bytes);
    await expect(readFile(sourcePath)).rejects.toMatchObject({ code: "ENOENT" });
    expect(tickets.map(({ query, body }) => [new URLSearchParams(query).get("jobId"), body.fileName])).toEqual([
      [job.id, "poster.jpg"], [job.id, "preview.mp4"],
    ]);

    // A repackaged file is a new deliverable of this attempt, like a converted one.
    const remuxedBytes = "repackaged mp4 bytes";
    await writeFile(join(outDir, "final.mp4"), remuxedBytes);
    const remuxed = await publishImport(client, job, { workspaceDir: deps.workspaceDir, outDir, imported: {
      ...imported, remuxed: true, final: { outputPath: join(outDir, "final.mp4"), deliverable: deliverable("final", remuxedBytes) },
    } });
    expect(remuxed).toMatchObject({ converted: false, remuxed: true, final: { sha256: sha(remuxedBytes), location: "synced" } });
    expect(remuxed.final.id).not.toBe(sourceId);
    expect(remuxed.final.objectKey).toContain(job.id + "-1-final.mp4");
    expect(stored.at(-1)).toBe(remuxedBytes);

    await expect(publishImport(client, job, {
      workspaceDir: deps.workspaceDir, outDir, imported: { ok: false, sha256: sha(bytes), sizeBytes: 1, blockers: [UPLOAD_BLOCKERS.damaged], warnings: [] },
    })).rejects.toMatchObject({ code: "upload_rejected", message: UPLOAD_BLOCKERS.damaged.message, retryable: false });

    network.mockResolvedValueOnce(new Response("other bytes"));
    const next = await prepareLocalJob(client, { ...job, attempts: 1 }, { signal: new AbortController().signal, onProgress() {} });
    await expect(next.deps.getVersionSource!(job)).rejects.toMatchObject({ code: "invalid_remote_source" });
    await next.deps.cleanupSources?.();
  } finally {
    network.mockRestore();
    await rm(dir, { recursive: true, force: true });
  }
});
