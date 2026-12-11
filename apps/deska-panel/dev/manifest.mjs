import { PanelSnapshotInput, PanelContentCard, PanelJob, PanelDecision, PanelWebsiteState } from "../../../packages/schemas/src/panel.ts";
import { readFileSync, writeFileSync } from "node:fs";

const manifestUrl = new URL("../panel.json", import.meta.url);

function toSchema(contract) {
  function stripMetadata(node) {
    if (node.properties) Object.values(node.properties).forEach(stripMetadata);
    if (node.items) stripMetadata(node.items);
    delete node.$schema;
    delete node.default;
    return node;
  }
  return stripMetadata(contract.toJSONSchema({ io: "input" }));
}

const object = (properties = {}, required = Object.keys(properties)) => ({
  type: "object", properties, required,
});
const list = (items, maxItems) => ({ type: "array", items, maxItems });
const count = { type: "integer", minimum: 0 };
const snapshot = toSchema(PanelSnapshotInput);
// Optional panel projections. The core transport can still be sent as-is.
snapshot.properties.inventory.properties.thumbnailFiles = list({ type: "string", maxLength: 200 }, 6);
snapshot.properties.rules.items.properties.active = { type: "boolean" };
const card = toSchema(PanelContentCard);
const { contentId, revision } = card.properties;
const reference = object({ contentId, revision });
const decision = toSchema(PanelDecision);
decision.properties.decision.maxLength = Math.max(...decision.properties.decision.enum.map(value => value.length));
const error = { type: "string", maxLength: 7, enum: ["failed", "invalid"] };
const businessId = snapshot.properties.business.properties.id;
const decisionId = { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const decisionItem = object({ ...decision.properties, decisionId }, [...decision.required, "decisionId"]);
const outcome = { type: "string", maxLength: 9, enum: ["applied", "stale", "not_found", "rejected"] };
const resolution = object({ contentId, revision, decisionId, outcome }, ["contentId", "revision"]);
const websiteRequest = object({ businessId, requestedAt: { type: "string", maxLength: 40 } });
const scoped = schema => ({ ...schema, properties: { ...schema.properties, businessId } });

const actions = [
  ["get_pending_decisions", "Read up to four decisions for the active business. Use the last decisionId as afterDecisionId to continue past retryable failures.",
    object({ businessId, afterDecisionId: decisionId }, []),
    object({ businessId, decisions: list(decisionItem, 4), hasMore: { type: "boolean" },
      error: { ...error, maxLength: 8, enum: [...error.enum, "conflict"] } }, ["decisions", "hasMore"])],
  ["ack_decisions", "Resolve decisions after checking the core. Pass the read businessId and each decisionId with applied, stale, not_found or rejected. Leave retryable decisions pending.",
    scoped(object({ decisions: list(resolution, 100) }))],
  ["get_panel_state", "Read the active business, counts, projected revisions and focused card.",
    object(), object({
      businessId,
      counts: object({
        videos: count, photos: count, analyzed: count, contents: count, jobs: count,
        rules: count, calendar: count, pendingDecisions: count,
      }),
      contents: list(reference, 50),
      focusedContent: reference,
      unassignedDecisions: count,
      error,
    }, ["counts", "contents"])],
  ["set_snapshot", "Replace the workspace view. Send storyboardFiles separately with upsert_content.", snapshot],
  ["upsert_content", "Add or replace a card with optional local media. Pass businessId to guard the write.", scoped(card)],
  ["remove_content", "Remove a card from the view.", scoped(object({ contentId }))],
  ["set_job", "Add or update a job. Terminal jobs stay visible for five minutes.", scoped(toSchema(PanelJob))],
  ["set_rules", "Replace displayed business rules.", scoped(object({ rules: snapshot.properties.rules }))],
  ["set_calendar", "Replace displayed calendar entries.", scoped(object({ entries: snapshot.properties.calendar }))],
  ["focus_content", "Open a card and optionally try to play its preview.", scoped(object({ contentId, autoplay: { type: "boolean" } }))],
  ["get_website_request", "Read the pending request from Generar sitio web. Call generate_website through Marketing OS for that business and send the job status with set_website.",
    object(), object({ request: websiteRequest, error }, [])],
  ["set_website", "Show the website build status, local index.html path and optional screenshot served from media/.",
    toSchema(PanelWebsiteState)],
].map(([name, description, input, output]) => ({
  name, description, kind: output ? "read" : "write", input, ...(output && { output }),
}));

export const manifest = {
  schema: 1,
  id: "marketing-os",
  name: "Marketing OS",
  version: "0.3.0",
  description: "Revisa avances, contenido y calendario de tu negocio.",
  author: "Marketing OS team",
  category: "productivity",
  permissions: ["agent", "notify"],
  sdk: 8,
  contributes: { panel: { entry: "index.html", scope: "global", size: { width: 480, height: 720 } } },
  agent: {
    summary: "Send workspace projections and read the decisions made by the user in the panel.",
    actions,
  },
};

if (process.argv.includes("--write")) {
  writeFileSync(manifestUrl, JSON.stringify(manifest, null, 2) + "\n");
}

export const checkedInManifest = () => JSON.parse(readFileSync(manifestUrl, "utf8"));
