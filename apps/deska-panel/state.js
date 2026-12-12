import manifest from "./panel.json" with { type: "json" };

const actions = new Map(manifest.agent.actions.map(action => [action.name, action]));
const storageKey = "workspace";
const terminal = new Set(["completed", "failed", "cancelled"]);
const reviewable = new Set(["in_review", "review", "ready_for_review"]);
const jobLifetime = 5 * 60 * 1000;
const decisionCapacity = 100;
const decisionList = actions.get("get_pending_decisions").output.properties.decisions;
const newState = () => ({
  serial: 0, business: null, inventory: null, contents: [], jobs: [], rules: [], ruleAttachments: [], calendar: [],
  stylesCount: 0,
  updatedAt: null, tab: "home", focusedId: null, pendingDecisions: [], decisionOutcomes: [],
  unassignedDecisions: [],
  website: null, websiteRequest: null,
});

export const matchesRevision = (a, b) => a.contentId === b.contentId && a.revision === b.revision;
export const canReview = (card) => reviewable.has(card.status);
export const activeJobs = (state, now = Date.now()) => state.jobs.filter(job => !job.expiresAt || job.expiresAt > now);
const forBusiness = (state, entries) => entries.filter(entry => entry.businessId === state.business?.id);
export const pendingForBusiness = state => forBusiness(state, state.pendingDecisions);
const matchesCard = (state, entry, card) => entry.businessId === state.business?.id && matchesRevision(entry, card);
export const outcomeForCard = (state, card) => state.decisionOutcomes
  .find(entry => matchesCard(state, entry, card))?.outcome;
export const hasPendingDecision = (state, card) => state.pendingDecisions.some(entry => matchesCard(state, entry, card));

function restore(stored) {
  const state = { ...newState(), ...stored };
  // The old queue was global. Only an entry corroborated by the saved projection can be scoped.
  const { processing = [], ...current } = state;
  const businessId = state.business?.id;
  const isProjected = entry => businessId && state.contents.some(card => matchesRevision(entry, card));
  const pendingDecisions = [];
  const unassignedDecisions = [...state.unassignedDecisions];
  let serial = state.serial;
  for (const entry of state.pendingDecisions) {
    if (entry.businessId) pendingDecisions.push(entry);
    else if (isProjected(entry)) pendingDecisions.push({ ...entry, businessId, decisionId: ++serial });
    else unassignedDecisions.push(entry);
  }
  const decisionOutcomes = [...state.decisionOutcomes, ...processing.filter(isProjected)
    .map(entry => ({ ...entry, businessId, outcome: "applied" }))];
  return reconcileDecisions({ ...current, serial, pendingDecisions, decisionOutcomes, unassignedDecisions }, state.contents);
}

export function mediaPath(value, kind) {
  const pattern = kind === "video" ? /\.(mp4|webm)$/i : /\.(jpg|jpeg|png|webp|gif|svg)$/i;
  if (typeof value !== "string" || !value.isWellFormed() || value.length > 200 || !value.startsWith("media/") ||
      !pattern.test(value)) return null;
  const parts = value.split("/");
  if (parts.some(part => !part || part === "." || part === ".." ||
      /[\\%?#:*"<>|\p{Cc}]/u.test(part))) return null;
  return parts.map(encodeURIComponent).join("/");
}

function valid(value, schema) {
  switch (schema.type) {
    case "object":
      return value !== null && typeof value === "object" && !Array.isArray(value) &&
        (schema.required ?? []).every(key => Object.hasOwn(value, key)) &&
        Object.entries(value).every(([key, child]) =>
          Object.hasOwn(schema.properties, key) && valid(child, schema.properties[key]));
    case "array":
      return Array.isArray(value) && value.length <= schema.maxItems &&
        value.every(item => valid(item, schema.items));
    case "string":
      return typeof value === "string" && value.length <= schema.maxLength &&
        (!schema.enum || schema.enum.includes(value));
    case "integer":
    case "number":
      return Number.isFinite(value) && (schema.type !== "integer" || Number.isSafeInteger(value)) &&
        value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity);
    case "boolean":
      return typeof value === "boolean";
    default:
      return false;
  }
}

export function responseFits(result) {
  const json = JSON.stringify(result);
  const escaped = JSON.stringify(json.replace(/[<>&]/g, character =>
    "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0")));
  const encoder = new TextEncoder();
  return encoder.encode(json).length <= 65_536 && encoder.encode(escaped).length <= 65_536;
}

export function isActionAnswer(action, result) {
  const output = actions.get(action)?.output;
  return output ? valid(result, output) && responseFits(result)
    : result?.ok === true
      ? Object.keys(result).length === 2 && typeof result.revision === "string" && /^[0-9]{1,64}$/.test(result.revision)
      : result?.ok === false && Object.keys(result).length === 2 && Object.hasOwn(actionErrors, result.error);
}

function usableCard(card) {
  return card.contentId.trim() &&
    (card.videoFile === undefined || mediaPath(card.videoFile, "video")) &&
    (card.posterFile === undefined || mediaPath(card.posterFile, "image")) &&
    (card.storyboardFiles ?? []).every(file => mediaPath(file, "image"));
}

function distinctIds(items, key) {
  return items.every(item => item[key].trim()) && new Set(items.map(item => item[key])).size === items.length;
}

function upsert(list, key, item) {
  return list.some(entry => entry[key] === item[key])
    ? list.map(entry => entry[key] === item[key] ? item : entry)
    : [...list, item];
}

function withJobExpiry(job, previous, now) {
  if (!terminal.has(job.status)) return job;
  return {
    ...job,
    expiresAt: previous?.status === job.status && previous.expiresAt
      ? previous.expiresAt : now + jobLifetime,
  };
}

function reconcileDecisions(state, contents) {
  const cards = new Map(contents.map(card => [card.contentId, card]));
  const stillRelevant = entry => {
    if (entry.businessId !== state.business?.id) return true;
    const card = cards.get(entry.contentId);
    // Transport snapshots may omit cards. Only a newer revision or a closed review
    // on the same revision proves that the decision is no longer actionable.
    return !card || card.revision < entry.revision || (matchesRevision(entry, card) && canReview(card));
  };
  return {
    ...state,
    pendingDecisions: state.pendingDecisions.filter(stillRelevant),
    decisionOutcomes: state.decisionOutcomes.filter(stillRelevant),
  };
}

function withContents(state, contents) {
  return {
    ...reconcileDecisions(state, contents),
    contents,
    focusedId: contents.some(card => card.contentId === state.focusedId) ? state.focusedId : null,
  };
}

const olderTimestamp = (incoming, current) => Date.parse(incoming) < Date.parse(current);
const olderCard = (incoming, current) => incoming.revision < current.revision ||
  (incoming.revision === current.revision && olderTimestamp(incoming.updatedAt, current.updatedAt));

function snapshotCard(incoming, current) {
  if (!current) return incoming;
  if (olderCard(incoming, current)) return current;
  if (matchesRevision(incoming, current) && incoming.updatedAt === current.updatedAt && incoming.videoFile === current.videoFile &&
      incoming.posterFile === current.posterFile && current.storyboardFiles) {
    return { ...incoming, storyboardFiles: current.storyboardFiles };
  }
  return incoming;
}

function summary(state, now) {
  const contents = state.contents.map(({ contentId, revision }) => ({ contentId, revision }));
  const focusedContent = state.tab === "content"
    ? contents.find(card => card.contentId === state.focusedId)
    : undefined;
  return {
    counts: {
      videos: state.inventory?.videos ?? 0,
      photos: state.inventory?.photos ?? 0,
      analyzed: state.inventory?.analyzed ?? 0,
      contents: contents.length,
      jobs: activeJobs(state, now).length,
      rules: state.rules.length,
      calendar: state.calendar.length,
      pendingDecisions: pendingForBusiness(state).length,
    },
    contents,
    ...(state.business && { businessId: state.business.id }),
    ...(focusedContent && { focusedContent }),
    ...(state.unassignedDecisions.length && { unassignedDecisions: state.unassignedDecisions.length }),
  };
}

const failure = error => ({ result: { ok: false, error } });

export const actionErrors = {
  invalid: "La acción recibió datos no válidos. Pide al agente que compruebe los campos y las rutas de medios.",
  conflict: "La acción se refiere a otro negocio o a un estado anterior. Pide al agente que consulte el estado actual.",
  not_found: "El contenido ya no está en el panel. Pide al agente que actualice la vista.",
  failed: "No se pudo completar la acción. Pide al agente que vuelva a intentarlo.",
};

export function execute(state, action, input, now = Date.now()) {
  const spec = actions.get(action);
  if (!spec || !valid(input, spec.input)) return { result: failureAnswer(action, "invalid") };
  const { businessId, ...payload } = input;
  if (spec.kind === "write" && businessId !== undefined && action !== "set_website" &&
      businessId !== state.business?.id) return failure("conflict");

  switch (action) {
    case "set_snapshot": {
      if (!input.business.id.trim() || !input.business.name.trim() ||
          !distinctIds(input.contents, "contentId") || input.contents.some(card => !usableCard(card)) ||
          !distinctIds(input.jobs, "jobId") || !distinctIds(input.rules, "id") ||
          [input.inventory.videos, input.inventory.photos, input.inventory.analyzed, input.inventory.totalMinutes]
            .some(value => value < 0) ||
          (input.inventory.thumbnailFiles ?? []).some(file => !mediaPath(file, "image"))) return failure("invalid");
      const sameBusiness = state.business?.id === input.business.id;
      if (sameBusiness && olderTimestamp(input.updatedAt, state.updatedAt)) return failure("conflict");
      const previousJobs = new Map(sameBusiness ? state.jobs.map(job => [job.jobId, job]) : []);
      const previousCards = new Map(sameBusiness ? state.contents.map(card => [card.contentId, card]) : []);
      const jobs = input.jobs.map(job => withJobExpiry(job, previousJobs.get(job.jobId), now));
      const contents = input.contents.map(card => snapshotCard(card, previousCards.get(card.contentId)));
      return { next: withContents({
        ...state, ...input, jobs,
        stylesCount: input.stylesCount ?? (sameBusiness ? state.stylesCount : 0),
        ruleAttachments: sameBusiness ? state.ruleAttachments : [],
        tab: sameBusiness ? state.tab : "home",
        focusedId: sameBusiness ? state.focusedId : null,
        website: sameBusiness ? state.website : null,
        websiteRequest: sameBusiness ? state.websiteRequest : null,
        intakeCatalog: sameBusiness ? state.intakeCatalog : undefined,
        intakePreview: sameBusiness ? state.intakePreview : undefined,
        intakeRequest: sameBusiness ? state.intakeRequest : undefined,
        intakeBatches: sameBusiness ? state.intakeBatches : [],
      }, contents) };
    }
    case "set_intake_catalog":
      return { next: { ...state, intakeCatalog: input } };
    case "set_intake_preview":
      if (state.intakeRequest?.requestId !== input.requestId) return failure("conflict");
      if (!input.error && (!/^[a-f0-9]{64}$/.test(input.manifest ?? "") || !input.files ||
          input.total === undefined || input.total < input.files.length)) return failure("invalid");
      return { next: { ...state, intakePreview: input } };
    case "set_intake_batch": {
      const previous = state.intakeBatches?.find((batch) => batch.requestId === input.requestId);
      if (previous?.status === "completed" && input.status !== "completed") return failure("conflict");
      const intakeBatches = [input, ...(state.intakeBatches ?? []).filter((batch) => batch.requestId !== input.requestId)].slice(0, 5);
      return { next: { ...state, intakeBatches } };
    }
    case "upsert_content": {
      if (!usableCard(payload)) return failure("invalid");
      const previous = state.contents.find(card => card.contentId === payload.contentId);
      if (previous && olderCard(payload, previous)) return failure("conflict");
      const contents = upsert(state.contents, "contentId", payload);
      if (contents.length > 50) return failure("conflict");
      return { next: withContents(state, contents) };
    }
    case "remove_content": {
      const contents = state.contents.filter(card => card.contentId !== input.contentId);
      if (contents.length === state.contents.length) return failure("not_found");
      return { next: withContents(state, contents) };
    }
    case "set_job": {
      if (!input.jobId.trim()) return failure("invalid");
      const previous = state.jobs.find(job => job.jobId === input.jobId);
      let jobs = upsert(state.jobs, "jobId", withJobExpiry(payload, previous, now));
      if (jobs.length > 30) {
        jobs = jobs.filter(job => job.jobId === input.jobId || !job.expiresAt || job.expiresAt > now);
      }
      if (jobs.length > 30) return failure("conflict");
      return { next: { ...state, jobs } };
    }
    case "set_rules": {
      if (!distinctIds(input.rules, "id")) return failure("invalid");
      const attachments = input.attachments ?? [];
      if (attachments.some(att => !att.ruleId.trim() || !mediaPath(att.file, "image"))) return failure("invalid");
      return { next: { ...state, rules: input.rules, ruleAttachments: attachments } };
    }
    case "set_calendar":
      return { next: { ...state, calendar: input.entries } };
    case "focus_content":
      if (!state.contents.some(card => card.contentId === input.contentId)) return failure("not_found");
      return {
        next: { ...state, tab: "content", focusedId: input.contentId },
        autoplay: input.autoplay,
      };
    case "get_panel_state":
      return { result: summary(state, now) };
    case "get_website_request":
      return { result: state.websiteRequest ? { request: state.websiteRequest } : {} };
    case "set_website": {
      if (state.business?.id !== input.businessId || !input.jobId.trim() || !Number.isFinite(Date.parse(input.createdAt)) ||
          (input.posterFile !== undefined && !mediaPath(input.posterFile, "image"))) return failure("invalid");
      const previous = state.website;
      if (previous && (Date.parse(previous.createdAt) > Date.parse(input.createdAt) ||
          (previous.jobId === input.jobId && terminal.has(previous.status) && !terminal.has(input.status)))) return failure("conflict");
      const request = state.websiteRequest;
      const accepted = request && !olderTimestamp(input.createdAt, request.requestedAt);
      return { next: { ...state, website: input, websiteRequest: accepted ? null : request } };
    }
    case "get_pending_decisions": {
      if ((businessId !== undefined && businessId !== state.business?.id) ||
          (input.afterDecisionId !== undefined && businessId === undefined)) {
        return { result: failureAnswer(action, "conflict") };
      }
      const candidates = pendingForBusiness(state).filter(entry => entry.decisionId > (input.afterDecisionId ?? 0));
      return { result: {
        ...(state.business && { businessId: state.business.id }),
        decisions: candidates.slice(0, decisionList.maxItems)
          .map(({ businessId: _scope, requiresScopedAck: _guard, ...entry }) => entry),
        hasMore: candidates.length > decisionList.maxItems,
      } };
    }
    case "ack_decisions":
      return acknowledge(state, businessId, input.decisions);
  }
}

function acknowledge(state, businessId, decisions) {
  const scoped = businessId !== undefined;
  const refs = new Map();
  for (const ref of decisions) {
    if (scoped ? ref.decisionId === undefined || !ref.outcome : ref.decisionId !== undefined || ref.outcome) {
      return failure("invalid");
    }
    const key = scoped ? ref.decisionId : JSON.stringify([ref.contentId, ref.revision]);
    const previous = refs.get(key);
    if (previous && (!matchesRevision(previous, ref) || previous.outcome !== ref.outcome)) return failure("invalid");
    refs.set(key, ref);
  }

  const resolved = new Set();
  const outcomes = [];
  for (const entry of pendingForBusiness(state)) {
    const key = scoped ? entry.decisionId : JSON.stringify([entry.contentId, entry.revision]);
    const ref = refs.get(key);
    if (!ref) continue;
    const ambiguous = !scoped && (
      entry.requiresScopedAck || [state.pendingDecisions, state.decisionOutcomes].some(entries =>
        entries.some(other => other.businessId !== entry.businessId && matchesRevision(other, entry)))
    );
    if (!matchesRevision(ref, entry) || ambiguous) return failure("conflict");
    resolved.add(entry.decisionId);
    outcomes.push({ businessId: entry.businessId, contentId: entry.contentId, revision: entry.revision,
      outcome: ref.outcome ?? "applied" });
  }
  if (!resolved.size) return { result: { ok: true, revision: String(state.serial) } };
  return { next: {
    ...state,
    pendingDecisions: state.pendingDecisions.filter(entry =>
      entry.businessId !== state.business?.id || !resolved.has(entry.decisionId)),
    decisionOutcomes: [
      ...state.decisionOutcomes.filter(entry => !outcomes.some(outcome =>
        entry.businessId === outcome.businessId && matchesRevision(entry, outcome))),
      ...outcomes,
    ],
  } };
}

export function failureAnswer(action, error = "failed") {
  if (action === "get_panel_state") return { ...summary(newState()), error };
  if (action === "get_pending_decisions") {
    return { decisions: [], hasMore: false, error };
  }
  if (action === "get_website_request") return { error };
  return failure(error).result;
}

export function enqueueWebsiteBuild(state, now = Date.now(), businessId = state.business?.id) {
  if (!businessId || businessId !== state.business?.id || state.websiteRequest ||
      (state.website && !terminal.has(state.website.status))) {
    return failure("conflict");
  }
  return { next: {
    ...state,
    websiteRequest: { businessId: state.business.id, requestedAt: new Date(now).toISOString() },
  } };
}

export function enqueueDecision(state, reference, decision, feedback, learnRule, businessId = state.business?.id) {
  const card = state.contents.find(card => matchesRevision(card, reference));
  if (!businessId || businessId !== state.business?.id || !card || !canReview(card)) return failure("conflict");
  const outcome = outcomeForCard(state, card);
  if (hasPendingDecision(state, card) || (outcome && outcome !== "rejected")) return failure("conflict");
  const entry = {
    contentId: reference.contentId, revision: reference.revision, decision, decisionId: state.serial + 1,
    at: new Date().toISOString(),
    ...(decision === "request_changes" && { feedback: feedback.trim(), learnRule }),
  };
  if (decision === "request_changes" && !entry.feedback) return failure("invalid");
  if (!valid(entry, decisionList.items)) return failure("invalid");
  if (pendingForBusiness(state).length >= decisionCapacity) return failure("full");
  return { next: { ...state, pendingDecisions: [...state.pendingDecisions, {
    ...entry, businessId, ...(outcome === "rejected" && { requiresScopedAck: true }),
  }] } };
}

export function createStore(storage) {
  let queue = Promise.resolve();
  function transaction(operation) {
    const task = queue.then(async () => {
      const stored = await storage.get(storageKey);
      const state = restore(stored);
      const change = operation?.(state) ?? {};
      if (!change.next) return { ...change, state };
      const next = { ...change.next, serial: state.serial + 1 };
      if (await storage.set(storageKey, next) !== true) throw new Error("Panel storage did not confirm the write");
      return { ...change, state: next, result: { ok: true, revision: String(next.serial) } };
    });
    queue = task.catch(() => {});
    return task;
  }
  return { key: storageKey, transaction };
}
