import {
  calendarDay, canCreateVersion, canDecide, canRework, canUse, changesBase, dashboardSummary, hasPendingDecision,
  highQualityFailed, isInUse, isPendingUse, isVersionVideoPath, mediaPath, outcomeForCard,
} from "./state.js";

const statusLabels = new Map(Object.entries({
  // Content statuses, in the order a piece moves through them.
  draft: ["Borrador"],
  rendering: ["Generando", "warning"],
  // A content is also rendering while an uploaded video becomes its next version.
  processing_upload: ["Procesando vídeo", "warning"],
  ready: ["Lista", "review"],
  // Marks of the version a card shows.
  in_use: ["En uso", "success"],
  pending_use: ["Preparando alta calidad", "warning"],
  uploaded: ["Subida"],
  scheduled: ["Programado"],
  published: ["Publicado", "success"],
  queued: ["En cola"],
  analyzing: ["Analizando", "warning"],
  processing: ["Procesando", "warning"],
  completed: ["Completado", "success"],
  failed: ["Fallido", "error"],
  cancelled: ["Cancelado"],
  planned: ["Planificado"],
  prepared: ["Preparado"],
  awaiting_confirmation: ["Por confirmar", "warning"],
  proposed: ["Propuesto"],
  confirmed: ["Confirmado", "success"],
  pending: ["Pendiente", "warning"],
  applied: ["Aplicada", "success"],
  stale: ["Desfasada", "warning"],
  not_found: ["No disponible", "error"],
  decision_rejected: ["No aplicada", "error"],
  active: ["Activa", "success"],
  inactive: ["Desactivada"],
}));
const labels = new Map(Object.entries({
  correction: "Aprendida", onboarding: "Configuración inicial", manual: "Manual", example: "Ejemplo",
  render_preview: "Generar previsualización", render_final: "Preparar alta calidad",
  analyze: "Analizar material", build_website: "Generar sitio web",
  import: "Importar material", import_path: "Importar desde equipo", intake_batch: "Subir desde navegador",
  analyze_reference: "Analizar referencia de estilo", delete_reference: "Eliminar referencia de estilo",
  proxy: "Preparar copias de revisión", contact_sheet: "Preparar fotogramas",
  transcribe: "Transcribir vídeo", photo_enhance: "Preparar fotos", qa: "Control de calidad", report: "Generar informe",
  reel: "Reel", photo: "Foto", carousel: "Carrusel", story: "Historia", post: "Publicación",
  instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", youtube: "YouTube",
  website: "Sitio web", google_business: "Perfil de Empresa en Google",
}));
const titles = card => card.title.trim() || "Contenido sin título";
const resolveLocalAsset = path => new URL(path, import.meta.url).href;
const decimal = new Intl.NumberFormat("es", { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("es", { style: "percent", maximumFractionDigits: 0 });
const dateTime = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeZone: "UTC" });
const weekDay = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const reviewNotices = {
  pending: "Decisión guardada. Pídele a tu agente que la procese.",
  applied: "El agente confirmó la decisión. Falta actualizar la ficha desde Marketing OS.",
  stale: "La versión ya no admite esta decisión. Pídele a tu agente que actualice la ficha.",
  not_found: "El agente no encontró este contenido. Pídele que actualice la ficha.",
  rejected: "El agente rechazó esta decisión. Puedes enviar una nueva cuando corresponda.",
};

export const tabs = [
  ["home", "Inicio"], ["content", "Contenido"], ["calendar", "Calendario"],
  ["rules", "Reglas"], ["web", "Sitio web"],
];

export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

const muted = text => el("p", { class: "muted" }, text);
const empty = text => el("p", { class: "alert empty" }, text);
const badge = (text, tone = "neutral") => el("span", { class: "badge", "data-tone": tone }, text);
const status = value => statusLabels.get(value) ?? ["Estado desconocido"];
const statusBadge = value => badge(...status(value));
const listCard = rows => el("div", { class: "card list-card" }, rows);
const statusOrder = [...statusLabels.keys()];

/**
 * Groups raw status counts into the labelled stages of the status map, in map order.
 * Aliases with the same label share a stage and unknown statuses close the flow.
 */
export function statusFlow(statuses) {
  const stages = new Map();
  for (const { status: value, count } of statuses) {
    const [label, tone = "neutral"] = status(value);
    const rank = statusLabels.has(value) ? statusOrder.indexOf(value) : statusOrder.length;
    const stage = stages.get(label);
    if (stage) {
      stage.count += count;
      stage.rank = Math.min(stage.rank, rank);
    } else {
      stages.set(label, { label, tone, count, rank });
    }
  }
  return [...stages.values()].sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...stage }) => stage);
}

function button(text, onClick, className = "button") {
  const node = el("button", { type: "button", class: className }, text);
  node.addEventListener("click", onClick);
  return node;
}

function formatDate(value) {
  const date = new Date(value);
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  // An impossible stored day such as 2026-02-30 stays as written instead of rolling over.
  if (!Number.isFinite(date.valueOf()) || (dayOnly && !calendarDay(value))) return value;
  return (dayOnly ? dateOnly : dateTime).format(date);
}

function jobItem(job) {
  const title = labels.get(job.type) ?? "Trabajo de Marketing OS";
  const progress = Math.round(job.progress * 100);
  return el("li", { class: "row job" },
    el("div", { class: "line" }, el("strong", {}, title), statusBadge(job.status)),
    ...(job.label ? [muted(job.label)] : []),
    ...(job.status === "failed" ? [] : [el("div", { class: "progress" },
      el("progress", { value: job.progress, max: "1", "aria-label": title }),
      el("output", { "aria-hidden": "true" }, progress + "%"))]));
}

export function emptyWorkspace() {
  return el("section", { class: "alert empty empty-workspace" },
    el("h2", {}, "Aún no hay un negocio conectado"),
    el("p", {}, "Abre una tarea de Marketing OS en Deska y permite el acceso al MCP del panel. Pide a tu agente que envíe el estado del negocio."),
    el("details", { class: "technical" }, el("summary", {}, "Acciones para el agente"),
      el("p", {}, el("code", {}, "get_panel_snapshot"), " → ", el("code", {}, "set_snapshot"))));
}

function inventoryPreviews(files, resolveAsset) {
  const strip = el("div", { class: "inventory-previews" });
  const fallback = muted("El agente aún no ha enviado miniaturas del inventario.");
  for (const [index, file] of files.entries()) {
    const path = mediaPath(file, "image");
    if (!path) continue;
    const image = el("img", { alt: `Miniatura ${index + 1} del inventario`, width: "80", height: "80", loading: "lazy", src: resolveAsset(path) });
    image.addEventListener("error", () => {
      image.remove();
      fallback.hidden = strip.children.length > 0;
      fallback.textContent = "Las miniaturas del inventario no están disponibles.";
    }, { once: true });
    strip.append(image);
  }
  fallback.hidden = strip.children.length > 0;
  return el("div", { class: "stack" }, strip, fallback);
}

const amount = (value, one, many) => `${decimal.format(value)} ${value === 1 ? one : many}`;
/** Formats a day `dashboardSummary` already validated as YYYY-MM-DD. */
const dayLabel = day => weekDay.format(new Date(day));
const linkButton = (text, onClick) => button(text, onClick, "button button-ghost button-sm link text-link");
const outlineButton = (text, onClick) => button(text, onClick, "button button-outline button-sm");

function kpi(label, value, note, action) {
  return el("div", { class: "kpi" },
    el("dt", {}, label),
    el("dd", { class: "kpi-value" }, value),
    el("dd", { class: "kpi-note" }, note),
    ...(action ? [el("dd", { class: "kpi-action" }, action)] : []));
}

function dashboardBlock(title, body, link) {
  return el("section", { class: "card dash-card" },
    el("header", { class: "card-header dash-head" }, el("h2", {}, title), ...(link ? [link] : [])),
    el("div", { class: "card-content" }, body));
}

function emptyBlock(text, action) {
  return el("div", { class: "dash-empty" }, el("p", {}, text), ...(action ? [action] : []));
}

function flowBlock(flow, total, emptyText, emptyAction) {
  const bar = el("div", { class: "flow-bar", "aria-hidden": "true" });
  for (const stage of flow) {
    const segment = el("span", { class: "flow-segment", "data-tone": stage.tone, title: `${stage.label}: ${stage.count}` });
    segment.style.flexGrow = String(stage.count);
    bar.append(segment);
  }
  const body = total ? el("div", { class: "stack flow" }, bar,
    el("ul", { class: "flow-legend", "aria-label": "Piezas por estado" }, ...flow.map(stage =>
      el("li", {}, el("span", { class: "swatch", "data-tone": stage.tone, "aria-hidden": "true" }),
        el("span", {}, stage.label), el("span", { class: "flow-count" }, decimal.format(stage.count))))))
    : el("div", { class: "stack flow" }, bar,
      emptyBlock(emptyText, emptyAction));
  return dashboardBlock("Flujo de piezas", body, el("span", { class: "muted" }, amount(total, "pieza", "piezas")));
}

/**
 * Everything the home dashboard paints: `dashboardSummary` plus the titles and review
 * statuses of the pieces it names. panel.js keys the render on this value, so `homeView`
 * must read nothing else.
 */
export function homeModel(state, now = Date.now()) {
  const summary = dashboardSummary(state, now);
  const cards = new Map(state.contents.map(card => [card.contentId, card]));
  return {
    ...summary,
    styles: {
      count: state.stylesCount ?? 0,
      contents: state.contents
        .filter(card => card.styleName?.trim())
        .slice(0, 4)
        .map(card => ({ contentId: card.contentId, title: titles(card), styleName: card.styleName.trim() })),
    },
    contents: { ...summary.contents, latest: summary.contents.latest.map(card => contentRow(state, card)) },
    calendar: { ...summary.calendar, upcoming: summary.calendar.upcoming.map(entry => {
      const card = cards.get(entry.contentId);
      return { ...entry, title: card ? titles(card) : null };
    }) },
  };
}

/**
 * Home dashboard, drawn only from `homeModel`. The handlers reuse the panel's existing
 * flows (tabs, review sheet, intake dialog and website request).
 */
export function homeView(model, {
  resolveAsset = resolveLocalAsset, openTab, openContent, upload, createPiece, buildWebsite,
}) {
  const { material, contents, jobs, calendar, rules, decisions, website, styles } = model;
  const flow = statusFlow(contents.statuses);
  const failedJobs = jobs.recent.filter(job => job.status === "failed").length;
  const [nextEntry] = calendar.upcoming;
  const [firstToReview] = contents.toReview;
  // A piece is cut from imported material, so an empty flow points at whichever step is missing.
  const nextStep = material.total ? outlineButton("Crear pieza", createPiece) : outlineButton("Subir contenido", upload);
  const view = el("div", { class: "dashboard" });

  if (decisions.pending) view.append(el("section", { class: "alert", "data-tone": "warning" },
    el("p", {}, decisions.pending === 1 ? "1 decisión pendiente de procesar" : `${decisions.pending} decisiones pendientes de procesar`),
    button("Ver contenido", () => openTab("content"), "button button-outline button-sm")));

  const overview = el("section", { class: "card kpi-card", "aria-labelledby": "dashboard-summary" },
    el("h2", { id: "dashboard-summary", class: "visually-hidden" }, "Resumen"),
    el("dl", { class: "kpi-grid" },
      kpi("Material", decimal.format(material.total),
        material.total ? `${amount(material.videos, "vídeo", "vídeos")} · ${amount(material.photos, "foto", "fotos")}` : "Aún no hay vídeos ni fotos",
        material.total ? null : linkButton("Sube material", upload)),
      kpi("Analizado", percent.format(material.analyzedPercent / 100),
        material.total ? `${decimal.format(material.analyzed)} de ${decimal.format(material.total)}` : "Sin material que analizar"),
      kpi("Piezas", decimal.format(contents.total),
        contents.total ? `${decimal.format(contents.inUse)} en uso` : material.total ? "Aún no hay piezas" : "Primero hace falta material",
        contents.total || !material.total ? null : linkButton("Crea una pieza", createPiece)),
      kpi("Por revisar", decimal.format(contents.toReview.length),
        firstToReview ? (contents.toReview.length === 1 ? "Espera tu decisión" : "Esperan tu decisión") : "Nada pendiente de tu revisión",
        firstToReview ? linkButton("Revisar", () => openContent(firstToReview)) : null),
      kpi("Trabajos activos", decimal.format(jobs.running),
        failedJobs ? amount(failedJobs, "fallo reciente", "fallos recientes") : jobs.running ? "En marcha ahora" : "Ninguno en marcha"),
      kpi("Próximos 7 días", decimal.format(calendar.nextWeek),
        nextEntry ? "Siguiente: " + dayLabel(nextEntry.day) : "Nada programado",
        calendar.nextWeek ? null : linkButton("Ver calendario", () => openTab("calendar"))),
      kpi("Reglas activas", decimal.format(rules.active),
        rules.total > rules.active ? `de ${amount(rules.total, "regla", "reglas")}` : rules.active ? "Se aplican en cada edición" : "Aún no hay reglas",
        rules.active ? null : linkButton("Ver reglas", () => openTab("rules"))),
      kpi("Decisiones en cola", decimal.format(decisions.pending),
        decisions.pending === 1 ? "Pídele a tu agente que la procese"
          : decisions.pending ? "Pídele a tu agente que las procese" : "Ninguna por procesar")));
  if (material.thumbnailFiles.length) {
    overview.append(el("div", { class: "kpi-media" }, inventoryPreviews(material.thumbnailFiles, resolveAsset)));
  }

  const jobsBlock = dashboardBlock("Trabajos en curso", jobs.recent.length
    ? el("ul", { class: "rows" }, ...jobs.recent.slice(0, 4).map(jobItem),
      ...(jobs.recent.length > 4 ? [el("li", { class: "row muted" }, `Y ${amount(jobs.recent.length - 4, "trabajo más", "trabajos más")}`)] : []))
    : emptyBlock("Ningún trabajo en marcha. Al importar material o crear una pieza, verás aquí su progreso.",
      // Without pieces the flow block right above already offers the next step.
      contents.total ? outlineButton("Crear pieza", createPiece) : null));
  const upcomingBlock = dashboardBlock("Próximas publicaciones", calendar.upcoming.length
    ? el("ul", { class: "rows" }, ...calendar.upcoming.map(entry => el("li", { class: "row stack upcoming" },
      el("div", { class: "line" }, el("time", { datetime: entry.date }, dayLabel(entry.day)), statusBadge(entry.status)),
      el("div", { class: "line" }, entry.title ? button(entry.title, () => openContent(entry.contentId), "button button-ghost button-sm link")
        : el("span", {}, "Publicación sin ficha"), el("span", { class: "muted" }, labels.get(entry.platform.toLowerCase()) ?? "Otra plataforma")))))
    : emptyBlock("No hay publicaciones en los próximos días. Tu agente planifica el calendario con las piezas que tienen una versión en uso.",
      outlineButton("Abrir calendario", () => openTab("calendar"))),
  calendar.upcoming.length ? linkButton("Ver todo", () => openTab("calendar")) : null);
  // Without pieces the flow block already explains the empty list and its next step.
  const latestBlock = contents.latest.length ? dashboardBlock("Últimas piezas",
    el("ul", { class: "rows" }, ...contents.latest.map(row => contentItem(row, openContent))),
    linkButton("Ver todo", () => openTab("content"))) : null;
  const stylesBlock = styles && (styles.count > 0 || styles.contents.length > 0)
    ? dashboardBlock(
      "Estilos",
      styles.contents.length
        ? el("ul", { class: "rows style-list" }, ...styles.contents.map(item =>
          el("li", { class: "row line" },
            button(item.title, () => openContent(item.contentId), "button button-ghost button-sm link"),
            badge(item.styleName, "neutral"))))
        : muted("Ninguna pieza reciente tiene un estilo aplicado todavía."),
      badge(styles.count === 1 ? "1 estilo guardado" : `${styles.count} estilos guardados`, styles.count > 0 ? "review" : "neutral"),
    )
    : null;
  const rulesBlock = dashboardBlock("Reglas activas", rules.preview.length
    ? el("div", { class: "stack" },
      el("ul", { class: "rows" }, ...rules.preview.map(rule => el("li", { class: "row stack rule-preview" },
        el("p", { class: "clamp" }, rule.text),
        el("span", { class: "muted" }, labels.get(rule.source) ?? "Origen sin especificar")))),
      outlineButton(rules.total === 1 ? "Ver la regla" : `Ver las ${decimal.format(rules.total)} reglas`, () => openTab("rules")))
    : emptyBlock("Aún no hay reglas activas. Se crean en la configuración inicial y al guardar un cambio como regla.",
      outlineButton("Ver reglas", () => openTab("rules"))));

  const websiteAction = website.busy
    ? button("Ver estado del sitio web", () => openTab("web"), "button button-outline")
    : button("Generar sitio web", buildWebsite, "button button-outline");
  view.append(overview,
    flowBlock(flow, contents.total, material.total
      ? "Aún no hay piezas. Crea la primera y aquí verás su avance, del borrador a la publicación."
      : "Aún no hay piezas porque falta material. Sube vídeos o fotos y aquí verás cada pieza, del borrador a la publicación.",
    nextStep),
    el("div", { class: "dashboard-grid" }, ...[jobsBlock, upcomingBlock, latestBlock, stylesBlock, rulesBlock].filter(Boolean)),
    el("section", { class: "stack quick-actions", "aria-labelledby": "dashboard-actions" },
      el("h2", { id: "dashboard-actions" }, "Acciones rápidas"),
      el("div", { class: "quick-grid" },
        button("Subir contenido", upload, "button button-outline"),
        button("Crear pieza", createPiece, "button button-outline"),
        websiteAction)));
  return view;
}

export function reviewState(state, card) {
  if (!canDecide(card)) return undefined;
  return hasPendingDecision(state, card) ? "pending" : outcomeForCard(state, card);
}

function reviewStatus(card, review) {
  return review === "rejected" ? "decision_rejected"
    : review ?? (card.status === "rendering" && card.processingUpload ? "processing_upload" : card.status);
}

function chevron(direction) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = document.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("class", "chevron");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", direction === "left" ? "M10 4 6 8l4 4" : "m6 4 4 4-4 4");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.5");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

/** What a content list row shows: title, version, optional style and the status the user should see. */
function contentRow(state, card) {
  return { contentId: card.contentId, title: titles(card), revision: card.revision,
    status: reviewStatus(card, reviewState(state, card)), styleName: card.styleName?.trim() || undefined };
}

function contentItem(row, select) {
  const control = button("", () => select(row.contentId), "item-button");
  control.append(el("span", { class: "line" }, el("strong", { translate: "no" }, row.title), chevron("right")),
    el("span", { class: "card-meta" }, statusBadge(row.status),
      el("span", { class: "version" }, "v" + row.revision),
      ...(row.styleName ? [badge(row.styleName, "review")] : [])));
  return el("li", {}, control);
}

export function contentList(state, select) {
  const title = el("h2", {}, "Contenido");
  if (!state.contents.length) return el("section", { class: "stack" }, title,
    empty("Tu agente puede enviar aquí contenido para revisar."));
  const list = el("ul", { class: "rows" }, ...state.contents.map(card => contentItem(contentRow(state, card), select)));
  return el("section", { class: "stack" }, title, listCard(list));
}

export function updatePreviewDuration(view) {
  const duration = view?.querySelector(".duration");
  if (!duration) return;
  const video = view.querySelector("video");
  duration.hidden = !video || video.error !== null || !Number.isFinite(video.duration);
  if (!duration.hidden) {
    const seconds = Math.round(video.duration);
    duration.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }
}

/**
 * A reworked version keeps its file names, so the URL carries the card's updatedAt and the
 * webview fetches the new bytes. Inline blob: and data: URLs already name their bytes.
 */
function freshUrl(href, version) {
  if (!version || /^(blob|data):/i.test(href)) return href;
  const url = new URL(href, location.href);
  url.searchParams.set("v", version);
  return url.href;
}

function media(card, resolveAsset = resolveLocalAsset) {
  function asset(value, kind) {
    const path = mediaPath(value, kind);
    return path && freshUrl(resolveAsset(path), card.updatedAt);
  }
  const inUse = isInUse(card);
  const src = asset(card.videoFile, "video");
  const poster = asset(card.posterFile, "image");
  const strip = el("div", { class: "storyboard", "aria-label": "Fotogramas" });
  const frames = el("section", { class: "stack frames", hidden: "" }, el("h3", {}, "Fotogramas"), strip);
  const message = empty("El agente aún no ha enviado una previsualización.");
  message.setAttribute("role", "status");
  message.hidden = Boolean(src);
  const container = el("section", { class: "stack media", "aria-label": inUse ? "Vídeo en uso" : "Previsualización" }, message, frames);
  function showPlaybackError() {
    message.textContent = strip.children.length
      ? "No se pudo reproducir el vídeo. Puedes revisar los fotogramas disponibles."
      : "No se pudo reproducir el vídeo. Pide a tu agente que vuelva a copiar la previsualización.";
    message.className = "alert error";
    message.hidden = false;
  }
  const imagePaths = card.storyboardFiles?.length ? card.storyboardFiles : poster ? [card.posterFile] : [];
  imagePaths.forEach((frame, index) => {
    const path = asset(frame, "image");
    if (!path) return;
    const image = el("img", { alt: `Fotograma ${index + 1}`, width: "90", height: "160", loading: "lazy", src: path });
    image.addEventListener("error", () => {
      image.remove();
      frames.hidden = !strip.children.length;
      if (src && !message.hidden) showPlaybackError();
    }, { once: true });
    strip.append(image);
  });
  frames.hidden = !strip.children.length;
  if (src) {
    const video = el("video", {
      controls: "", playsinline: "", preload: "auto",
      "aria-label": inUse ? "Vídeo de la versión en uso" : "Previsualización de vídeo",
      ...(poster && { poster }),
    });
    const player = el("figure", { class: "card player" }, video,
      el("figcaption", {}, inUse ? "Versión en uso" : "Previsualización"));
    const syncDuration = () => updatePreviewDuration(video.closest(".review-detail"));
    video.addEventListener("loadedmetadata", syncDuration);
    video.addEventListener("emptied", syncDuration);
    const retry = button("Reintentar vídeo", () => {
      retry.hidden = true;
      message.hidden = true;
      player.hidden = false;
      video.load();
    }, "button button-outline");
    retry.hidden = true;
    video.addEventListener("error", () => {
      showPlaybackError();
      syncDuration();
      player.hidden = true;
      retry.hidden = false;
    });
    video.src = src;
    container.prepend(player);
    container.append(retry);
  }
  return container;
}

/** What the person reads about the version on screen and the one in use. */
function versionNote(state, card) {
  if (card.status === "rendering" && card.processingUpload) {
    return "Procesando vídeo. La versión nueva aparecerá cuando termine; la versión en uso no cambia.";
  }
  if (card.status === "rendering") return "Se está generando la vista previa de esta versión.";
  if (isInUse(card)) return "Es la versión en uso.";
  if (isPendingUse(card)) {
    if (highQualityFailed(card)) return null;
    return card.inUseRevisionId
      ? "Se está preparando en alta calidad. La versión en uso no cambia hasta que termine."
      : "Se está preparando en alta calidad. Estará en uso cuando termine.";
  }
  const preview = card.status === "draft" ? " Aún no tiene una vista previa revisada." : "";
  return (card.inUseRevisionId ? "Otra versión sigue en uso." : "Ninguna versión está en uso todavía.") + preview;
}

/** The mark of the version on screen: in use or getting its high quality file. */
function versionMark(state, card) {
  if (isInUse(card)) return statusBadge("in_use");
  if (isPendingUse(card) && !highQualityFailed(card)) return statusBadge("pending_use");
  return null;
}

export function contentDetail(state, card, back, submit, resolveAsset) {
  const review = reviewState(state, card);
  const [label, tone] = status(reviewStatus(card, review));
  const backButton = button("Todo el contenido", back, "button button-ghost button-sm back");
  backButton.prepend(chevron("left"));
  const mark = versionMark(state, card);
  const view = el("article", { class: "stack review-detail" },
    backButton,
    el("header", { class: "stack detail-heading" },
      el("h2", { class: "piece-title", tabindex: "-1", translate: "no" }, titles(card)),
      el("div", { class: "card-meta" }, badge(label, tone), ...(mark ? [mark] : []),
        el("span", { class: "version" }, "v" + card.revision),
        ...(card.uploaded ? [statusBadge("uploaded")] : []),
        ...(card.styleName?.trim() ? [badge(card.styleName.trim(), "review")] : []),
        el("span", { class: "duration", hidden: "" }))));
  const notes = el("div", { class: "stack review-notes" });
  const decision = el("section", { class: "card decision", "aria-labelledby": "decision-title" },
    el("header", { class: "card-header" }, el("h3", { id: "decision-title" }, "Esta versión")));
  const decisionBody = el("div", { class: "card-content stack" });
  const note = versionNote(state, card);
  if (note) decisionBody.append(el("p", { class: "muted" }, note));
  const failedHighQuality = highQualityFailed(card);
  if (failedHighQuality) {
    decisionBody.append(el("p", { class: "alert error" }, "No se pudo preparar la alta calidad. La versión en uso no ha cambiado."));
  }
  if (card.uploaded) decisionBody.append(uploadSummary(card));
  if (review) decisionBody.append(el("p", { class: "alert", "data-tone": tone, role: "status" }, reviewNotices[review]));
  if (canDecide(card) && (!review || review === "rejected")) {
    const feedback = el("textarea", { class: "field", maxlength: "2000", rows: "3" });
    const checkbox = el("input", { type: "checkbox" });
    const error = el("p", { id: "feedback-error", class: "alert error", role: "alert", hidden: "" });
    const reworkBlocked = !canRework(card);
    const reworkReason = isInUse(card) || isPendingUse(card) ? "Esta versión está en uso" : "Esta versión es un vídeo subido";
    const mode = el("select", {
      class: "field mode-select", name: "mode", "aria-label": "Dónde aplicar los cambios",
      ...(reworkBlocked && { "aria-describedby": "mode-reason" }),
    }, new Option("Crear nueva versión", "new"), new Option("Trabajar en la actual", "replace"));
    mode.options[1].disabled = reworkBlocked;
    const changeBox = el("form", { id: "review-feedback", class: "stack change-form", hidden: "" },
      el("hr", { class: "separator" }),
      el("label", { class: "field-label" }, "Qué quieres cambiar de v" + changesBase(card), feedback),
      error, el("label", { class: "checkbox" }, checkbox, "Guardar como regla"));
    const use = failedHighQuality ? button("Reintentar alta calidad", () => send("use_revision"), "button")
      : canUse(card) && !isPendingUse(card) ? button("Usar esta versión", () => send("use_revision"), "button") : null;
    const upload = uploadForm(card, path => decide(() => submit(card, "upload_version", path)));
    // One form open at a time: opening one closes the other.
    function toggle(control, form, other, otherControl, field) {
      form.hidden = !form.hidden;
      control.setAttribute("aria-expanded", String(!form.hidden));
      if (!form.hidden && !other.hidden) {
        other.hidden = true;
        otherControl.setAttribute("aria-expanded", "false");
      }
      if (!form.hidden) field.focus();
    }
    const request = button("Crear otra versión", () => toggle(request, changeBox, upload.form, upload.toggle, feedback),
      "button button-outline");
    request.setAttribute("aria-expanded", "false");
    request.setAttribute("aria-controls", changeBox.id);
    upload.toggle.addEventListener("click", () => toggle(upload.toggle, upload.form, changeBox, request, upload.field));
    const createBlocked = !canCreateVersion(card);
    request.disabled = createBlocked;
    const save = el("button", { class: "button", type: "submit" }, "Enviar cambios");
    function clearError() {
      error.hidden = true;
      feedback.removeAttribute("aria-invalid");
      feedback.removeAttribute("aria-describedby");
    }
    feedback.addEventListener("input", clearError);
    const controls = [use, request, save, mode, upload.toggle, upload.save].filter(Boolean);
    /** Locks every control while a decision is saved, and gives them back if it was not. */
    async function decide(save) {
      controls.forEach(control => { control.disabled = true; });
      if (!await save()) controls.forEach(control => { control.disabled = control === request && createBlocked; });
    }
    async function send(choice) {
      clearError();
      if (choice === "request_changes" && !feedback.value.trim()) {
        feedback.setAttribute("aria-invalid", "true");
        feedback.setAttribute("aria-describedby", error.id);
        error.textContent = "Describe los cambios antes de enviarlos.";
        error.hidden = false;
        feedback.focus();
        return;
      }
      await decide(() => submit(card, choice, feedback.value, checkbox.checked, mode.value));
    }
    changeBox.append(el("div", { class: "submit-row" }, save, mode,
      ...(reworkBlocked ? [el("span", { id: "mode-reason", class: "muted" }, reworkReason)] : [])));
    changeBox.addEventListener("submit", event => {
      event.preventDefault();
      send("request_changes");
    });
    decisionBody.append(el("div", { class: "actions" }, ...(use ? [use] : []), request, upload.toggle),
      ...(createBlocked ? [el("p", { class: "muted" }, "Este contenido solo tiene vídeos subidos. Sube otro vídeo para crear otra versión.")]
        : card.uploaded ? [el("p", { class: "muted" }, `Crear otra versión parte de v${card.planBase}, la última versión generada.`)] : []),
      changeBox, upload.form);
  }
  if (decisionBody.children.length) {
    decision.append(decisionBody);
    notes.append(decision);
  }
  if (card.styleName?.trim() || card.styleSummary?.trim()) {
    const styleSection = el("section", { class: "card style-card" },
      el("header", { class: "card-header" },
        el("div", { class: "line" },
          el("h3", {}, "Estilo aplicado"),
          ...(card.styleName?.trim() ? [badge(card.styleName.trim(), "review")] : []))),
      ...(card.styleSummary?.trim()
        ? [el("div", { class: "card-content" }, el("p", { class: "muted" }, card.styleSummary.trim()))]
        : []));
    notes.append(styleSection);
  }
  if (card.caption) notes.append(el("section", { class: "stack" },
    el("h3", {}, "Texto de la publicación"), el("p", { class: "copy", translate: "no" }, card.caption)));
  if (card.qaSummary) notes.append(el("section", { class: "stack" },
    el("h3", {}, "Control de calidad"), el("p", { class: "copy" }, card.qaSummary)));
  notes.append(el("details", { class: "technical" }, el("summary", {}, "Detalle técnico"),
    el("code", { translate: "no" }, card.contentId)));
  view.append(el("div", { class: "review-layout" }, media(card, resolveAsset), notes));
  return view;
}

/** An uploaded version has no edit plan: it says so, with its warnings and the conversion notice, one per line. */
function uploadSummary(card) {
  const notes = (card.uploadNotes ?? "").split("\n").map(line => line.trim()).filter(Boolean);
  return el("div", { class: "stack upload-summary" },
    el("p", { class: "muted" }, "Vídeo subido: no tiene plan de edición, así que no se puede editar."),
    ...(notes.length ? [el("ul", { class: "upload-notes", "aria-label": "Avisos del vídeo subido" },
      ...notes.map(note => el("li", {}, note)))] : []));
}

/**
 * "Subir vídeo": Deska cannot open a file picker on the computer that runs the agent, so the person
 * types the path of the video there and the agent uploads it (MCP upload_version). From a browser,
 * the Web App uploads the file itself.
 */
function uploadForm(card, send) {
  const field = el("input", {
    class: "field", name: "videoPath", type: "text", maxlength: "512", autocomplete: "off", spellcheck: "false",
    placeholder: "C:\\Users\\…\\Videos\\final.mp4",
  });
  const error = el("p", { id: "upload-error", class: "alert error", role: "alert", hidden: "" });
  const save = el("button", { class: "button", type: "submit" }, "Enviar ruta");
  const toggle = button("Subir vídeo", () => {}, "button button-outline");
  const form = el("form", { id: "version-upload", class: "stack change-form", hidden: "" },
    el("hr", { class: "separator" }),
    el("label", { class: "field-label" }, "Ruta del vídeo en el equipo de Deska", field),
    error,
    el("p", { class: "muted" }, `Será v${card.revision + 1}. Tu agente lo copia y lo comprueba: MP4 o MOV vertical (9:16), ` +
      "de 720×1280 como mínimo y hasta 500 MB. Para subirlo desde el navegador, usa Estudio de contenido en la Web App."),
    el("div", { class: "submit-row" }, save));
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", form.id);
  field.addEventListener("input", () => {
    error.hidden = true;
    field.removeAttribute("aria-invalid");
    field.removeAttribute("aria-describedby");
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const value = field.value.trim();
    if (!isVersionVideoPath(value)) {
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", error.id);
      error.textContent = "Escribe la ruta completa de un vídeo MP4 o MOV de ese equipo.";
      error.hidden = false;
      field.focus();
      return;
    }
    send(value);
  });
  return { toggle, form, field, save };
}

export function calendarView(state, select) {
  const view = el("section", { class: "stack" }, el("h2", {}, "Calendario"));
  const cards = new Map(state.contents.map(card => [card.contentId, card]));
  const sorted = [...state.calendar].sort((a, b) => a.date.localeCompare(b.date));
  if (!sorted.length) return el("section", { class: "stack" }, el("h2", {}, "Calendario"),
    empty("No hay publicaciones en el calendario."));
  view.append(listCard(el("ul", { class: "rows" }, ...sorted.map(entry => {
    const card = cards.get(entry.contentId);
    return el("li", { class: "row stack" },
      el("div", { class: "line" }, el("time", { datetime: entry.date }, formatDate(entry.date)),
        statusBadge(entry.status)),
      el("div", { class: "line" }, card ? button(titles(card), () => select(card.contentId), "button button-ghost button-sm link")
        : el("span", {}, "Publicación sin ficha"), el("span", { class: "muted" }, labels.get(entry.platform.toLowerCase()) ?? "Otra plataforma")),
      ...(!card ? [el("details", { class: "technical" }, el("summary", {}, "Detalle técnico"), el("code", { translate: "no" }, entry.contentId))] : []));
  }))));
  return view;
}

const attachmentKinds = {
  do: ["Así sí", "success"],
  dont: ["Así no", "error"],
  reference: ["Referencia", "neutral"],
};

function ruleAttachmentStrip(items, resolveAsset) {
  if (!items.length) return null;
  const grid = el("div", { class: "rule-attachments", "aria-label": "Imágenes de referencia" });
  for (const [index, att] of items.entries()) {
    const path = mediaPath(att.file, "image");
    if (!path) continue;
    const [kindLabel, tone] = attachmentKinds[att.kind] ?? attachmentKinds.reference;
    const figure = el("figure", { class: "rule-attachment" });
    const image = el("img", {
      src: resolveAsset(path),
      alt: att.caption?.trim() || `${kindLabel} · referencia ${index + 1}`,
      width: "96",
      height: "96",
      loading: "lazy",
    });
    image.addEventListener("error", () => {
      figure.remove();
      if (!grid.children.length) grid.remove();
    }, { once: true });
    const caption = el("figcaption", { class: "rule-attachment-meta" }, badge(kindLabel, tone));
    if (att.caption?.trim()) caption.append(el("span", { class: "muted" }, att.caption.trim()));
    figure.append(image, caption);
    grid.append(figure);
  }
  return grid.children.length ? grid : null;
}

export function rulesView(state, resolveAsset = resolveLocalAsset) {
  const view = el("section", { class: "stack" }, el("h2", {}, "Reglas"));
  const attachmentsByRule = new Map();
  for (const att of state.ruleAttachments ?? []) {
    const list = attachmentsByRule.get(att.ruleId) ?? [];
    list.push(att);
    attachmentsByRule.set(att.ruleId, list);
  }
  view.append(state.rules.length ? listCard(el("ul", { class: "rows" }, ...state.rules.map(rule => {
    const strip = ruleAttachmentStrip(attachmentsByRule.get(rule.id) ?? [], resolveAsset);
    return el("li", { class: "row stack" }, el("p", { class: "copy" }, rule.text),
      el("div", { class: "line" }, badge(labels.get(rule.source) ?? "Origen sin especificar"),
        statusBadge(rule.active === false ? "inactive" : "active")),
      ...(strip ? [strip] : []));
  }))) : empty("El agente aún no ha enviado reglas para este negocio."));
  return view;
}

export function webView(state, onBuild, resolveAsset = resolveLocalAsset) {
  const view = el("section", { class: "stack" }, el("h2", {}, "Sitio web"));
  if (!state.business) {
    view.append(empty("Conecta un negocio para generar su sitio web."));
    return view;
  }
  const { website, websiteRequest } = state;
  const building = website && !["completed", "failed", "cancelled"].includes(website.status);
  const build = button(website?.status === "completed" ? "Volver a generar" : "Generar sitio web", onBuild, "button");
  build.disabled = Boolean(websiteRequest || building);
  view.append(build);
  if (websiteRequest) view.append(el("p", { role: "status", class: "alert", "data-tone": "warning" }, "Solicitud guardada. Pídele a tu agente que genere el sitio web."));
  if (!website) return view;

  view.append(el("div", { class: "card-meta", role: "status" }, statusBadge(website.status)));
  if (website.error) view.append(el("p", { class: "alert error" }, website.error));
  if (website.sizeBytes !== undefined) view.append(muted(`${decimal.format(website.sizeBytes / 1_000_000)} MB`));
  const poster = mediaPath(website.posterFile, "image");
  if (poster) {
    const image = el("img", { class: "website-poster", src: resolveAsset(poster), alt: "Captura del sitio web" });
    image.addEventListener("error", () => image.replaceWith(muted("Captura no disponible.")), { once: true });
    view.append(image);
  } else if (website.status === "completed") {
    view.append(muted("Captura no disponible."));
  }
  if (website.localPath) view.append(el("details", { class: "technical" },
    el("summary", {}, "Ruta local"), el("code", { translate: "no" }, website.localPath)));
  return view;
}

export function headerText(state) {
  return state.updatedAt ? "Último estado recibido: " + formatDate(state.updatedAt) : "Esperando el estado de tu agente";
}
