import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newId } from "@mos/schemas";
import { expect, test } from "vitest";
import { SyncClient, type LocalChange, type WorkspaceAdapter } from "../src/index.ts";

test("skips push persistence and HTTP request when there are no pending changes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mos-sync-noop-test-"));
  try {
    let requests = 0;
    const adapter: WorkspaceAdapter = {
      async collectChanges() { return []; },
      async acknowledge() {},
      async applyRemoteChanges() { return []; },
    };
    const client = new SyncClient({
      baseUrl: "https://api.example.test", businessId: newId("business"),
      queueFile: join(directory, "queue.json"), adapter,
      fetch: async () => { requests++; return Response.json({ applied: [], conflicts: [] }); },
    });
    await expect(client.push()).resolves.toEqual({ applied: [], conflicts: [] });
    expect(requests).toBe(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("retries persisted changes after restart and shields conflicting local data from pulls", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mos-sync-test-"));
  try {
    const businessId = newId("business");
    const id = newId("asset");
    const change: LocalChange = { entity: "asset", id, expectedVersion: 1, data: { fileName: "local.mp4" } };
    const remote = { entity: change.entity, id, version: 2, data: { fileName: "remote.mp4" } };
    const stamp = "2026-12-11T00:00:00.000Z";
    const queueFile = join(directory, "queue.json");
    let phase = "offline";
    const adapter: WorkspaceAdapter = {
      async collectChanges() { return []; },
      async acknowledge(_business, applied) { expect(applied).toEqual([{ entity: "asset", id, version: 3, sent: { ...change, expectedVersion: 2 } }]); },
      async applyRemoteChanges(_business, items) { expect(items).toEqual([]); return []; },
    };
    const options = {
      baseUrl: "https://api.example.test", token: "fake", businessId, queueFile, adapter,
      fetch: async (input: string | URL | Request, init?: RequestInit) => {
        if (phase === "offline") throw new Error("offline");
        const url = new URL(String(input));
        if (url.pathname.endsWith("/push")) {
          const body = JSON.parse(String(init?.body));
          expect(body.changes[0]?.id).toBe(id);
          if (phase === "conflict") {
            expect(body.changes[0]?.expectedVersion).toBe(1);
            return Response.json({ applied: [], conflicts: [{ entity: "asset", id, current: remote }] });
          }
          expect(body.changes[0]?.expectedVersion).toBe(2);
          return Response.json({ applied: [{ entity: "asset", id, version: 3 }], conflicts: [] });
        }
        return Response.json({ cursor: stamp, changes: [remote] });
      },
    };
    await expect(new SyncClient(options).push([change])).rejects.toMatchObject({ code: "network_error" });
    expect(JSON.parse(await readFile(queueFile, "utf8")).pending).toEqual([change]);
    phase = "conflict";
    const restarted = new SyncClient(options);
    expect((await restarted.push()).conflicts).toHaveLength(1);
    expect((await restarted.pull()).conflicts).toHaveLength(1);
    expect(JSON.parse(await readFile(queueFile, "utf8")).cursor).toBeUndefined();
    phase = "resolved";
    expect((await restarted.push([{ ...change, expectedVersion: 2 }])).applied).toHaveLength(1);
    expect(JSON.parse(await readFile(queueFile, "utf8")).pending).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
