import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join, parse } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectSourceFolder, previewSourceFolder, validateLocalSource } from "@mos/core";
import { Business, Job, PathPreviewResult, PathWorkerImportResult, newId, type MediaEngine } from "@mos/schemas";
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

test("reuses workspace derivatives on unchanged intake while preserving the manifest fence", async () => {
  const root = await realpath(await mkdtemp(fileURLToPath(new URL("../../../node_modules/mos-intake-cache-", import.meta.url))));
  vi.stubEnv("MOS_IMPORT_ROOTS", root);
  try {
    const source = join(root, "source");
    await mkdir(source);
    await writeFile(join(source, "one.mov"), "first clip");
    await writeFile(join(source, "two.mov"), "second clip");
    const business = Business.omit({ id: true, createdAt: true, updatedAt: true, version: true }).parse({ slug: "intake-cache", name: "Intake cache" });
    const ws = await Workspace.create({ business }, join(root, "workspaces"));
    const businessId = (await ws.business()).id;
    const manifest = (await inspectSourceFolder(source, false)).manifest;
    const job = (input: Record<string, unknown>) => {
      const stamp = new Date().toISOString();
      return Job.parse({ id: newId("job"), businessId, type: "import_path", input, status: "queued",
        idempotencyKey: randomUUID(), createdAt: stamp, updatedAt: stamp });
    };
    const counts = { probe: 0, proxy: 0, sheet: 0 };
    const engine = {
      probe: async (path: string) => {
        counts.probe++;
        const bytes = await readFile(path);
        return { sha256: createHash("sha256").update(bytes).digest("hex"), sizeBytes: bytes.length, kind: "video" as const,
          probe: { durationSec: 5, width: 720, height: 1280, hasAudio: false } };
      },
      makeProxy: async (asset: { id: string }, outDir: string) => {
        counts.proxy++;
        await mkdir(outDir, { recursive: true });
        const proxyPath = join(outDir, asset.id + ".mp4");
        const posterPath = join(outDir, asset.id + ".jpg");
        await writeFile(proxyPath, "proxy");
        await writeFile(posterPath, "poster");
        return { proxyPath, posterPath };
      },
      makeContactSheet: async (_asset: unknown, outPath: string) => {
        counts.sheet++;
        await mkdir(dirname(outPath), { recursive: true });
        await writeFile(outPath, "sheet");
        return { path: outPath, timestamps: [0] };
      },
    } as unknown as MediaEngine;
    const deps = { workspaceDir: ws.dir, getAsset: (id: string) => ws.asset(id), engine };
    const input = { path: source, deviceId: newId("device"), requestId: randomUUID(), recursive: false,
      phase: "import", manifest, proxies: true, contactSheets: true };
    const first = await runJob(job(input), deps) as { assets: unknown[] };
    const cachedPreview = await previewSourceFolder(await inspectSourceFolder(source, false), undefined, undefined, ws);
    expect(cachedPreview.files.every(({ durationSec }) => durationSec === 5)).toBe(true);
    const warm = await runJob(job(input), deps) as { assets: unknown[] };
    expect(first.assets).toHaveLength(2);
    expect(warm.assets).toHaveLength(2);
    expect(counts).toEqual({ probe: 2, proxy: 2, sheet: 2 });
    const originalOne = (await ws.assets()).find((asset) => asset.fileName === "one.mov")!;
    await writeFile(join(source, "one.mov"), "changed clip with a different digest");
    const changedScan = await inspectSourceFolder(source, false);
    const changed = await runJob(job({ ...input, manifest: changedScan.manifest }), deps) as { assets: unknown[] };
    const updatedOne = (await ws.assets()).find((asset) => asset.fileName === "one.mov" && asset.sha256 !== originalOne.sha256)!;
    expect(changed.assets).toHaveLength(2);
    expect(updatedOne.id).not.toBe(originalOne.id);
    expect(updatedOne.derived.proxyPath).toContain(updatedOne.id);
    expect(updatedOne.derived.proxyPath).not.toBe(originalOne.derived.proxyPath);
    expect(counts).toEqual({ probe: 3, proxy: 3, sheet: 3 });
    await writeFile(join(source, "three.mov"), "new clip");
    await expect(runJob(job(input), deps)).rejects.toThrow(/La carpeta cambi/);
    await rm(join(source, "two.mov"));
    await expect(runJob(job(input), deps)).rejects.toThrow(/La carpeta cambi/);
    const refreshed = await inspectSourceFolder(source, false);
    expect(refreshed.entries.map(({ name }) => name)).toEqual(["one.mov", "three.mov"]);
    const reconciled = await runJob(job({ ...input, manifest: refreshed.manifest }), deps) as { assets: unknown[] };
    expect(reconciled.assets).toHaveLength(2);
    // The intake identifies removed source files; it leaves their inventory records intact for existing revisions.
    expect(await ws.assets()).toHaveLength(4);
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
}, 20_000);
