import { PanelSnapshotInput, PanelContentCard, PanelJob, PanelDecision, PanelWebsiteState,
  PanelIntakeBatch, PanelIntakeCatalog, PanelIntakePreview } from "../../packages/schemas/src/panel.ts";
import { readFileSync, writeFileSync } from "node:fs";

const manifestUrl = new URL("../../apps/deska-panel/panel.json", import.meta.url);

function toSchema(contract) {
  function stripMetadata(node) {
    if (node.properties) Object.values(node.properties).forEach(stripMetadata);
    if (node.items) stripMetadata(node.items);
    delete node.$schema;
    delete node.default;
    // Zod writes the safe-integer range on every int. It says nothing the panel does not
    // already enforce (state.js accepts only Number.isSafeInteger), and every byte of
    // schema counts against Deska's 8 KB panels_connected listing.
    // Zod writes no maxLength on an enum, and Deska requires one on every string.
    if (node.type === "string" && node.enum && node.maxLength === undefined) {
      node.maxLength = Math.max(...node.enum.map(value => value.length));
    }
    if (node.type === "integer") {
      if (node.minimum === -Number.MAX_SAFE_INTEGER) delete node.minimum;
      if (node.maximum === Number.MAX_SAFE_INTEGER) delete node.maximum;
    }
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
snapshot.properties.stylesCount = count;
snapshot.properties.contents.items.properties.styleName = { type: "string", maxLength: 120 };
snapshot.properties.contents.items.properties.styleSummary = { type: "string", maxLength: 200 };
const card = toSchema(PanelContentCard);
card.properties.styleName = { type: "string", maxLength: 120 };
card.properties.styleSummary = { type: "string", maxLength: 200 };
const { contentId, revision } = card.properties;
const reference = object({ contentId, revision });
const decision = toSchema(PanelDecision);
const error = { type: "string", maxLength: 7, enum: ["failed", "invalid"] };
const businessId = snapshot.properties.business.properties.id;
const decisionId = { type: "integer", minimum: 1 };
const decisionItem = object({ ...decision.properties, decisionId }, [...decision.required, "decisionId"]);
const outcome = { type: "string", maxLength: 9, enum: ["applied", "stale", "not_found", "rejected"] };
const resolution = object({ contentId, revision, decisionId, outcome }, ["contentId", "revision"]);
const websiteRequest = object({ businessId, requestedAt: { type: "string", maxLength: 40 } });
const ruleAttachment = object({
  id: { type: "string", maxLength: 40 },
  ruleId: { type: "string", maxLength: 40 },
  kind: { type: "string", maxLength: 9, enum: ["do", "dont", "reference"] },
  file: { type: "string", maxLength: 200 },
  caption: { type: "string", maxLength: 300 },
}, ["ruleId", "file"]);
const scoped = schema => ({ ...schema, properties: { ...schema.properties, businessId } });
const batch = toSchema(PanelIntakeBatch);
batch.properties.status.maxLength = 10;

// Order matters. Deska holds the whole panels_connected listing to 8 KB and keeps actions in
// this order while they fit; the rest are withheld from the listing but still answer through
// panel_action. The 15 schemas need about 12 KB, so they cannot all be listed. First come the
// decision and website reads and the inputs the agent builds itself for the panel's requests
// (intake, jobs, focus). Last come get_panel_state, a diagnostic read, and the payloads that
// get_panel_snapshot hands over ready to send (setRules, setSnapshot), whose action names the
// core tool's description already gives. validate-manifest.mjs prints the listed and withheld
// actions and fails when Deska would withhold a different set than withheldFromListing.
const actions = [
  ["get_pending_decisions", "Lee hasta 3 decisiones del negocio activo; envía businessId y afterDecisionId para seguir.",
    object({ businessId, afterDecisionId: decisionId }, []),
    object({ businessId, decisions: list(decisionItem, 3), hasMore: { type: "boolean" },
      error: { ...error, maxLength: 8, enum: [...error.enum, "conflict"] } }, ["decisions", "hasMore"])],
  ["ack_decisions", "Confirma decisiones tramitadas con businessId y outcome por decisionId (no fallos transitorios).",
    scoped(object({ decisions: list(resolution, 100) }))],
  ["get_website_request", "Lee la solicitud de Generar sitio web, con su negocio y su hora. El resultado va con set_website.",
    object(), object({ request: websiteRequest, error }, [])],
  ["set_intake_preview", "Entrega la vista previa de una carpeta local, o su error, para la solicitud de ingesta activa.", toSchema(PanelIntakePreview)],
  ["set_intake_batch", "Muestra el progreso o el resultado de una importación de medios.", batch],
  ["set_job", "Añade o actualiza un trabajo. Los terminados se ven cinco minutos.", scoped(toSchema(PanelJob))],
  ["focus_content", "Abre una ficha e intenta reproducir su vídeo si autoplay es true.", scoped(object({ contentId, autoplay: { type: "boolean" } }))],
  ["remove_content", "Retira una ficha de la vista.", scoped(object({ contentId }))],
  ["set_calendar", "Reemplaza las entradas del calendario.", scoped(object({ entries: snapshot.properties.calendar }))],
  ["set_website", "Estado del sitio web, ruta local de index.html y captura opcional en media/.",
    toSchema(PanelWebsiteState)],
  ["upsert_content", "Añade o actualiza una ficha con sus medios de media/, incluidos los storyboardFiles.", scoped(card)],
  ["set_intake_catalog", "Actualiza campañas, medios y equipos disponibles para crear piezas o importar.", toSchema(PanelIntakeCatalog)],
  ["get_panel_state", "Lee el negocio activo, los recuentos, las fichas visibles con su revisión y la ficha abierta.",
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
  ["set_rules", "Reemplaza las reglas del negocio y sus miniaturas opcionales de media/.", scoped(object({ rules: snapshot.properties.rules, attachments: list(ruleAttachment, 50) }, ["rules"]))],
  ["set_snapshot", "Reemplaza la vista completa del negocio. Las fichas con storyboardFiles se completan después con upsert_content.", snapshot],
].map(([name, description, input, output]) => ({
  name, description, kind: output ? "read" : "write", input, ...(output && { output }),
}));

/** Actions knowingly left past Deska's 8 KB listing. They stay callable through panel_action. */
export const withheldFromListing = ["get_panel_state", "set_rules", "set_snapshot"];

export const manifest = {
  schema: 1,
  id: "marketing-os",
  name: "Marketing OS",
  version: "0.4.0",
  description: "Revisa avances, contenido y calendario de tu negocio.",
  author: "Equipo de Marketing OS",
  category: "productivity",
  permissions: ["agent", "notify"],
  sdk: 8,
  contributes: { panel: { entry: "index.html", scope: "global", size: { width: 480, height: 720 } } },
  agent: {
    summary: "Estado de un negocio de Marketing OS y decisiones de revisión. Con businessId solo afecta a ese negocio.",
    actions,
  },
};

if (process.argv.includes("--write")) {
  writeFileSync(manifestUrl, JSON.stringify(manifest, null, 2) + "\n");
}

export const checkedInManifest = () => JSON.parse(readFileSync(manifestUrl, "utf8"));
