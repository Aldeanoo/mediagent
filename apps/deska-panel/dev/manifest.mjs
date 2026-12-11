import { PanelSnapshot, PanelContentCard, PanelJob, PanelDecision } from "../../../packages/schemas/src/panel.ts";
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
const snapshot = toSchema(PanelSnapshot);
delete snapshot.properties.contents.items.properties.storyboardFiles;
const card = toSchema(PanelContentCard);
const { contentId, revision } = card.properties;
const reference = object({ contentId, revision });
const decision = toSchema(PanelDecision);
decision.properties.decision.maxLength = Math.max(...decision.properties.decision.enum.map(value => value.length));
decision.properties.learnRule = { type: "boolean" };
const error = { type: "string", maxLength: 6, enum: ["failed"] };
const text = maxLength => ({ type: "string", maxLength });
const websiteRequest = object({ businessId: text(40), requestedAt: text(40) });

const actions = [
  ["set_snapshot", "Replace the workspace view. Omit storyboardFiles from contents and attach frames separately with upsert_content.", snapshot],
  ["upsert_content", "Add or replace a content card, including local preview paths and optional storyboardFiles.", card],
  ["remove_content", "Remove a card by its content ID.", object({ contentId })],
  ["set_job", "Add or update a job. Completed and failed jobs remain visible for five minutes.", toSchema(PanelJob)],
  ["set_rules", "Replace all displayed business rules.", object({ rules: snapshot.properties.rules })],
  ["set_calendar", "Replace all displayed calendar entries.", object({ entries: snapshot.properties.calendar })],
  ["focus_content", "Open a card in Contenido. If autoplay is true, try to play its preview when the panel is visible.",
    object({ contentId, autoplay: { type: "boolean" } })],
  ["get_panel_state", "Read counts and content revisions in the workspace view, plus the focused card if any.",
    object(), object({
      counts: object({
        videos: count, photos: count, analyzed: count, contents: count, jobs: count,
        rules: count, calendar: count, pendingDecisions: count,
      }),
      contents: list(reference, 50),
      focusedContent: reference,
      error,
    }, ["counts", "contents"])],
  ["get_pending_decisions", "Read the oldest four pending user decisions. Apply them through the workspace tools, acknowledge successes, then read the next batch if hasMore is true.",
    object(), object({ decisions: list(decision, 4), hasMore: { type: "boolean" }, error }, ["decisions", "hasMore"])],
  ["ack_decisions", "Acknowledge applied decisions by content ID and revision. A matching current card displays Procesando until the agent updates it.",
    object({ decisions: list(reference, 100) })],
  ["get_website_request", "Read the pending request from Generar sitio web. Call generate_website through Marketing OS for that business and send the job status with set_website.",
    object(), object({ request: websiteRequest, error }, [])],
  ["set_website", "Show the website build status, local index.html path and optional screenshot served from media/.",
    object({
      businessId: text(40), jobId: text(40), createdAt: text(40),
      status: toSchema(PanelJob).properties.status,
      localPath: text(1024), sizeBytes: count, posterFile: text(200), error: text(400),
    }, ["businessId", "jobId", "createdAt", "status"])],
].map(([name, description, input, output]) => ({
  name, description, kind: output ? "read" : "write", input, ...(output && { output }),
}));

export const manifest = {
  schema: 1,
  id: "marketing-os",
  name: "Marketing OS",
  version: "0.1.0",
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
