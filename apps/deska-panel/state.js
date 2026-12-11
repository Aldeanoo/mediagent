import manifest from "./panel.json" with { type: "json" };

const actions = new Map(manifest.agent.actions.map(action => [action.name, action]));
const storageKey = "workspace";
const terminal = new Set(["completed", "failed", "cancelled"]);
const reviewable = new Set(["in_review", "review", "ready_for_review"]);
const jobLifetime = 5 * 60 * 1000;
const decisionCapacity = 100;
const decisionBatchSize = actions.get("get_pending_decisions").output.properties.decisions.maxItems;
const newState = () => ({
  serial: 0, business: null, inventory: null, contents: [], jobs: [], rules: [], calendar: [],
  updatedAt: null, tab: "home", focusedId: null, pendingDecisions: [], processing: [],
  website: null, websiteRequest: null,
});

export const matchesRevision = (a, b) => a.contentId === b.contentId && a.revision === b.revision;
export const canReview = (card) => reviewable.has(card.status);
export const activeJobs = (state, now = Date.now()) => state.jobs.filter(job => !job.expiresAt || job.expiresAt > now);

export function mediaPath(value, kind) {
  const pattern = kind === "video" ? /\.(mp4|webm)$/i : /\.(jpg|jpeg|png|webp|gif|svg)$/i;
  if (typeof value !== "string" || value.length > 200 || !value.startsWith("media/") ||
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

function withContents(state, contents, updatedCards = contents) {
  const previous = new Map(state.contents.map(card => [card.contentId, card]));
  return {
    ...state,
    contents,
    focusedId: contents.some(card => card.contentId === state.focusedId) ? state.focusedId : null,
    processing: state.processing.filter(entry => contents.some(card => matchesRevision(entry, card)) &&
      !updatedCards.some(card => matchesRevision(entry, card) &&
        (card.updatedAt !== previous.get(card.contentId)?.updatedAt ||
          card.status !== previous.get(card.contentId)?.status))),
  };
}

function summary(state) {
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
      jobs: activeJobs(state).length,
      rules: state.rules.length,
      calendar: state.calendar.length,
      pendingDecisions: state.pendingDecisions.length,
    },
    contents,
    ...(focusedContent && { focusedContent }),
  };
}

const failure = error => ({ result: { ok: false, error } });

export function execute(state, action, input, now = Date.now()) {
  const spec = actions.get(action);
  if (!spec || !valid(input, spec.input)) return { result: failureAnswer(action, "invalid") };

  switch (action) {
    case "set_snapshot": {
      if (!input.business.id.trim() || !input.business.name.trim() ||
          !distinctIds(input.contents, "contentId") || input.contents.some(card => !usableCard(card)) ||
          !distinctIds(input.jobs, "jobId") || !distinctIds(input.rules, "id") ||
          Object.values(input.inventory).some(value => value < 0)) return failure("invalid");
      const sameBusiness = state.business?.id === input.business.id;
      const previousJobs = new Map(sameBusiness ? state.jobs.map(job => [job.jobId, job]) : []);
      const jobs = input.jobs.map(job => withJobExpiry(job, previousJobs.get(job.jobId), now));
      const projection = withContents(state, input.contents);
      return { next: {
        ...projection, ...input, jobs,
        focusedId: sameBusiness ? projection.focusedId : null,
        processing: sameBusiness ? projection.processing : [],
        website: sameBusiness ? projection.website : null,
        websiteRequest: sameBusiness ? projection.websiteRequest : null,
      } };
    }
    case "upsert_content": {
      if (!usableCard(input)) return failure("invalid");
      const previous = state.contents.find(card => card.contentId === input.contentId);
      if (previous && previous.revision > input.revision) return failure("conflict");
      const contents = upsert(state.contents, "contentId", input);
      if (contents.length > 50) return failure("conflict");
      return { next: withContents(state, contents, [input]) };
    }
    case "remove_content": {
      const contents = state.contents.filter(card => card.contentId !== input.contentId);
      if (contents.length === state.contents.length) return failure("not_found");
      return { next: withContents(state, contents, []) };
    }
    case "set_job": {
      if (!input.jobId.trim()) return failure("invalid");
      const previous = state.jobs.find(job => job.jobId === input.jobId);
      let jobs = upsert(state.jobs, "jobId", withJobExpiry(input, previous, now));
      if (jobs.length > 30) {
        jobs = jobs.filter(job => job.jobId === input.jobId || !job.expiresAt || job.expiresAt > now);
      }
      if (jobs.length > 30) return failure("conflict");
      return { next: { ...state, jobs } };
    }
    case "set_rules":
      if (!distinctIds(input.rules, "id")) return failure("invalid");
      return { next: { ...state, rules: input.rules } };
    case "set_calendar":
      return { next: { ...state, calendar: input.entries } };
    case "focus_content":
      if (!state.contents.some(card => card.contentId === input.contentId)) return failure("not_found");
      return {
        next: { ...state, tab: "content", focusedId: input.contentId },
        autoplay: input.autoplay,
      };
    case "get_panel_state":
      return { result: summary(state) };
    case "get_website_request":
      return { result: state.websiteRequest ? { request: state.websiteRequest } : {} };
    case "set_website": {
      if (state.business?.id !== input.businessId || !input.jobId.trim() || !Number.isFinite(Date.parse(input.createdAt)) ||
          (input.posterFile !== undefined && !mediaPath(input.posterFile, "image"))) return failure("invalid");
      const previous = state.website;
      if (previous && (Date.parse(previous.createdAt) > Date.parse(input.createdAt) ||
          (previous.jobId === input.jobId && terminal.has(previous.status) && !terminal.has(input.status)))) return failure("conflict");
      const request = state.websiteRequest;
      const accepted = request && (!terminal.has(input.status) || Date.parse(input.createdAt) >= Date.parse(request.requestedAt));
      return { next: { ...state, website: input, websiteRequest: accepted ? null : request } };
    }
    case "get_pending_decisions":
      return { result: {
        decisions: state.pendingDecisions.slice(0, decisionBatchSize),
        hasMore: state.pendingDecisions.length > decisionBatchSize,
      } };
    case "ack_decisions": {
      const acknowledged = state.pendingDecisions.filter(entry => input.decisions.some(ref => matchesRevision(entry, ref)));
      const processing = acknowledged
        .filter(entry => state.contents.some(card => matchesRevision(entry, card) && canReview(card)))
        .map(({ contentId, revision }) => ({ contentId, revision }));
      if (!acknowledged.length) return { result: { ok: true, revision: String(state.serial) } };
      return { next: {
        ...state,
        pendingDecisions: state.pendingDecisions.filter(entry => !acknowledged.includes(entry)),
        processing: [...state.processing, ...processing],
      } };
    }
  }
}

export function failureAnswer(action, error = "failed") {
  if (action === "get_panel_state") return { ...summary(newState()), error: "failed" };
  if (action === "get_pending_decisions") return { decisions: [], hasMore: false, error: "failed" };
  if (action === "get_website_request") return { error: "failed" };
  return failure(error).result;
}

export function enqueueWebsiteBuild(state, now = Date.now()) {
  if (!state.business || state.websiteRequest || (state.website && !terminal.has(state.website.status))) {
    return failure("conflict");
  }
  return { next: {
    ...state,
    websiteRequest: { businessId: state.business.id, requestedAt: new Date(now).toISOString() },
  } };
}

export function enqueueDecision(state, reference, decision, feedback, learnRule) {
  const card = state.contents.find(card => matchesRevision(card, reference));
  if (!card || !canReview(card)) return failure("conflict");
  if (state.pendingDecisions.some(entry => matchesRevision(entry, reference)) ||
      state.processing.some(entry => matchesRevision(entry, reference))) return failure("conflict");
  const entry = {
    contentId: reference.contentId, revision: reference.revision, decision, at: new Date().toISOString(),
    ...(decision === "request_changes" && { feedback: feedback.trim(), learnRule }),
  };
  if (decision === "request_changes" && !entry.feedback) return failure("invalid");
  const schema = actions.get("get_pending_decisions").output.properties.decisions.items;
  if (!valid(entry, schema)) return failure("invalid");
  if (state.pendingDecisions.length >= decisionCapacity) return failure("conflict");
  return { next: { ...state, pendingDecisions: [...state.pendingDecisions, entry] } };
}

export function createStore(storage) {
  let queue = Promise.resolve();
  function transaction(operation) {
    const task = queue.then(async () => {
      const stored = await storage.get(storageKey);
      const state = { ...newState(), ...stored };
      const change = operation?.(state) ?? {};
      if (!change.next) return { ...change, state };
      const next = { ...change.next, serial: state.serial + 1 };
      await storage.set(storageKey, next);
      return { ...change, state: next, result: { ok: true, revision: String(next.serial) } };
    });
    queue = task.catch(() => {});
    return task;
  }
  return { key: storageKey, transaction };
}
