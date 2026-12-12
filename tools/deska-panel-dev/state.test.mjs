import assert from "node:assert/strict";
import { test } from "node:test";
import manifest from "../../apps/deska-panel/panel.json" with { type: "json" };
import { actionErrors, createStore, enqueueDecision, enqueueWebsiteBuild, execute, activeJobs, isActionAnswer, outcomeForCard, responseFits } from "../../apps/deska-panel/state.js";
import { reviewState } from "../../apps/deska-panel/views.js";
import { card, job, rules, snapshot, storyboardFiles, website } from "./fixtures.js";
import { toPanelTransport } from "../../packages/core/src/panel.ts";

function fixture(initial) {
  let persisted = initial;
  const storage = {
    async get() { return structuredClone(persisted); },
    async set(_key, value) { persisted = structuredClone(value); return true; },
  };
  const store = createStore(storage);
  const call = (action, input = {}, now) => store.transaction(state => execute(state, action, input, now));
  return { store, storage, call };
}

test("every action accepts valid input and rejects invalid input without writing", async () => {
  const { call, store, storage } = fixture();
  const { setSnapshot, upsertContents, setWebsite } = JSON.parse(JSON.stringify(toPanelTransport({
    ...snapshot, contents: [{ ...card, storyboardFiles }, snapshot.contents[1]],
  }, website)));
  const businessId = snapshot.business.id;
  const reference = { contentId: card.contentId, revision: card.revision };
  const requestId = "intake-test";
  const preview = { businessId, requestId, manifest: "a".repeat(64), total: 1, files: [{ name: "test.mov", sizeBytes: 120 }] };
  const batch = { businessId, requestId, label: "Lote", assetIds: [], total: 1, progress: 1, status: "completed" };
  const cases = {
    set_snapshot: [setSnapshot, { ...setSnapshot, business: { ...snapshot.business, id: "" } }],
    upsert_content: [{ ...upsertContents[0], businessId }, { ...card, videoFile: "media/\ud800.mp4" }],
    remove_content: [{ contentId: snapshot.contents[1].contentId, businessId }, { contentId: 1 }],
    set_job: [{ ...job, businessId }, { ...job, progress: 1.01 }],
    set_rules: [{ rules, businessId }, { rules: [{ ...rules[1], active: "false" }] }],
    set_calendar: [{ entries: snapshot.calendar, businessId }, { entries: [{ ...snapshot.calendar[0], date: 1 }] }],
    focus_content: [{ contentId: card.contentId, autoplay: false, businessId }, { contentId: card.contentId }],
    get_panel_state: [{}, { contents: [] }],
    get_pending_decisions: [{ businessId }, { businessId, afterDecisionId: 0 }],
    ack_decisions: [{ businessId, decisions: [] }, { businessId, decisions: [reference] }],
    get_website_request: [{}, { businessId }],
    set_website: [setWebsite, { ...setWebsite, posterFile: "https://example.com/image.jpg" }],
    set_intake_catalog: [{ businessId, campaigns: [], assets: [] }, { businessId, campaigns: [], assets: 1 }],
    set_intake_preview: [preview, { ...preview, files: false }],
    set_intake_batch: [batch, { ...batch, status: "unknown" }],
  };
  assert.deepEqual(Object.keys(cases).sort(), manifest.agent.actions.map(action => action.name).sort());
  for (const [action, [valid, invalid]] of Object.entries(cases)) {
    const before = await storage.get();
    const failure = (await call(action, invalid)).result;
    assert.equal(failure.error, "invalid", action);
    assert.match(actionErrors[failure.error], /datos no válidos/);
    assert.deepEqual(await storage.get(), before, action);
    assert.ok(isActionAnswer(action, failure) && responseFits(failure), action);
    if (action === "get_pending_decisions") {
      await store.transaction(state => enqueueDecision(state, reference, "approve"));
    }
    if (action === "ack_decisions") {
      const { result } = await call("get_pending_decisions", { businessId });
      valid.decisions.push({ ...reference, decisionId: result.decisions[0].decisionId, outcome: "applied" });
    }
    if (action === "get_website_request") {
      await store.transaction(state => enqueueWebsiteBuild(state, Date.parse(website.createdAt)));
    }
    if (action === "set_intake_preview") {
      await store.transaction(state => ({ next: { ...state, intakeRequest: { requestId } } }));
      assert.equal((await call(action, { ...preview, requestId: "stale" })).result.error, "conflict");
    }
    const { result } = await call(action, valid);
    assert.equal(result.error, undefined, action);
    assert.ok(isActionAnswer(action, result) && responseFits(result), action);
  }
  const { state } = await call("get_panel_state");
  assert.equal(state.rules[1].active, false);
  assert.equal(state.websiteRequest, null);
});

test("inventory thumbnails are optional and restricted to packaged media", async () => {
  const { call } = fixture();
  const withThumbnails = thumbnailFiles => ({ ...snapshot, inventory: { ...snapshot.inventory, thumbnailFiles } });
  assert.equal((await call("set_snapshot", withThumbnails(["media/../private.jpg"]))).result.error, "invalid");
  const { state } = await call("set_snapshot", withThumbnails(storyboardFiles));
  assert.deepEqual(state.inventory.thumbnailFiles, storyboardFiles);
  assert.equal((await call("set_snapshot", snapshot)).state.inventory.thumbnailFiles, undefined);
});

test("website requests persist and accept a local poster only for the current business", async () => {
  const { call, store, storage } = fixture();
  const businessId = snapshot.business.id;
  await call("set_snapshot", snapshot);
  const now = Date.parse("2026-03-01T10:00:00.000Z");
  await store.transaction(state => enqueueWebsiteBuild(state, now));
  const reloaded = createStore(storage);
  const pending = await reloaded.transaction(state => execute(state, "get_website_request", {}));
  assert.deepEqual(pending.result, { request: { businessId, requestedAt: new Date(now).toISOString() } });
  const website = { businessId, jobId: "job_site", createdAt: new Date(now + 1000).toISOString(), status: "completed",
    localPath: "C:/workspaces/fuoco/website/dist/index.html", posterFile: "media/website.jpg", sizeBytes: 123 };
  assert.equal((await call("set_website", { ...website, posterFile: "https://example.com/image.jpg" })).result.error, "invalid");
  assert.equal((await call("set_website", { ...website, businessId: "another-business" })).result.error, "invalid");
  assert.equal((await call("set_website", { ...website, createdAt: new Date(now - 1000).toISOString() })).state.websiteRequest.businessId, businessId);
  assert.equal((await call("set_website", website)).state.website.posterFile, website.posterFile);
  assert.deepEqual((await call("get_website_request")).result, {});
  assert.deepEqual((await call("set_snapshot", snapshot)).state.website, website);
  assert.equal((await call("set_snapshot", { ...snapshot, business: { ...snapshot.business, id: "another-business" } })).state.website, null);
});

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
  assert.equal(outcomeForCard(ack.state, card), "applied");
  assert.equal((await read()).result.decisions.length, 0);
  assert.deepEqual((await call("ack_decisions", { decisions: [reference] })).result, ack.result);
  assert.equal(reviewState((await call("set_snapshot", snapshot)).state, card), "applied");
  assert.equal(reviewState((await call("upsert_content", { ...card, updatedAt: "2026-12-11T13:00:00Z" })).state, card), "applied");
  assert.equal((await call("upsert_content", { ...card, revision: 3 })).state.decisionOutcomes.length, 0);
});

const resolve = (entry, outcome) => ({
  contentId: entry.contentId, revision: entry.revision, decisionId: entry.decisionId, outcome,
});
const businessId = snapshot.business.id;

test("partial batches advance past retryable failures and retain them for another pass", async () => {
  const { call, store } = fixture();
  const contents = Array.from({ length: 5 }, (_, i) => ({ ...card, contentId: "cnt_" + i }));
  await call("set_snapshot", { ...snapshot, contents });
  for (const card of contents) {
    await store.transaction(state => enqueueDecision(state, card, "request_changes", "\u0001".repeat(2000), false));
  }
  const { result } = await call("get_pending_decisions");
  const output = manifest.agent.actions.find(action => action.name === "get_pending_decisions").output;
  assert.equal(result.decisions.length, output.properties.decisions.maxItems);
  assert.ok(JSON.stringify(result).replaceAll("<", "\\u003c").length < 65_536);
  assert.equal(result.hasMore, true);
  const [accepted, outdated, missing, retry] = result.decisions;
  const input = { businessId, decisions: [resolve(accepted, "applied"), resolve(outdated, "stale"), resolve(missing, "not_found")] };
  const { state, result: ack } = await call("ack_decisions", input);
  assert.deepEqual(contents.slice(0, 4).map(card => reviewState(state, card)), ["applied", "stale", "not_found", "pending"]);
  assert.deepEqual((await call("ack_decisions", input)).result, ack);

  const next = await call("get_pending_decisions", { businessId, afterDecisionId: retry.decisionId });
  assert.deepEqual(next.result.decisions.map(entry => entry.contentId), [contents[4].contentId]);
  assert.equal(next.result.hasMore, false);
  await call("ack_decisions", { businessId, decisions: [resolve(next.result.decisions[0], "applied")] });
  const reread = await call("get_pending_decisions", { businessId });
  assert.deepEqual(reread.result.decisions, [retry]);
});

test("superseded or closed reviews leave the queue, while omitted cards remain actionable", async () => {
  const { call, store } = fixture();
  const contents = Array.from({ length: 5 }, (_, i) => ({ ...card, contentId: "cnt_" + i }));
  await call("set_snapshot", { ...snapshot, contents });
  for (const card of contents) await store.transaction(state => enqueueDecision(state, card, "approve"));
  const [superseded, closed, omitted, removed, valid] = contents;
  const newer = { ...superseded, revision: card.revision + 1 };
  await call("set_snapshot", { ...snapshot, contents: [newer, { ...closed, status: "approved" }, removed, valid] });
  await call("remove_content", { contentId: removed.contentId, businessId });
  assert.equal((await call("upsert_content", superseded)).result.error, "conflict");
  const { result } = await call("get_pending_decisions");
  assert.deepEqual(result.decisions.map(entry => entry.contentId), [omitted, removed, valid].map(card => card.contentId));
  assert.equal(result.hasMore, false);
  const queued = await store.transaction(state => enqueueDecision(state, newer, "approve"));
  assert.equal(queued.result.ok, true);
});

test("scoped reads, acknowledgements and delayed updates cannot touch another business", async () => {
  const { call, store, storage } = fixture();
  await call("set_snapshot", snapshot);
  await store.transaction(state => enqueueDecision(state, card, "request_changes", "Solo para el primer negocio.", false));
  const first = (await call("get_pending_decisions", { businessId })).result.decisions[0];
  await call("focus_content", { businessId, contentId: card.contentId, autoplay: false });

  const other = { ...snapshot, business: { ...snapshot.business, id: "biz_other" } };
  const switched = await call("set_snapshot", other);
  assert.equal(switched.state.focusedId, null);
  assert.equal(switched.state.tab, "home");
  assert.equal(reviewState(switched.state, card), undefined);
  const summary = await call("get_panel_state");
  assert.equal(summary.result.businessId, other.business.id);
  assert.equal(summary.result.counts.pendingDecisions, 0);
  assert.equal((await call("get_pending_decisions", { businessId })).result.error, "conflict");
  assert.equal((await store.transaction(state => enqueueDecision(state, card, "approve", undefined, undefined, businessId))).result.error, "conflict");
  assert.equal((await call("upsert_content", { ...card, businessId, status: "approved" })).result.error, "conflict");

  await store.transaction(state => enqueueDecision(state, card, "approve"));
  const ack = { businessId, decisions: [resolve(first, "applied")] };
  assert.equal((await call("ack_decisions", ack)).result.error, "conflict");
  assert.equal((await call("ack_decisions", { decisions: [{ contentId: card.contentId, revision: card.revision }] })).result.error, "conflict");
  const second = (await call("get_pending_decisions")).result;
  assert.equal(second.businessId, other.business.id);
  assert.equal(second.decisions[0].decision, "approve");
  assert.notEqual(second.decisions[0].decisionId, first.decisionId);

  const restored = createStore(storage);
  const back = await restored.transaction(state => execute(state, "set_snapshot", snapshot));
  assert.equal(reviewState(back.state, card), "pending");
  assert.deepEqual((await call("get_pending_decisions", { businessId })).result.decisions, [first]);
  assert.equal((await call("ack_decisions", ack)).result.ok, true);
  await call("set_snapshot", other);
  assert.deepEqual((await call("get_pending_decisions")).result, second);
});

test("terminal rejection reopens the form for a new attempt and delayed ACK cannot resolve that attempt", async () => {
  const { call, store, storage } = fixture();
  await call("set_snapshot", snapshot);
  await store.transaction(state => enqueueDecision(state, card, "approve"));
  const [entry] = (await call("get_pending_decisions")).result.decisions;
  const rejection = { businessId, decisions: [resolve(entry, "rejected")] };
  await call("ack_decisions", rejection);
  const restored = createStore(storage);
  const { state } = await restored.transaction();
  assert.equal(reviewState(state, card), "rejected");
  assert.equal((await call("get_pending_decisions")).result.decisions.length, 0);
  await restored.transaction(state => enqueueDecision(state, card, "request_changes", "Un nuevo intento.", false));
  const [retried] = (await call("get_pending_decisions")).result.decisions;
  assert.ok(retried.decisionId > entry.decisionId);
  assert.equal((await call("ack_decisions", rejection)).result.ok, true);
  assert.equal((await call("ack_decisions", { decisions: [{ contentId: card.contentId, revision: card.revision }] })).result.error, "conflict");
  assert.equal((await call("ack_decisions", { businessId, decisions: [resolve(retried, "applied"), resolve(retried, "stale")] })).result.error, "invalid");
  assert.deepEqual((await call("get_pending_decisions")).result.decisions, [retried]);
  assert.equal((await call("ack_decisions", { businessId, decisions: [resolve(retried, "applied")] })).result.ok, true);
});

test("legacy persisted decisions are scoped only when their business can be inferred", async () => {
  const legacy = { contentId: card.contentId, revision: card.revision, decision: "approve", at: card.updatedAt };
  const { call, store, storage } = fixture({
    ...snapshot, serial: 3, pendingDecisions: [legacy, { ...legacy, contentId: "cnt_unknown" }],
  });
  const first = (await call("get_pending_decisions")).result;
  assert.equal(first.businessId, businessId);
  assert.deepEqual(first.decisions, [{ ...legacy, decisionId: 4 }]);
  assert.equal((await call("get_panel_state")).result.unassignedDecisions, 1);
  await store.transaction(state => execute(state, "focus_content", { contentId: card.contentId, autoplay: false }));
  const restored = createStore(storage);
  assert.deepEqual((await restored.transaction(state => execute(state, "get_pending_decisions", {}))).result, first);
});

test("a failed storage write leaves the previous queue intact and a retry is persisted", async () => {
  const { call, storage } = fixture();
  await call("set_snapshot", snapshot);
  const store = createStore({
    get: storage.get, set: async () => false,
  });
  await assert.rejects(store.transaction(state => enqueueDecision(state, card, "approve")));
  assert.equal((await call("get_panel_state")).result.counts.pendingDecisions, 0);
  const restored = createStore(storage);
  assert.equal((await restored.transaction(state => enqueueDecision(state, card, "approve"))).result.ok, true);
  assert.equal((await call("get_panel_state")).result.counts.pendingDecisions, 1);
});

test("older updates cannot replace the current revision or clear its focused view and media", async () => {
  const { call } = fixture();
  await call("set_snapshot", snapshot);
  await call("focus_content", { contentId: card.contentId, autoplay: false });
  await call("upsert_content", { ...card, storyboardFiles });
  const repeated = await call("set_snapshot", snapshot);
  assert.deepEqual(repeated.state.contents[0].storyboardFiles, storyboardFiles);
  assert.equal((await call("upsert_content", { ...card, updatedAt: "2026-12-11T11:00:00Z" })).result.error, "conflict");
  assert.equal((await call("set_snapshot", { ...snapshot, updatedAt: "2026-12-11T11:00:00Z" })).result.error, "conflict");
  await call("upsert_content", { ...card, revision: 3 });
  const delayedCard = await call("set_snapshot", { ...snapshot, updatedAt: "2026-12-11T13:00:00Z" });
  assert.equal(delayedCard.state.focusedId, card.contentId);
  assert.equal(delayedCard.state.contents[0].revision, 3);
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

test("set_rules validates local attachment paths and resets attachments on business switch", async () => {
  const { call } = fixture();
  await call("set_snapshot", snapshot);
  const bad = await call("set_rules", {
    businessId,
    rules: snapshot.rules,
    attachments: [{ ruleId: snapshot.rules[0].id, kind: "do", file: "https://example.com/img.png" }],
  });
  assert.equal(bad.result.ok, false);
  assert.equal(bad.result.error, "invalid");

  const ok = await call("set_rules", {
    businessId,
    rules: snapshot.rules,
    attachments: [
      { id: "att_1", ruleId: snapshot.rules[0].id, kind: "do", file: "media/review-poster.jpg", caption: "Así sí" },
    ],
  });
  assert.equal(ok.result.ok, true);
  assert.equal(ok.state.ruleAttachments.length, 1);

  const switched = await call("set_snapshot", {
    ...snapshot,
    business: { id: "biz_other", name: "Otro", isExample: false },
  });
  assert.equal(switched.result.ok, true);
  assert.deepEqual(switched.state.ruleAttachments, []);
});

test("style count and per-piece style metadata validate and reset on business switch", async () => {
  const { call } = fixture();
  const res = await call("set_snapshot", { ...snapshot, stylesCount: 2 });
  assert.equal(res.result.ok, true);
  assert.equal(res.state.stylesCount, 2);
  assert.equal(res.state.contents[0].styleName, card.styleName);
  const bad = await call("set_snapshot", { ...snapshot, stylesCount: -1 });
  assert.equal(bad.result.ok, false);
  assert.equal(bad.result.error, "invalid");
  const { stylesCount: _omit, ...plainSnapshot } = snapshot;
  const switched = await call("set_snapshot", {
    ...plainSnapshot,
    business: { id: "biz_other", name: "Otro", isExample: false },
  });
  assert.equal(switched.result.ok, true);
  assert.equal(switched.state.stylesCount, 0);
});
