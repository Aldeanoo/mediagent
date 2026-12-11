import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Brand, Business, Calendar, MediaAsset, Preferences, newId } from "@mos/schemas";
import { SyncClient, type RemoteChange } from "@mos/sync";
import { expect, test } from "vitest";
import { Workspace } from "../../../packages/workspace/src/index.ts";
import { createSyncAdapter } from "../src/workspace-adapter.ts";

test("sync preserves source paths and edits made after collecting a snapshot", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mos-adapter-test-"));
  try {
    const ws = await Workspace.create({
      business: {
        slug: "demo", name: "Local",
        isExample: true, location: {}, languages: { ui: "es", content: "it" },
        goals: [], channels: [], contact: { social: {} }, pending: [],
      },
    }, directory);
    const business = await ws.business();
    const { id } = business;
    const adapter = createSyncAdapter({ workspaceDir: directory });
    const originalPath = join(directory, "original.mov");
    const asset = MediaAsset.parse({
      id: newId("asset"), businessId: id, fileName: "original.mov", originalPath,
      sizeBytes: 500, kind: "video", sha256: "f".repeat(64), probe: {}, importedAt: business.createdAt,
      derived: { proxyPath: "inventory/proxies/local.mp4" },
    });
    await ws.upsertAssets([asset]);
    const initial = await adapter.collectChanges(id);
    const sent = initial.find((change) => change.id === asset.id)!;
    expect(sent.data).toMatchObject({ location: "local", derived: {} });
    expect(sent.data.originalPath).toBeUndefined();
    await ws.updateAsset(asset.id, (current) => ({ ...current, fileName: "edited.mov" }));
    await adapter.acknowledge(id, [{ ...sent, sent, version: 1 }]);
    const [edit] = (await adapter.collectChanges(id)).filter(({ entity }) => entity === "asset");
    expect(edit).toMatchObject({ expectedVersion: 1, data: { fileName: "edited.mov" } });
    // The echo of the acknowledged snapshot must neither revert the edit nor raise a conflict.
    expect(await adapter.applyRemoteChanges(id, [{ ...sent, version: 1 }])).toEqual([]);
    const remote = { entity: "asset" as const, id: asset.id, version: 2, data: { ...sent.data, fileName: "remote.mov" } };
    expect(await adapter.applyRemoteChanges(id, [remote])).toHaveLength(1);
    expect((await ws.asset(asset.id)).fileName).toBe("edited.mov");
    await ws.updateAsset(asset.id, (current) => ({ ...current, fileName: asset.fileName }));
    expect(await adapter.applyRemoteChanges(id, [remote])).toEqual([]);
    expect(await ws.asset(asset.id)).toMatchObject({
      fileName: "remote.mov", originalPath, derived: { proxyPath: "inventory/proxies/local.mp4" },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("resolves first-sync conflicts against explicit versions and keeps remote keys and local originals", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mos-first-sync-test-"));
  try {
    const business = Business.parse({
      id: newId("business"), slug: "first-sync", name: "Local", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    const { id } = business;
    const ws = await Workspace.create({ business }, directory);
    const assetId = newId("asset");
    const originalPath = join(directory, "original.wav");
    await writeFile(originalPath, "untouched");
    const localAsset = MediaAsset.parse({
      id: assetId, businessId: id, fileName: "original.wav", sha256: "f".repeat(64), sizeBytes: 9,
      importedAt: business.createdAt, kind: "audio", originalPath, probe: {},
      analysis: { by: "agent", at: business.createdAt, description: "Local" },
      pairedAssetId: newId("asset"),
    });
    await ws.upsertAssets([localAsset]);
    const { originalPath: _path, pairedAssetId, ...remoteAsset } = localAsset;
    const objectKey = [id, "asset", assetId, localAsset.fileName].join("/");
    const changes: RemoteChange[] = [
      { entity: "business", id, version: 3, data: { ...business, name: "Remoto" } },
      { entity: "brand", id, version: 2, data: Brand.parse({ businessId: id }) },
      { entity: "preferences", id, version: 2, data: Preferences.parse({ businessId: id }) },
      { entity: "asset", id: assetId, version: 4, data: { ...remoteAsset, analysis: undefined, objectKey, location: "remote-only" } },
      { entity: "calendar", id, version: 2, data: Calendar.parse({ businessId: id }) },
    ];
    const adapter = createSyncAdapter({ workspaceDir: directory });
    const sync = new SyncClient({
      adapter, workspaceAuthoritative: true, baseUrl: "https://api.example.test", businessId: id, queueFile: join(directory, "queue.json"),
      fetch: async (url, init) => {
        const request = new URL(String(url));
        if (request.pathname.endsWith("/push")) {
          const { changes: sent } = JSON.parse(String(init?.body));
          expect(sent).toHaveLength(1);
          expect(sent[0]).toMatchObject({ id: assetId, expectedVersion: 4, data: { objectKey, analysis: localAsset.analysis, pairedAssetId } });
          expect(sent[0].data.originalPath).toBeUndefined();
          changes[3] = { entity: "asset", id: assetId, version: 5, data: sent[0].data };
          return Response.json({ applied: [{ entity: "asset", id: assetId, version: 5 }], conflicts: [] });
        }
        const page = request.searchParams.has("page");
        return Response.json({ cursor: business.updatedAt, changes: page ? changes.slice(3) : changes.slice(0, 3), nextPage: page ? undefined : "fixture-page" });
      },
    });
    const conflicts = (await sync.sync()).pull.conflicts;
    expect(conflicts.map(({ entity }) => entity)).toEqual(["business", "asset"]);
    await expect(sync.resolve({ entity: "business", id, version: 2, choice: "remote" })).rejects.toThrow("versión remota cambió");
    await sync.resolve({ entity: "business", id, version: 3, choice: "remote" });
    await sync.resolve({ entity: "asset", id: assetId, version: 4, choice: "local" });
    const result = await sync.sync();
    expect(result.push.applied).toEqual([{ entity: "asset", id: assetId, version: 5 }]);
    expect(result.pull.conflicts).toEqual([]);
    expect((await ws.business()).name).toBe("Remoto");
    expect(await ws.asset(assetId)).toMatchObject({ originalPath, objectKey, location: "synced", analysis: localAsset.analysis, pairedAssetId });
    expect(await readFile(originalPath, "utf8")).toBe("untouched");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
