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
decision.properties.decision.maxLength = Math.max(...decision.properties.decision.enum.map(value => value.length));
const error = { type: "string", maxLength: 7, enum: ["failed", "invalid"] };
const businessId = snapshot.properties.business.properties.id;
const decisionId = { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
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

const actions = [
  ["get_pending_decisions", "Lee hasta cuatro decisiones del negocio activo. Usa el último decisionId como afterDecisionId para continuar tras un fallo transitorio.",
    object({ businessId, afterDecisionId: decisionId }, []),
    object({ businessId, decisions: list(decisionItem, 4), hasMore: { type: "boolean" },
      error: { ...error, maxLength: 8, enum: [...error.enum, "conflict"] } }, ["decisions", "hasMore"])],
  ["ack_decisions", "Confirma las decisiones tras consultar el núcleo. Envía el businessId leído y cada decisionId con applied, stale, not_found o rejected. Deja en cola los fallos transitorios.",
    scoped(object({ decisions: list(resolution, 100) }))],
  ["get_panel_state", "Consulta el negocio activo, los recuentos, las revisiones visibles y la ficha abierta.",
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
  ["set_snapshot", "Reemplaza la vista del negocio. Envía storyboardFiles por separado con upsert_content.", snapshot],
  ["upsert_content", "Añade o actualiza una ficha con medios locales opcionales. Envía businessId para acotar la escritura al negocio.", scoped(card)],
  ["remove_content", "Retira una ficha de la vista.", scoped(object({ contentId }))],
  ["set_job", "Añade o actualiza un trabajo. Los trabajos cerrados siguen visibles durante cinco minutos.", scoped(toSchema(PanelJob))],
  ["set_rules", "Reemplaza las reglas que se muestran para el negocio y sus miniaturas locales opcionales.", scoped(object({ rules: snapshot.properties.rules, attachments: list(ruleAttachment, 50) }, ["rules"]))],
  ["set_calendar", "Reemplaza las entradas del calendario que se muestran.", scoped(object({ entries: snapshot.properties.calendar }))],
  ["focus_content", "Abre una ficha e intenta reproducir su vídeo si se solicita.", scoped(object({ contentId, autoplay: { type: "boolean" } }))],
  ["get_website_request", "Lee la solicitud de Generar sitio web. Llama a generate_website en Marketing OS para ese negocio y envía el estado del trabajo con set_website.",
    object(), object({ request: websiteRequest, error }, [])],
  ["set_website", "Muestra el estado de la generación, la ruta local de index.html y una captura opcional desde media/.",
    toSchema(PanelWebsiteState)],
  ["set_intake_preview", "Entrega el resultado de inspeccionar una ruta para la solicitud activa del panel.", toSchema(PanelIntakePreview)],
  ["set_intake_batch", "Actualiza el progreso o resultado de una ingestión local en el negocio activo.", batch],
  ["set_intake_catalog", "Actualiza campañas, medios y equipos disponibles para crear piezas o usar una ruta local.", toSchema(PanelIntakeCatalog)],
].map(([name, description, input, output]) => ({
  name, description, kind: output ? "read" : "write", input, ...(output && { output }),
}));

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
    summary: "Envía el estado del negocio y consulta las decisiones guardadas en el panel.",
    actions,
  },
};

if (process.argv.includes("--write")) {
  writeFileSync(manifestUrl, JSON.stringify(manifest, null, 2) + "\n");
}

export const checkedInManifest = () => JSON.parse(readFileSync(manifestUrl, "utf8"));
