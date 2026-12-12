import assert from "node:assert/strict";
import { test } from "node:test";
import manifest from "../../apps/deska-panel/panel.json" with { type: "json" };
import { actionErrors, canCreateVersion, canRework, changesBase, createStore, dashboardSummary, enqueueDecision, enqueueUpload, enqueueWebsiteBuild, execute, activeJobs, highQualityFailed, isActionAnswer, outcomeForCard, responseFits } from "../../apps/deska-panel/state.js";
import { homeModel, reviewState, statusFlow } from "../../apps/deska-panel/views.js";
import { card, dashboardSnapshot, job, realSnapshot, rules, snapshot, storyboardFiles, website } from "./fixtures.js";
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
      await store.transaction(state => enqueueDecision(state, reference, "use_revision"));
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
  // The changes keep the version number when they rework it, so a newer card closes the notice.
  assert.equal(reviewState((await call("upsert_content", { ...card, updatedAt: "2026-12-11T13:00:00Z" })).state, card), undefined);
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
  // Three per page: an upload path and a full feedback must both fit in Deska's 64 KiB answer.
  const [accepted, outdated, retry] = result.decisions;
  const input = { businessId, decisions: [resolve(accepted, "applied"), resolve(outdated, "stale")] };
  const { state, result: ack } = await call("ack_decisions", input);
  assert.deepEqual(contents.slice(0, 3).map(card => reviewState(state, card)), ["applied", "stale", "pending"]);
  assert.deepEqual((await call("ack_decisions", input)).result, ack);

  const next = await call("get_pending_decisions", { businessId, afterDecisionId: retry.decisionId });
  const [missing, last] = next.result.decisions;
  assert.deepEqual([missing.contentId, last.contentId], [contents[3].contentId, contents[4].contentId]);
  assert.equal(next.result.hasMore, false);
  const answered = await call("ack_decisions", { businessId, decisions: [resolve(missing, "not_found"), resolve(last, "applied")] });
  assert.deepEqual(contents.map(card => reviewState(answered.state, card)), ["applied", "stale", "pending", "not_found", "applied"]);
  const reread = await call("get_pending_decisions", { businessId });
  assert.deepEqual(reread.result.decisions, [retry]);
});

test("superseded or closed reviews leave the queue, while omitted cards remain actionable", async () => {
  const { call, store } = fixture();
  const contents = Array.from({ length: 5 }, (_, i) => ({ ...card, contentId: "cnt_" + i }));
  await call("set_snapshot", { ...snapshot, contents });
  for (const card of contents) await store.transaction(state => enqueueDecision(state, card, "use_revision"));
  const [superseded, closed, omitted, removed, valid] = contents;
  const newer = { ...superseded, revision: card.revision + 1 };
  await call("set_snapshot", { ...snapshot, contents: [newer, { ...closed, status: "rendering" }, removed, valid] });
  await call("remove_content", { contentId: removed.contentId, businessId });
  assert.equal((await call("upsert_content", superseded)).result.error, "conflict");
  const { result } = await call("get_pending_decisions");
  assert.deepEqual(result.decisions.map(entry => entry.contentId), [omitted, removed, valid].map(card => card.contentId));
  assert.equal(result.hasMore, false);
  const queued = await store.transaction(state => enqueueDecision(state, newer, "use_revision"));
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
  assert.equal((await store.transaction(state => enqueueDecision(state, card, "use_revision", undefined, undefined, businessId))).result.error, "conflict");
  assert.equal((await call("upsert_content", { ...card, businessId, status: "rendering" })).result.error, "conflict");

  await store.transaction(state => enqueueDecision(state, card, "use_revision"));
  const ack = { businessId, decisions: [resolve(first, "applied")] };
  assert.equal((await call("ack_decisions", ack)).result.error, "conflict");
  assert.equal((await call("ack_decisions", { decisions: [{ contentId: card.contentId, revision: card.revision }] })).result.error, "conflict");
  const second = (await call("get_pending_decisions")).result;
  assert.equal(second.businessId, other.business.id);
  assert.equal(second.decisions[0].decision, "use_revision");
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
  await store.transaction(state => enqueueDecision(state, card, "use_revision"));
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
  // An approval saved before versions reaches the agent as the use of that version.
  assert.deepEqual(first.decisions, [{ ...legacy, decision: "use_revision", decisionId: 4 }]);
  assert.ok(isActionAnswer("get_pending_decisions", first));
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
  await assert.rejects(store.transaction(state => enqueueDecision(state, card, "use_revision")));
  assert.equal((await call("get_panel_state")).result.counts.pendingDecisions, 0);
  const restored = createStore(storage);
  assert.equal((await restored.transaction(state => enqueueDecision(state, card, "use_revision"))).result.ok, true);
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

// Local noon keeps "today" on the same calendar day in every time zone the suite runs in.
const noon = new Date(2026, 11, 11, 12).valueOf();

test("dashboard summary of an empty panel and of the real business without material", async () => {
  const { call, store } = fixture();
  const empty = dashboardSummary((await store.transaction()).state, noon);
  assert.deepEqual(empty, {
    material: { total: 0, videos: 0, photos: 0, minutes: 0, analyzed: 0, analyzedPercent: 0, thumbnailFiles: [] },
    contents: { total: 0, inUse: 0, toReview: [], statuses: [], latest: [] },
    jobs: { running: 0, recent: [] },
    calendar: { nextWeek: 0, upcoming: [] },
    rules: { active: 0, total: 0, preview: [] },
    decisions: { pending: 0 },
    website: { busy: false },
  });
  assert.deepEqual(statusFlow(empty.contents.statuses), []);

  const real = dashboardSummary((await call("set_snapshot", realSnapshot)).state, noon);
  assert.equal(real.material.total, 0);
  assert.equal(real.material.analyzedPercent, 0);
  assert.equal(real.contents.total, 0);
  assert.equal(real.jobs.running, 0);
  assert.equal(real.calendar.nextWeek, 0);
  assert.deepEqual([real.rules.active, real.rules.total], [5, 5]);
  assert.deepEqual(real.rules.preview, realSnapshot.rules.slice(0, 3));
});

test("dashboard summary aggregates material, pieces, jobs, calendar, rules and decisions", async () => {
  const { call, store } = fixture();
  const projection = dashboardSnapshot(noon);
  await call("set_snapshot", projection, noon);
  const { state } = await store.transaction(state => enqueueDecision(state, card, "use_revision"));
  const summary = dashboardSummary(state, noon);

  assert.deepEqual(summary.material, {
    total: 36, videos: 24, photos: 12, minutes: 46.5, analyzed: 27, analyzedPercent: 75, thumbnailFiles: storyboardFiles,
  });
  assert.equal(summary.contents.total, 8);
  assert.equal(summary.contents.inUse, 3, "pieces with a version in use, also while another one renders");
  // The first review already has a queued decision, so only the other one waits for the user.
  assert.deepEqual(summary.contents.toReview, ["cnt_fuoco_03"]);
  assert.deepEqual(summary.contents.latest.map(item => item.contentId), [card.contentId, "cnt_fuoco_05", "cnt_fuoco_02"]);
  assert.deepEqual(statusFlow(summary.contents.statuses), [
    { label: "Borrador", tone: "neutral", count: 1 },
    { label: "Generando", tone: "warning", count: 2 },
    { label: "Lista", tone: "review", count: 5 },
  ]);
  assert.equal(summary.jobs.running, 3);
  assert.deepEqual(summary.calendar.upcoming.map(entry => entry.contentId),
    ["cnt_fuoco_07", "cnt_fuoco_06", card.contentId, "cnt_fuoco_archivo", "cnt_fuoco_03"]);
  assert.equal(summary.calendar.nextWeek, 4);
  assert.deepEqual([summary.rules.active, summary.rules.total], [2, 3]);
  assert.deepEqual(summary.rules.preview.map(rule => rule.id), ["rul_fuoco_01", "rul_fuoco_03"]);
  assert.equal(summary.decisions.pending, 1);
  assert.equal(summary.website.busy, false);

  const failed = (await call("set_job", { ...job, status: "failed" }, noon)).state;
  const afterFailure = dashboardSummary(failed, noon);
  assert.equal(afterFailure.jobs.running, 2);
  assert.ok(afterFailure.jobs.recent.some(item => item.jobId === job.jobId && item.status === "failed"));
  const requested = await store.transaction(state => enqueueWebsiteBuild(state, noon));
  assert.equal(dashboardSummary(requested.state, noon).website.busy, true);
});

test("dashboard summary keeps unknown statuses, bounds the week by local day and tolerates odd data", async () => {
  const { call, store } = fixture();
  const lateEvening = new Date(2026, 11, 11, 23, 30).valueOf();
  const pieces = [
    { ...card, contentId: "cnt_a", status: "archived", updatedAt: "no es una fecha" },
    { ...card, contentId: "cnt_b", status: "ready", updatedAt: "2026-12-11T09:00:00Z" },
    { ...card, contentId: "cnt_c", status: "mystery", updatedAt: "2026-12-11T10:00:00Z" },
  ];
  await call("set_snapshot", {
    ...snapshot,
    contents: pieces,
    calendar: [
      { date: "2026-12-10", contentId: "cnt_a", platform: "Instagram", status: "published" },
      { date: "2026-12-11", contentId: "cnt_b", platform: "Instagram", status: "proposed" },
      { date: "2026-12-17", contentId: "cnt_c", platform: "TikTok", status: "proposed" },
      { date: "2026-12-18", contentId: "cnt_a", platform: "TikTok", status: "proposed" },
    ],
  });
  // A rejected decision reopens the review form, so the piece waits for the user again.
  await store.transaction(state => enqueueDecision(state, pieces[1], "use_revision"));
  const [decision] = (await call("get_pending_decisions")).result.decisions;
  const { state } = await call("ack_decisions", { businessId, decisions: [resolve(decision, "rejected")] });
  const summary = dashboardSummary(state, lateEvening);

  assert.deepEqual(summary.contents.statuses, [
    { status: "archived", count: 1 }, { status: "ready", count: 1 }, { status: "mystery", count: 1 },
  ]);
  assert.deepEqual(statusFlow(summary.contents.statuses), [
    { label: "Lista", tone: "review", count: 1 },
    { label: "Estado desconocido", tone: "neutral", count: 2 },
  ]);
  // Statuses from before versions (in_review, approved...) are unknown here: the core normalizes them.
  assert.deepEqual(statusFlow([
    { status: "mystery", count: 1 }, { status: "ready", count: 2 }, { status: "approved", count: 1 }, { status: "draft", count: 3 },
    { status: "rendering", count: 1 },
  ]), [
    { label: "Borrador", tone: "neutral", count: 3 },
    { label: "Generando", tone: "warning", count: 1 },
    { label: "Lista", tone: "review", count: 2 },
    { label: "Estado desconocido", tone: "neutral", count: 2 },
  ]);
  assert.deepEqual(summary.contents.toReview, ["cnt_b"]);
  assert.deepEqual(summary.contents.latest.map(item => item.contentId), ["cnt_c", "cnt_b", "cnt_a"]);
  assert.deepEqual(summary.calendar.upcoming.map(entry => entry.date), ["2026-12-11", "2026-12-17", "2026-12-18"]);
  assert.equal(summary.calendar.nextWeek, 2, "today counts and the seventh day after it does not");
});

const calendarEntry = date => ({ date, contentId: card.contentId, platform: "Instagram", status: "proposed" });

test("calendar dates must name a real day, so the agent learns of a bad one", async () => {
  const impossible = ["2026-13-01", "2026-12-32", "2099-00-10", "2027-02-30", "2026-12-14T25:00:00Z", "pronto", "14/12/2026"];
  for (const date of impossible) {
    const { call, storage } = fixture();
    await call("set_snapshot", snapshot);
    const before = await storage.get();
    const entries = [calendarEntry("2026-12-14"), calendarEntry(date)];
    assert.deepEqual((await call("set_calendar", { businessId, entries })).result, { ok: false, error: "invalid" }, date);
    assert.equal((await call("set_snapshot", { ...snapshot, calendar: entries })).result.error, "invalid", date);
    assert.deepEqual(await storage.get(), before, date);
  }
  const { call } = fixture();
  await call("set_snapshot", snapshot);
  // A bare day, the core's date-time with offset and a leap day.
  const real = ["2026-12-14", "2026-12-15T19:00:00+01:00", "2028-02-29"].map(calendarEntry);
  assert.equal((await call("set_calendar", { businessId, entries: real })).result.ok, true);
  assert.equal((await call("set_snapshot", { ...snapshot, calendar: real })).result.ok, true);
});

test("impossible days saved before validation stay out of Inicio", async () => {
  const { store } = fixture({
    ...snapshot,
    calendar: ["2026-13-01", "2026-12-32", "2027-02-30", "pronto", "2026-12-14T10:00:00+01:00"].map(calendarEntry),
  });
  const { calendar } = dashboardSummary((await store.transaction()).state, noon);
  assert.deepEqual(calendar.upcoming.map(entry => entry.day), ["2026-12-14"]);
  assert.equal(calendar.nextWeek, 1);
});

test("the home model carries every title Inicio shows, so renaming an upcoming piece changes it", async () => {
  const { call } = fixture();
  const projection = dashboardSnapshot(noon);
  const { state } = await call("set_snapshot", projection, noon);
  const piece = projection.contents.find(item => item.contentId === "cnt_fuoco_07");
  const before = homeModel(state, noon);
  assert.ok(!before.contents.latest.some(row => row.contentId === piece.contentId), "the piece is not among the latest");
  const renamed = (await call("upsert_content", { ...piece, title: "La pala nuova" }, noon)).state;
  const after = homeModel(renamed, noon);
  assert.equal(after.calendar.upcoming.find(entry => entry.contentId === piece.contentId).title, "La pala nuova");
  assert.notDeepEqual(after, before);
  assert.equal(before.calendar.upcoming.find(entry => entry.contentId === "cnt_fuoco_archivo").title, null);
});

test("analysed share rounds down, so only a complete inventory reads 100 %", async () => {
  const cases = [[150, 50, 199, 99], [100, 0, 29, 29], [3, 0, 1, 33], [150, 50, 200, 100], [0, 0, 0, 0]];
  for (const [videos, photos, analyzed, expected] of cases) {
    const { call } = fixture();
    const { state } = await call("set_snapshot", { ...snapshot, inventory: { videos, photos, analyzed, totalMinutes: 1 } });
    assert.equal(dashboardSummary(state, noon).material.analyzedPercent, expected, `${analyzed} of ${videos + photos}`);
  }
});

test("known limitation: the core's analysed count also covers Live Photo motion and audio, so the panel only caps it", async () => {
  // docs/requests/deska-panel.md: 4 videos and 6 Live Photos. The agent analysed the 4 videos,
  // the 6 motion clips and 1 audio track, and none of the photos. The core sends analyzed: 11.
  const { call } = fixture();
  const { state } = await call("set_snapshot", { ...snapshot, inventory: { videos: 4, photos: 6, analyzed: 11, totalMinutes: 2 } });
  const { material } = dashboardSummary(state, noon);
  // Wrong until the core counts the same kinds: Inicio reads 10 of 10 (100 %) with no photo analysed.
  // The cap only keeps the figure inside the inventory.
  assert.deepEqual([material.analyzed, material.total, material.analyzedPercent], [10, 10, 100]);
});

test("a version in use or about to be can get another version, never be reworked in place", async () => {
  const { call, store } = fixture();
  const ready = { ...card, contentId: "cnt_ready" };
  const inUse = { ...card, contentId: "cnt_in_use", inUseRevisionId: card.revisionId };
  const pending = { ...card, contentId: "cnt_pending", inUseRevisionId: "rev_older", pendingUseRevisionId: card.revisionId };
  const rendering = { ...card, contentId: "cnt_rendering", status: "rendering", inUseRevisionId: "rev_older" };
  const draft = { ...card, contentId: "cnt_draft", status: "draft" };
  await call("set_snapshot", { ...snapshot, contents: [ready, inUse, pending, rendering, draft] });
  const decide = (piece, decision, mode) => store.transaction(state =>
    enqueueDecision(state, piece, decision, "Más luz en el horno.", false, undefined, mode)).then(change => change.result);
  const expectations = [
    [inUse, "use_revision", undefined, "conflict"],
    [inUse, "request_changes", "replace", "conflict"],
    [pending, "request_changes", "replace", "conflict"],
    [rendering, "use_revision", undefined, "conflict"],
    [rendering, "request_changes", "new", "conflict"],
    [draft, "use_revision", undefined, "conflict"],
    [draft, "request_changes", "replace", true],
    [inUse, "request_changes", "new", true],
    // Asking again for a pending version retries its HQ render; the core keeps it idempotent.
    [pending, "use_revision", undefined, true],
    [ready, "use_revision", undefined, true],
  ];
  for (const [piece, decision, mode, expected] of expectations) {
    const result = await decide(piece, decision, mode);
    assert.equal(result.ok === true || result.error, expected, `${piece.contentId} ${decision} ${mode}`);
  }
  const { result } = await call("get_pending_decisions", { businessId });
  assert.ok(isActionAnswer("get_pending_decisions", result));
  const { result: rest } = await call("get_pending_decisions", { businessId, afterDecisionId: result.decisions.at(-1).decisionId });
  assert.equal(rest.hasMore, false);
  assert.deepEqual([...result.decisions, ...rest.decisions].map(({ contentId, decision, mode, feedback }) => ({ contentId, decision, mode, feedback })), [
    { contentId: draft.contentId, decision: "request_changes", mode: "replace", feedback: "Más luz en el horno." },
    { contentId: inUse.contentId, decision: "request_changes", mode: "new", feedback: "Más luz en el horno." },
    { contentId: pending.contentId, decision: "use_revision", mode: undefined, feedback: undefined },
    { contentId: ready.contentId, decision: "use_revision", mode: undefined, feedback: undefined },
  ]);
  assert.ok([...result.decisions, ...rest.decisions].every(entry => !("cardUpdatedAt" in entry)), "internal fields stay in the panel");
});

test("v1 in use, v2 created and then used: each answered decision gives way to the updated card", async () => {
  const { call, store } = fixture();
  const v1 = { ...card, revision: 1, revisionId: "rev_1", inUseRevisionId: "rev_1", updatedAt: "2026-12-11T12:00:00Z" };
  await call("set_snapshot", { ...snapshot, contents: [v1] });
  const answer = async outcome => {
    const [entry] = (await call("get_pending_decisions", { businessId })).result.decisions;
    return call("ack_decisions", { businessId, decisions: [resolve(entry, outcome)] });
  };
  assert.equal((await store.transaction(state => enqueueDecision(state, v1, "request_changes", "Otro gancho.", true))).result.ok, true);
  assert.equal(reviewState((await answer("applied")).state, v1), "applied");
  // The core made v2 from v1. v1 stays in use while v2 renders and once it is ready.
  const v2 = { ...v1, revision: 2, revisionId: "rev_2", status: "rendering", updatedAt: "2026-12-11T12:01:00Z" };
  let { state } = await call("upsert_content", { ...v2, businessId });
  assert.deepEqual([reviewState(state, v2), state.decisionOutcomes.length], [undefined, 0]);
  ({ state } = await call("upsert_content", { ...v2, status: "ready", updatedAt: "2026-12-11T12:02:00Z" }));
  assert.deepEqual(dashboardSummary(state, noon).contents.toReview, [card.contentId]);
  const ready = state.contents[0];
  assert.equal((await store.transaction(state => enqueueDecision(state, ready, "use_revision"))).result.ok, true);
  assert.equal(reviewState((await answer("applied")).state, ready), "applied");
  // Same version number: the newer card with v2 pending, then in use, replaces the notice.
  ({ state } = await call("upsert_content", { ...ready, pendingUseRevisionId: "rev_2", updatedAt: "2026-12-11T12:03:00Z" }));
  assert.equal(reviewState(state, state.contents[0]), undefined);
  assert.deepEqual(dashboardSummary(state, noon).contents.toReview, []);
  ({ state } = await call("upsert_content", { ...ready, inUseRevisionId: "rev_2", updatedAt: "2026-12-11T12:04:00Z" }));
  const used = state.contents[0];
  assert.equal(reviewState(state, used), undefined);
  assert.equal((await store.transaction(state => enqueueDecision(state, used, "request_changes", "Más corto.", false, undefined, "new"))).result.ok, true);
});

test("the HQ retry follows the state the core sends for each card, not the business's other jobs", async () => {
  const { call } = fixture();
  const failed = { ...card, pendingUseRevisionId: card.revisionId, highQuality: "failed" };
  const preparing = { ...card, contentId: "cnt_preparing", revisionId: "rev_preparing", pendingUseRevisionId: "rev_preparing", highQuality: "preparing" };
  const hq = (jobId, status) => ({ jobId, type: "render_final", status, progress: 0 });
  // Another piece's HQ render runs while this one's failed: each card keeps its own state.
  const { state } = await call("set_snapshot", { ...snapshot, contents: [failed, preparing], jobs: [hq("job_a", "failed"), hq("job_b", "processing")] });
  assert.deepEqual(state.contents.map(highQualityFailed), [true, false]);
  // A version in use, or a card from an older agent without the field, never offers the retry.
  assert.equal(highQualityFailed({ ...failed, pendingUseRevisionId: undefined, inUseRevisionId: card.revisionId }), false);
  assert.equal(highQualityFailed({ ...failed, highQuality: undefined }), false);
});

test("a retried HQ render closes the answered decision, so a second failure offers the retry again", async () => {
  const { call, store } = fixture();
  const failed = { ...card, inUseRevisionId: "rev_older", pendingUseRevisionId: card.revisionId, highQuality: "failed", updatedAt: "2026-12-11T12:00:00Z" };
  await call("set_snapshot", { ...snapshot, contents: [failed] });
  assert.equal((await store.transaction(state => enqueueDecision(state, failed, "use_revision"))).result.ok, true);
  const [entry] = (await call("get_pending_decisions", { businessId })).result.decisions;
  assert.equal(reviewState((await call("ack_decisions", { businessId, decisions: [resolve(entry, "applied")] })).state, failed), "applied");
  // The core touches the content when it queues the new HQ render.
  const retried = { ...failed, highQuality: "preparing", updatedAt: "2026-12-11T12:01:00Z" };
  let { state } = await call("upsert_content", { ...retried, businessId });
  assert.equal(reviewState(state, state.contents[0]), undefined);
  ({ state } = await call("upsert_content", { ...retried, highQuality: "failed", businessId }));
  assert.deepEqual([reviewState(state, state.contents[0]), highQualityFailed(state.contents[0])], [undefined, true]);
});

test("an uploaded version is used at once and gets another version from the latest generated one, never reworked", async () => {
  const { call, store } = fixture();
  const notes = "El vídeo no tiene audio.\nConvertido a H.264 para que se vea bien en redes";
  const uploaded = { ...card, revision: 3, revisionId: "rev_3", uploaded: true, uploadNotes: notes, planBase: 2 };
  const onlyUploads = { ...card, contentId: "cnt_only_uploads", revision: 1, revisionId: "rev_u1", uploaded: true };
  const uploadedInUse = { ...uploaded, contentId: "cnt_uploaded_in_use", inUseRevisionId: "rev_3" };
  const { result } = await call("set_snapshot", { ...snapshot, contents: [uploaded, onlyUploads, uploadedInUse] });
  assert.equal(result.ok, true, "the core's upload fields are part of the card contract");
  assert.deepEqual([uploaded, onlyUploads, uploadedInUse].map(canRework), [false, false, false]);
  assert.deepEqual([uploaded, onlyUploads, uploadedInUse].map(canCreateVersion), [true, false, true]);
  // The changes apply to the plan of v2, the latest generated version, not to the uploaded v3.
  assert.deepEqual([changesBase(uploaded), changesBase(card)], [2, card.revision]);
  const decide = (piece, decision, mode) => store.transaction(state =>
    enqueueDecision(state, piece, decision, "Otro gancho.", false, undefined, mode)).then(change => change.result.ok === true || change.result.error);
  assert.equal(await decide(uploaded, "request_changes", "replace"), "conflict");
  assert.equal(await decide(onlyUploads, "request_changes", "new"), "conflict");
  assert.equal(await decide(uploadedInUse, "use_revision"), "conflict");
  assert.equal(await decide(uploaded, "use_revision"), true);
  assert.equal(await decide(uploadedInUse, "request_changes", "new"), true);
  const upload = await store.transaction(state => enqueueUpload(state, onlyUploads, "C:\\Videos\\otra toma.mp4"));
  assert.equal(upload.result.ok, true, "a content with only uploads can still take another upload");
  const { result: queue } = await call("get_pending_decisions", { businessId });
  assert.deepEqual(queue.decisions.map(({ contentId, decision, mode }) => [contentId, decision, mode]), [
    [uploaded.contentId, "use_revision", undefined],
    [uploadedInUse.contentId, "request_changes", "new"],
    [onlyUploads.contentId, "upload_version", undefined],
  ]);
});

test("an upload decision carries the absolute path of an MP4 or MOV and gives way to the processing card", async () => {
  const { call, store } = fixture();
  const v1 = { ...card, revision: 1, revisionId: "rev_1", inUseRevisionId: "rev_1", updatedAt: "2026-12-11T12:00:00Z" };
  await call("set_snapshot", { ...snapshot, contents: [v1] });
  const upload = (piece, path) => store.transaction(state => enqueueUpload(state, piece, path))
    .then(change => change.result.ok === true || change.result.error);
  for (const path of ["videos/final.mp4", "C:\\Videos\\..\\final.mp4", "C:\\Videos\\final.txt", "\\\\server\\final.mp4",
    "/Users/ana/" + "a".repeat(1020) + ".mp4", "   "]) {
    assert.equal(await upload(v1, path), "invalid", path);
  }
  assert.deepEqual((await call("get_pending_decisions", { businessId })).result.decisions, [], "a refused path writes nothing");
  // The version in use can get the next version from a video: it stays in use until the person uses another one.
  assert.equal(await upload(v1, "  /Users/ana/Videos/FINAL.MOV  "), true);
  assert.equal(await upload(v1, "/Users/ana/Videos/otra.mp4"), "conflict", "one live decision per version");
  const { result } = await call("get_pending_decisions", { businessId });
  assert.ok(isActionAnswer("get_pending_decisions", result));
  const [entry] = result.decisions;
  assert.deepEqual({ ...entry, decisionId: undefined, at: undefined }, {
    contentId: card.contentId, revision: 1, decision: "upload_version", path: "/Users/ana/Videos/FINAL.MOV", decisionId: undefined, at: undefined,
  });
  let { state } = await call("ack_decisions", { businessId, decisions: [resolve(entry, "applied")] });
  assert.equal(reviewState(state, v1), "applied");
  // The core processes the video: the card still shows v1, rendering, and says so.
  const processing = { ...v1, status: "rendering", processingUpload: true, updatedAt: "2026-12-11T12:01:00Z" };
  ({ state } = await call("upsert_content", { ...processing, businessId }));
  assert.equal(reviewState(state, processing), undefined);
  assert.equal(homeModel(state, noon).contents.latest[0].status, "processing_upload");
  assert.equal(await upload(processing, "/Users/ana/Videos/otra.mp4"), "conflict", "nothing else starts while it is processed");
  // An ordinary render keeps its own label.
  const { processingUpload: _upload, ...rendering } = processing;
  ({ state } = await call("upsert_content", { ...rendering, businessId, updatedAt: "2026-12-11T12:02:00Z" }));
  assert.equal(homeModel(state, noon).contents.latest[0].status, "rendering");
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

test("toPanelTransport forwards styleSummary into valid set_snapshot and upsert_content actions", async () => {
  const { call } = fixture();
  const { stylesCount: _omit, ...baseSnapshot } = snapshot;
  const plainCard = { ...card, styleName: undefined, styleSummary: undefined, storyboardFiles };
  const transport = JSON.parse(JSON.stringify(toPanelTransport({
    ...baseSnapshot,
    contents: [plainCard, snapshot.contents[1]],
    styleSummary: {
      stylesCount: 3,
      contents: [{ contentId: card.contentId, styleName: card.styleName, styleSummary: card.styleSummary }],
    },
  })));
  assert.equal(transport.setSnapshot.stylesCount, 3);
  assert.equal(transport.setSnapshot.contents[0].styleName, card.styleName);
  assert.equal(transport.setSnapshot.contents[0].styleSummary, card.styleSummary);
  assert.equal(transport.upsertContents[0].styleName, card.styleName);
  assert.equal(transport.upsertContents[0].styleSummary, card.styleSummary);

  const applied = await call("set_snapshot", transport.setSnapshot);
  assert.equal(applied.result.ok, true);
  assert.equal(applied.state.stylesCount, 3);
  assert.equal(applied.state.contents[0].styleName, card.styleName);
  assert.equal(applied.state.contents[0].styleSummary, card.styleSummary);

  const upserted = await call("upsert_content", { ...transport.upsertContents[0], businessId: snapshot.business.id });
  assert.equal(upserted.result.ok, true);
  assert.equal(upserted.state.contents[0].styleSummary, card.styleSummary);
});
