import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MediaAsset, newId } from "@mos/schemas";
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
