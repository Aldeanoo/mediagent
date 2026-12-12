import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newId } from "@mos/schemas";
import { expect, test } from "vitest";
import { SyncClient, planBatches, type LocalChange, type WorkspaceAdapter } from "../src/index.ts";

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

/**
 * A stand-in for the API push rules, in its order and inside one transaction: a version needs its content stored, a file
 * needs its version stored, a version pointer needs that version stored or in the same push and with a checked file, a
 * confirmed date needs a content with a version in use. A refused pointer or date is reported alone with its reason.
 */
function fakeApi(...seed: LocalChange[]) {
  const key = (change: { entity: string; id: string }) => change.entity + ":" + change.id;
  const order = ["business", "brand", "preferences", "asset", "campaign", "content", "revision", "deliverable", "job", "calendar", "rule"];
  const stored = new Map(seed.map((change) => [key(change), change]));
  const pushes: string[][] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    if (!new URL(String(input)).pathname.endsWith("/push")) return Response.json({ cursor: "2026-12-11T00:00:00.000Z", changes: [] });
    const { changes } = JSON.parse(String(init?.body)) as { changes: LocalChange[] };
    expect(changes.length).toBeLessThanOrEqual(500);
    pushes.push(changes.map(key));
    const sent = new Map(changes.map((change) => [key(change), change]));
    const refused = new Map<string, { code: string; message: string }>();
    const latest = (entity: string, id: unknown) => {
      const ref = entity + ":" + String(id);
      return refused.has(ref) ? stored.get(ref) : sent.get(ref) ?? stored.get(ref);
    };
    const sorted = changes.toSorted((a, b) => order.indexOf(a.entity) - order.indexOf(b.entity));
    for (const change of sorted) {
      if (change.entity === "content") {
        for (const pointer of [change.data.inUseRevisionId, change.data.pendingUseRevisionId]) {
          if (pointer === undefined) continue;
          const revision = latest("revision", pointer);
          if (!revision || revision.data.blocked) refused.set(key(change), { code: "preview_required", message: "Sin vista previa" });
        }
      }
      if (change.entity === "calendar") {
        for (const entry of change.data.entries as { contentId: string }[]) {
          if (!latest("content", entry.contentId)?.data.inUseRevisionId) refused.set(key(change), { code: "invalid_input", message: "Sin versión en uso" });
        }
      }
    }
    const written = new Map<string, LocalChange>();
    const has = (entity: string, id: unknown) => written.has(entity + ":" + String(id)) || stored.has(entity + ":" + String(id));
    const applied = [], conflicts = [];
    for (const change of sorted) {
      const reason = refused.get(key(change));
      if (reason) {
        conflicts.push({ entity: change.entity, id: change.id, current: null, reason });
        continue;
      }
      if ((change.entity === "revision" && !has("content", change.data.contentId))
        || (change.entity === "deliverable" && !has("revision", change.data.revisionId))) {
        return Response.json({ error: { code: "not_found", message: "No se encontró el recurso." } }, { status: 404 });
      }
      written.set(key(change), change);
      applied.push({ entity: change.entity, id: change.id, version: (change.expectedVersion ?? 0) + 1 });
    }
    for (const [ref, change] of written) stored.set(ref, change);
    return Response.json({ applied, conflicts });
  };
  return { fetch, pushes, stored };
}

async function withClient(fetch: typeof globalThis.fetch, run: (client: SyncClient, queueFile: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "mos-sync-test-"));
  try {
    const queueFile = join(directory, "queue.json");
    const adapter: WorkspaceAdapter = {
      async collectChanges() { return []; },
      async acknowledge() {},
      async applyRemoteChanges() { return []; },
    };
    await run(new SyncClient({ baseUrl: "https://api.example.test", token: "fake", businessId: newId("business"), queueFile, adapter, fetch }), queueFile);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const record = (entity: "asset" | "content" | "revision" | "deliverable" | "job" | "calendar", data: Record<string, unknown> = {}, expectedVersion: number | null = null): LocalChange => {
  const id = newId(entity === "calendar" ? "business" : entity);
  return { entity, id, expectedVersion, data: { id, ...data } };
};
const pending = async (queueFile: string) => (JSON.parse(await readFile(queueFile, "utf8")).pending as LocalChange[]).map(({ id }) => id);

test("keeps sending the other batches when the API refuses a change on its own", async () => {
  const assets = Array.from({ length: 450 }, () => record("asset"));
  // Stored on the server and now pointing at a new version without a checked file: refused alone.
  const refusedContent = record("content", {}, 1);
  const blocked = record("revision", { contentId: refusedContent.id, blocked: true });
  refusedContent.data.inUseRevisionId = blocked.id;
  // A content with 60 new versions, which no longer fits in the first push, and a date confirmed on it.
  const content = record("content", {}, 1);
  const versions = Array.from({ length: 60 }, () => record("revision", { contentId: content.id }));
  content.data.inUseRevisionId = versions.at(-1)!.id;
  const calendar = record("calendar", { entries: [{ contentId: content.id, status: "confirmed" }] });
  const api = fakeApi({ ...refusedContent, data: { id: refusedContent.id } }, { ...content, data: { id: content.id } });

  await withClient(api.fetch, async (client, queueFile) => {
    const result = await client.push([...assets, refusedContent, blocked, content, ...versions, calendar]);

    expect(api.pushes.map((batch) => batch.length)).toEqual([452, 62]);
    expect(result.applied).toHaveLength(513);
    expect(result.conflicts).toEqual([{ entity: "content", id: refusedContent.id, current: null, reason: { code: "preview_required", message: "Sin vista previa" } }]);
    expect(await pending(queueFile)).toEqual([refusedContent.id]);
    expect(api.stored.get("calendar:" + calendar.id)).toBeDefined();
  });
});

test("sends a new content with more versions than one push first with the versions it points at, so it converges", async () => {
  const content = record("content");
  const versions = Array.from({ length: 600 }, () => record("revision", { contentId: content.id }));
  // The version in use sits in the second half: split in queue order it would miss the push of its content.
  const chosen = versions.at(-1)!;
  content.data.inUseRevisionId = chosen.id;
  const files = [record("deliverable", { revisionId: versions[0]!.id }), record("deliverable", { revisionId: chosen.id })];
  const api = fakeApi();

  await withClient(api.fetch, async (client, queueFile) => {
    const result = await client.push([content, ...versions, ...files]);

    expect(result.conflicts).toEqual([]);
    expect(result.applied).toHaveLength(603);
    expect(api.pushes.map((batch) => batch.length)).toEqual([500, 103]);
    expect(api.pushes[0]!.slice(0, 3)).toEqual(["content:" + content.id, "revision:" + chosen.id, "deliverable:" + files[1]!.id]);
    expect(await pending(queueFile)).toEqual([]);
  });
});

test("holds back the rest of a unit whose content the API refused and still sends the other units", async () => {
  const content = record("content", {}, 1);
  const versions = Array.from({ length: 600 }, () => record("revision", { contentId: content.id }));
  const blocked = record("revision", { contentId: content.id, blocked: true });
  content.data.inUseRevisionId = blocked.id;
  const files = versions.map((version) => record("deliverable", { revisionId: version.id }));
  // A record sent after every content, in a push of its own.
  const job = record("job");
  const api = fakeApi({ ...content, data: { id: content.id } });

  await withClient(api.fetch, async (client, queueFile) => {
    const result = await client.push([content, blocked, ...versions, ...files, job]);

    // The first push carries the content, its chosen version and 498 others; the rest of the refused unit waits with it.
    expect(api.pushes.map((batch) => batch.length)).toEqual([500, 1]);
    expect(api.pushes[1]).toEqual(["job:" + job.id]);
    expect(result.conflicts.map(({ id, reason }) => [id, reason?.code])).toEqual([[content.id, "preview_required"]]);
    expect(await pending(queueFile)).toHaveLength(1 + 102 + 600);
  });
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
