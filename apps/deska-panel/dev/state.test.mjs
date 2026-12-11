import assert from "node:assert/strict";
import { test } from "node:test";
import manifest from "../panel.json" with { type: "json" };
import { createStore, enqueueDecision, execute, activeJobs } from "../state.js";
import { card, job, snapshot, storyboardFiles } from "./fixtures.js";

function fixture() {
  let persisted;
  const storage = {
    async get() { return structuredClone(persisted); },
    async set(_key, value) { persisted = structuredClone(value); },
  };
  const store = createStore(storage);
  const call = (action, input = {}, now) => store.transaction(state => execute(state, action, input, now));
  return { store, storage, call };
}

test("workspace actions, local paths and persisted focus", async () => {
  const { call, storage } = fixture();
  assert.equal((await call("set_snapshot", snapshot)).result.ok, true);
  assert.equal((await call("upsert_content", { ...card, storyboardFiles })).result.ok, true);
  assert.equal((await call("upsert_content", { ...card, videoFile: "media/%2e%2e/example.mp4" })).result.error, "invalid");
  assert.equal((await call("upsert_content", { ...card, revision: 1 })).result.error, "conflict");
  assert.equal((await call("set_snapshot", { ...snapshot, contents: [{ ...card, storyboardFiles }] })).result.error, "invalid");
  assert.equal((await call("focus_content", { contentId: "missing", autoplay: false })).result.error, "not_found");
  assert.equal((await call("focus_content", { contentId: card.contentId, autoplay: true })).autoplay, true);
  const reloaded = createStore(storage);
  const { state, result } = await reloaded.transaction(state => execute(state, "get_panel_state", {}));
  assert.equal(state.contents[0].storyboardFiles.length, 2);
  assert.deepEqual(result.focusedContent, { contentId: card.contentId, revision: card.revision });
  assert.equal((await call("set_rules", { rules: [] })).state.rules.length, 0);
  assert.equal((await call("set_calendar", { entries: [] })).state.calendar.length, 0);
  assert.equal((await call("remove_content", { contentId: card.contentId })).state.focusedId, null);
});

test("decision queue survives reload, rejects duplicate clicks and acks exact revisions", async () => {
  const { store, call, storage } = fixture();
  await call("set_snapshot", snapshot);
  const request = () => store.transaction(state => enqueueDecision(state, card, "request_changes", "Acorta el final.", true));
  const [first, duplicate] = await Promise.all([request(), request()]);
  assert.equal(first.result.ok, true);
  assert.equal(duplicate.result.error, "conflict");
  const restored = createStore(storage);
  const read = () => restored.transaction(state => execute(state, "get_pending_decisions", {}));
  const { decisions } = (await read()).result;
  assert.equal(decisions[0].learnRule, true);
  assert.equal(decisions[0].feedback, "Acorta el final.");
  await call("ack_decisions", { decisions: [{ contentId: card.contentId, revision: 1 }] });
  assert.equal((await read()).result.decisions.length, 1);
  const reference = { contentId: card.contentId, revision: card.revision };
  const ack = await call("ack_decisions", { decisions: [reference] });
  assert.deepEqual(ack.state.processing, [reference]);
  assert.equal((await read()).result.decisions.length, 0);
  assert.deepEqual((await call("ack_decisions", { decisions: [reference] })).result, ack.result);
  assert.deepEqual((await call("set_snapshot", snapshot)).state.processing, [reference]);
  assert.deepEqual((await call("upsert_content", { ...card, revision: 3 })).state.processing, []);
});

test("worst-case decision batch fits the read payload limit and drains across batches", async () => {
  const { call, store } = fixture();
  const contents = Array.from({ length: 5 }, (_, i) => ({ ...card, contentId: "cnt_" + i }));
  await call("set_snapshot", { ...snapshot, contents });
  for (const card of contents) {
    await store.transaction(state => enqueueDecision(state, card, "request_changes", "\u0001".repeat(2000), false));
  }
  const { result } = await call("get_pending_decisions");
  const output = manifest.agent.actions.find(action => action.name === "get_pending_decisions").output;
  assert.equal(result.decisions.length, output.properties.decisions.maxItems);
  assert.ok(JSON.stringify(result).length < 65_536);
  assert.equal(result.hasMore, true);
  await call("ack_decisions", {
    decisions: result.decisions.map(({ contentId, revision }) => ({ contentId, revision })),
  });
  assert.equal((await call("get_pending_decisions")).result.decisions.length, 1);
});

test("terminal job expiry is stable across duplicate updates", async () => {
  const { call } = fixture();
  await call("set_snapshot", snapshot, 1_000);
  const done = { ...job, status: "completed", progress: 1 };
  await call("set_job", done, 2_000);
  const { state } = await call("set_job", done, 10_000);
  assert.equal(activeJobs(state, 301_999).length, 1);
  assert.equal(activeJobs(state, 302_000).length, 0);
  const failed = await call("set_job", { ...job, status: "failed" }, 310_000);
  assert.equal(activeJobs(failed.state, 310_000).length, 1);
});
