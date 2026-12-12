import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newId } from "@mos/schemas";
import { expect, test } from "vitest";
import { SyncClient, planBatches, type LocalChange, type WorkspaceAdapter } from "../src/index.ts";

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

test("sends a content with its new version and a confirmed date after it, beyond one push and whatever the queue order", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mos-sync-test-"));
  try {
    const businessId = newId("business");
    const contentId = newId("content");
    const revisionId = newId("revision");
    const calendar: LocalChange = {
      entity: "calendar", id: businessId, expectedVersion: 1,
      data: { businessId, entries: [{ contentId, status: "confirmed" }] },
    };
    const content = (inUseRevisionId?: string): LocalChange => ({ entity: "content", id: contentId, expectedVersion: 1, data: { id: contentId, inUseRevisionId } });
    const assets: LocalChange[] = Array.from({ length: 600 }, () => {
      const id = newId("asset");
      return { entity: "asset", id, expectedVersion: null, data: { id } };
    });
    const revision: LocalChange = { entity: "revision", id: revisionId, expectedVersion: null, data: { id: revisionId, contentId } };
    const preview: LocalChange = { entity: "deliverable", id: newId("deliverable"), expectedVersion: null, data: { revisionId, kind: "preview" } };

    // A stand-in for the API rules: a version pointer needs that version stored or in the same push, a confirmed date
    // needs a content with a version in use. A refused change is reported alone, as the API does.
    const stored = new Set<string>();
    const inUse = new Map<string, unknown>();
    const pushes: number[] = [];
    let offline = true;
    const fetch = async (input: string | URL | Request, init?: RequestInit) => {
      if (offline) throw new Error("offline");
      const url = new URL(String(input));
      if (!url.pathname.endsWith("/push")) return Response.json({ cursor: "2026-12-11T00:00:00.000Z", changes: [] });
      const { changes } = JSON.parse(String(init?.body)) as { changes: LocalChange[] };
      expect(changes.length).toBeLessThanOrEqual(500);
      pushes.push(changes.length);
      const sent = new Set(changes.map((change) => change.entity + ":" + change.id));
      const applied = [], conflicts = [];
      for (const change of changes) {
        const pointer = change.entity === "content" ? change.data.inUseRevisionId : undefined;
        const entry = change.entity === "calendar" ? (change.data.entries as { contentId: string }[])[0] : undefined;
        const refused = (typeof pointer === "string" && !stored.has("revision:" + pointer) && !sent.has("revision:" + pointer))
          || (entry && !(changes.find((other) => other.entity === "content" && other.id === entry.contentId)?.data.inUseRevisionId ?? inUse.get(entry.contentId)));
        if (refused) {
          conflicts.push({ entity: change.entity, id: change.id, current: null, reason: { code: "preview_required", message: "Sin vista previa" } });
          continue;
        }
        stored.add(change.entity + ":" + change.id);
        if (change.entity === "content") inUse.set(change.id, change.data.inUseRevisionId);
        applied.push({ entity: change.entity, id: change.id, version: (change.expectedVersion ?? 0) + 1 });
      }
      return Response.json({ applied, conflicts });
    };
    const adapter: WorkspaceAdapter = {
      async collectChanges() { return []; },
      async acknowledge() {},
      async applyRemoteChanges() { return []; },
    };
    const client = new SyncClient({ baseUrl: "https://api.example.test", token: "fake", businessId, queueFile: join(directory, "queue.json"), adapter, fetch });

    // The date and the content were queued first by a push that did not go out; the new version came later.
    await expect(client.push([calendar, content()])).rejects.toMatchObject({ code: "network_error" });
    offline = false;
    const result = await client.push([...assets, revision, preview, content(revisionId)]);

    expect(result.conflicts).toEqual([]);
    expect(result.applied).toHaveLength(604);
    expect(pushes).toEqual([500, 104]);
    expect(JSON.parse(await readFile(join(directory, "queue.json"), "utf8")).pending).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("keeps a content with its versions and files in one push and the calendar last", async () => {
  const change = (entity: LocalChange["entity"], id: string, data: Record<string, unknown> = {}): LocalChange => ({ entity, id, expectedVersion: null, data });
  const batches = planBatches([
    change("calendar", "biz"),
    change("content", "c1"),
    change("asset", "a1"), change("asset", "a2"), change("asset", "a3"),
    change("deliverable", "d1", { revisionId: "r1" }),
    change("revision", "r1", { contentId: "c1" }),
    change("campaign", "k1"),
  ], 4);
  expect(batches.map((batch) => batch.map(({ id }) => id))).toEqual([["a1", "a2", "a3", "k1"], ["c1", "r1", "d1", "biz"]]);
});
