import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join, parse } from "node:path";
import { fileURLToPath } from "node:url";
import { validateLocalSource } from "@mos/core";
import { Business, Job, PathPreviewResult, PathWorkerImportResult, newId } from "@mos/schemas";
import { Workspace } from "@mos/workspace";
import { expect, test, vi } from "vitest";
import { runJob } from "../src/index.ts";

function wave(frequency: number) {
  const rate = 8000;
  const bytes = Buffer.alloc(44 + rate * 2);
  bytes.write("RIFF");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(rate * 2, 40);
  for (let index = 0; index < rate; index++) bytes.writeInt16LE(Math.round(512 * Math.sin(index * frequency / rate)), 44 + index * 2);
  return bytes;
}

test("previews and indexes a temporary source without copying originals, fencing changed manifests", async () => {
  const root = await realpath(await mkdtemp(fileURLToPath(new URL("../../../node_modules/mos-intake-", import.meta.url))));
  vi.stubEnv("MOS_IMPORT_ROOTS", root);
  try {
    const source = join(root, "source");
    const nested = join(source, "nested");
    await mkdir(nested, { recursive: true });
    const first = join(source, "uno.wav");
    const second = join(nested, "dos.wav");
    await writeFile(first, wave(440));
    await writeFile(second, wave(880));
    await writeFile(join(source, "ignored.txt"), "not media");
    const business = Business.omit({ id: true, createdAt: true, updatedAt: true, version: true }).parse({ slug: "intake-test", name: "Intake test" });
    const ws = await Workspace.create({ business }, join(root, "workspaces"));
    const businessId = (await ws.business()).id;
    const base = { path: source, deviceId: newId("device"), requestId: randomUUID() };
    const job = (input: Record<string, unknown>) => {
      const stamp = new Date().toISOString();
      return Job.parse({ id: newId("job"), businessId, type: "import_path", input, status: "queued",
        idempotencyKey: randomUUID(), createdAt: stamp, updatedAt: stamp });
    };
    const deps = { workspaceDir: ws.dir, getAsset: (id: string) => ws.asset(id) };
    expect(await ws.sources()).toEqual([]);
    const shallow = PathPreviewResult.parse(await runJob(job({ ...base, phase: "preview", recursive: false }), deps));
    expect(shallow.files).toEqual([{ name: "uno.wav", sizeBytes: 16044, durationSec: 1 }]);
    const preview = PathPreviewResult.parse(await runJob(job({ ...base, phase: "preview", recursive: true }), deps));
    expect(preview.files.map(({ name }) => name).sort()).toEqual(["nested/dos.wav", "uno.wav"]);
    expect(await ws.assets()).toEqual([]);
    const confirm = { ...base, phase: "import", recursive: true, manifest: preview.manifest, proxies: false, contactSheets: false };
    const result = PathWorkerImportResult.parse(await runJob(job(confirm), deps));
    expect(result.assets).toHaveLength(2);
    expect(result.assets).toEqual(expect.arrayContaining([expect.objectContaining({
      fileName: "uno.wav", sha256: createHash("sha256").update(wave(440)).digest("hex"), kind: "audio",
    })]));
    expect(result.assets.every((asset) => !("originalPath" in asset))).toBe(true);
    expect(await ws.sources()).toEqual([expect.objectContaining({ path: source, readOnly: true })]);
    expect(await readFile(first)).toEqual(wave(440));
    expect(await readFile(second)).toEqual(wave(880));
    const retry = PathWorkerImportResult.parse(await runJob(job(confirm), deps));
    expect(retry.assets.map(({ id }) => id)).toEqual(result.assets.map(({ id }) => id));
    await writeFile(second, wave(441));
    await expect(runJob(job(confirm), deps)).rejects.toThrow("La carpeta cambió");

    await expect(validateLocalSource("relative-lot")).rejects.toThrow("ruta absoluta");
    await expect(validateLocalSource(source + "/../source")).rejects.toThrow("ruta absoluta");
    await expect(validateLocalSource(dirname(root))).rejects.toThrow("carpeta protegida");
    // A drive root (C:\) is "protected"; the POSIX root "/" is already rejected by the path schema.
    await expect(validateLocalSource(parse(root).root)).rejects.toThrow(
      process.platform === "win32" ? "carpeta protegida" : "ruta absoluta",
    );
    await expect(validateLocalSource(first)).rejects.toThrow("carpeta o archivo multimedia regular");
    await expect(validateLocalSource(join(root, "missing"))).rejects.toThrow("no existe");
    const system = process.platform === "win32" ? join(parse(root).root, "Windows") : "/etc";
    vi.stubEnv("MOS_IMPORT_ROOTS", parse(root).root);
    await expect(validateLocalSource(system)).rejects.toThrow("carpeta protegida");
    vi.stubEnv("MOS_IMPORT_ROOTS", root);
    const alias = join(root, "alias");
    await symlink(source, alias, "junction");
    await expect(validateLocalSource(alias)).rejects.toThrow("carpeta protegida");
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
}, 20_000);
