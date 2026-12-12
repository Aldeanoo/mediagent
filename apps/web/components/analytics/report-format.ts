import type { AnalyticsReport, SocialAnalyticsResponse, WebAnalyticsResponse } from "@mos/schemas";

export const metricLabels = {
  pageviews: "Páginas vistas", visitors: "Visitantes únicos", visits: "Visitas",
  bounces: "Rebotes", totaltime: "Tiempo total de visita (s)",
} as const;
export const trafficMessages = {
  configuration: "La configuración de Umami en el servidor está incompleta o no es válida.",
  access: "Umami rechazó el acceso al sitio. Revisa los permisos de lectura.",
  unavailable: "Umami no respondió correctamente. Inténtalo de nuevo.",
  invalid_response: "Umami devolvió un formato de estadísticas incompatible.",
};
export const socialMessage = "Métricas de redes sociales desactivadas. Puedes importarlas, recogerlas con la extensión o usar el respaldo público.";
export const qaLabel = (render: AnalyticsReport["operations"]["renders"][number]) => {
  if (!render.qa) return "Sin resultado de calidad verificable";
  const result = render.qa.passed ? "QA aprobado" : "QA con fallos";
  return render.qa.fileSha256 ? result : result + " · sin huella vinculada";
};
const pieceLabels = {
  draft: "Borrador", rendering: "En render", in_review: "En revisión", changes_requested: "Cambios solicitados",
  approved: "Aprobada", final_ready: "Final listo", scheduled: "Programada", published: "Publicada", rejected: "Rechazada",
};
const jobLabels = {
  queued: "En cola", analyzing: "Analizando", processing: "Procesando", review: "En revisión",
  approved: "Aprobado", completed: "Completado", failed: "Fallido", cancelled: "Cancelado",
};
const jobTypeLabels = {
  import: "Importación", proxy: "Proxy", contact_sheet: "Hoja de contacto", transcribe: "Transcripción",
  render_preview: "Render de previsualización", render_final: "Render final", photo_enhance: "Mejora de foto",
  qa: "Control de calidad", analytics_public_sync: "Actualizar estadísticas públicas", build_website: "Compilación web", report: "Informe",
};
export const pieceLabel = (status: keyof typeof pieceLabels) => pieceLabels[status];
export const jobLabel = (job: AnalyticsReport["operations"]["jobs"][number]) =>
  jobTypeLabels[job.type] + " · " + jobLabels[job.status];
export const renderLabel = (kind: AnalyticsReport["operations"]["renders"][number]["kind"]) =>
  kind === "preview" ? "Previsualización" : "Final";

const utc = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" });
export const dateLabel = (iso: string) => utc.format(new Date(iso)) + " UTC";
const number = new Intl.NumberFormat("es", { maximumFractionDigits: 3 });
export const numberLabel = (value: number) => number.format(value);

function markdownText(value: string) {
  return value.replace(/[\r\n]+/g, " ").replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] ?? char)
    .replace(/[\\`*_[\]]/g, "\\$&");
}

export function editorialMarkdown(
  report: AnalyticsReport,
  social?: SocialAnalyticsResponse,
  web?: WebAnalyticsResponse
) {
  const { traffic, operations } = report;
  const lines = [
    "# Informe editorial", "", "Negocio · " + markdownText(report.businessName) + " · " + report.businessId,
    "Periodo UTC · " + report.period.start + " — " + report.period.end, "Generado · " + report.generatedAt,
    "", "## Tráfico web", "", "Fuente · " + (web?.source ?? traffic.source) + " · Consulta · " + traffic.checkedAt,
  ];
  if (web?.status === "ready" && web.metrics) {
    lines.push(
      ...(web.siteId ? ["Sitio · " + web.siteId] : []),
      "",
      "- Visitantes · " + web.metrics.visitors,
      "- Visitas · " + web.metrics.visits,
      "- Páginas vistas · " + web.metrics.pageviews,
      "- Rebote · " + web.metrics.bounceRate + " %",
      "- Duración media · " + web.metrics.avgDurationSec + " s"
    );
  } else {
    switch (traffic.status) {
      case "ready":
        lines.push("Sitio · " + traffic.siteId, "", ...Object.entries(metricLabels).map(([key, label]) =>
          "- " + label + " · " + traffic.metrics[key as keyof typeof metricLabels]));
        break;
      case "empty": lines.push("Sitio · " + traffic.siteId, "Sin actividad registrada en el periodo."); break;
      case "disconnected": lines.push("Umami sin conectar."); break;
      case "error": lines.push(trafficMessages[traffic.reason]); break;
    }
  }
  lines.push("", "## Operaciones editoriales", "", "Fuente · " + operations.source,
    "", "### Piezas vinculadas al periodo · " + operations.pieces.length, "",
    ...operations.pieces.map((piece) => "- " + markdownText(piece.title) + " · " + pieceLabel(piece.status) + " · " +
      piece.id + " · Campaña " + piece.campaignId + " · Creación " + piece.createdAt + " · Actualización " + piece.updatedAt),
    "", "### Entregables renderizados · " + operations.renders.length, "",
    ...operations.renders.map((file) => "- " + renderLabel(file.kind) + " · " + file.id + " · Pieza " + file.contentId +
      " · Revisión " + file.revisionId + " · " + file.createdAt + " · SHA-256 " + file.sha256 +
      (file.renderSeconds === undefined ? "" : " · Render " + file.renderSeconds + " s") +
      " · " + qaLabel(file) + (file.qa ? " · " + file.qa.at : "")),
    "", "### Trabajos iniciados o terminados en el periodo · " + operations.jobs.length, "",
    ...operations.jobs.map((job) => "- " + jobLabel(job) + " · " + job.id + " · Alta " + job.createdAt +
      " · Intentos " + job.attempts + (job.finishedAt ? " · Fin " + job.finishedAt : "") +
      (job.elapsedSeconds === undefined ? "" : " · Tiempo desde el alta, con espera incluida " + job.elapsedSeconds + " s") +
      (job.errorCode ? " · Error " + markdownText(job.errorCode) : "") +
      (job.contentId ? " · Pieza " + job.contentId : "") + (job.revisionId ? " · Revisión " + job.revisionId : "")),
    "", "## Redes sociales", "");

  if (social && (social.daily.length > 0 || social.topPosts.length > 0)) {
    lines.push(
      "- Reproducciones · " + social.summary.views.current,
      "- Alcance · " + social.summary.reach.current,
      "- Interacciones · " + social.summary.interactions.current,
      "- Seguidores · " + social.summary.followers.current,
      ""
    );
  } else {
    lines.push(socialMessage, "");
  }
  return lines.join("\n");
}

export function downloadText(filename: string, value: string, mime: string) {
  const url = URL.createObjectURL(new Blob([value], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
