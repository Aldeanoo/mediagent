import { activeJobs, canReview, hasPendingDecision, mediaPath, outcomeForCard } from "./state.js";

const statusLabels = new Map(Object.entries({
  draft: ["Borrador"],
  rendering: ["Renderizando", "warning"],
  in_review: ["En revisión", "review"],
  review: ["En revisión", "review"],
  ready_for_review: ["En revisión", "review"],
  changes_requested: ["Cambios solicitados", "warning"],
  approved: ["Aprobado", "success"],
  final_ready: ["Final listo", "success"],
  scheduled: ["Programado"],
  published: ["Publicado", "success"],
  rejected: ["Rechazado", "error"],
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
  render_preview: "Generar previsualización", render_final: "Renderizar versión final",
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
const dateTime = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeZone: "UTC" });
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

function button(text, onClick, className = "button") {
  const node = el("button", { type: "button", class: className }, text);
  node.addEventListener("click", onClick);
  return node;
}

function formatDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf())) return value;
  return (/^\d{4}-\d{2}-\d{2}$/.test(value) ? dateOnly : dateTime).format(date);
}

function jobRows(state) {
  const jobs = activeJobs(state);
  if (!jobs.length) return empty("No hay trabajos recientes.");
  return listCard(el("ul", { class: "rows" }, ...jobs.map(job => {
    const title = labels.get(job.type) ?? "Trabajo de Marketing OS";
    const progress = Math.round(job.progress * 100);
    return el("li", { class: "row job" },
      el("div", { class: "line" }, el("strong", {}, title), statusBadge(job.status)),
      ...(job.label ? [muted(job.label)] : []),
      ...(job.status === "failed" ? [] : [el("div", { class: "progress" },
        el("progress", { value: job.progress, max: "1", "aria-label": title }),
        el("output", { "aria-hidden": "true" }, progress + "%"))]));
  })));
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

export function homeView(state, resolveAsset = resolveLocalAsset, pending, openContent) {
  const view = el("section", { class: "stack" });
  if (pending) view.append(el("section", { class: "alert", "data-tone": "warning" },
    el("p", {}, pending === 1 ? "1 decisión pendiente de procesar" : `${pending} decisiones pendientes de procesar`),
    button("Ver contenido", openContent, "button button-outline button-sm")));
  if (state.inventory) {
    view.append(el("section", { class: "card" },
      el("header", { class: "card-header" }, el("h2", {}, "Inventario")),
      el("div", { class: "card-content" },
        el("dl", { class: "metrics" },
          ...[
            ["Vídeos", state.inventory.videos], ["Fotos", state.inventory.photos],
            ["Analizados", state.inventory.analyzed], ["Minutos", state.inventory.totalMinutes],
          ].map(([name, value]) => el("div", {},
            el("dt", {}, name), el("dd", {}, decimal.format(value)))),
        )),
      el("div", { class: "card-footer" }, inventoryPreviews(state.inventory.thumbnailFiles ?? [], resolveAsset))));
  } else {
    view.append(empty("El inventario aparecerá cuando tu agente envíe el estado del negocio."));
  }
  const styledContents = state.contents.filter(card => card.styleName?.trim());
  const stylesCount = state.stylesCount ?? 0;
  if (stylesCount > 0 || styledContents.length > 0) {
    const countLabel = stylesCount === 1 ? "1 estilo guardado" : `${stylesCount} estilos guardados`;
    const styleCard = el("section", { class: "card style-card" },
      el("header", { class: "card-header" },
        el("div", { class: "line" },
          el("h2", {}, "Estilos"),
          badge(countLabel, stylesCount > 0 ? "review" : "neutral"))));
    const body = el("div", { class: "card-content stack" });
    if (styledContents.length) {
      body.append(el("ul", { class: "rows style-list" }, ...styledContents.slice(0, 4).map(card =>
        el("li", { class: "row line" },
          el("span", { translate: "no" }, titles(card)),
          badge(card.styleName.trim(), "neutral")))));
    } else {
      body.append(muted("Ninguna pieza reciente tiene un estilo aplicado todavía."));
    }
    styleCard.append(body);
    view.append(styleCard);
  }
  view.append(el("section", { class: "stack" }, el("h2", {}, "Trabajos recientes"), jobRows(state)));
  return view;
}

export function reviewState(state, card) {
  if (!canReview(card)) return undefined;
  return hasPendingDecision(state, card) ? "pending" : outcomeForCard(state, card);
}

function reviewStatus(card, review) {
  return review === "rejected" ? "decision_rejected" : review ?? card.status;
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

export function contentList(state, select) {
  const title = el("h2", {}, "Contenido");
  if (!state.contents.length) return el("section", { class: "stack" }, title,
    empty("Tu agente puede enviar aquí contenido para revisar."));
  const list = el("ul", { class: "rows" }, ...state.contents.map(card => {
    const control = button("", () => select(card.contentId), "item-button");
    control.append(el("span", { class: "line" }, el("strong", { translate: "no" }, titles(card)), chevron("right")),
      el("span", { class: "card-meta" }, statusBadge(reviewStatus(card, reviewState(state, card))),
        el("span", { class: "version" }, "Versión " + card.revision),
        ...(card.styleName?.trim() ? [badge(card.styleName.trim(), "review")] : [])));
    return el("li", {}, control);
  }));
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

function media(card, resolveAsset = resolveLocalAsset) {
  function asset(value, kind) {
    const path = mediaPath(value, kind);
    return path && resolveAsset(path);
  }
  const src = asset(card.videoFile, "video");
  const poster = asset(card.posterFile, "image");
  const strip = el("div", { class: "storyboard", "aria-label": "Fotogramas" });
  const frames = el("section", { class: "stack frames", hidden: "" }, el("h3", {}, "Fotogramas"), strip);
  const message = empty("El agente aún no ha enviado una previsualización.");
  message.setAttribute("role", "status");
  message.hidden = Boolean(src);
  const container = el("section", { class: "stack media", "aria-label": card.status === "final_ready" ? "Vídeo final" : "Previsualización" }, message, frames);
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
      "aria-label": card.status === "final_ready" ? "Vídeo final" : "Previsualización de vídeo",
      ...(poster && { poster }),
    });
    const player = el("figure", { class: "card player" }, video,
      el("figcaption", {}, card.status === "final_ready" ? "Entrega final" : "Previsualización"));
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

export function contentDetail(state, card, back, submit, resolveAsset) {
  const review = reviewState(state, card);
  const [label, tone] = status(reviewStatus(card, review));
  const backButton = button("Todo el contenido", back, "button button-ghost button-sm back");
  backButton.prepend(chevron("left"));
  const view = el("article", { class: "stack review-detail" },
    backButton,
    el("header", { class: "stack detail-heading" },
      el("h2", { class: "piece-title", tabindex: "-1", translate: "no" }, titles(card)),
      el("div", { class: "card-meta" }, badge(label, tone),
        el("span", { class: "version" }, "Versión " + card.revision),
        ...(card.styleName?.trim() ? [badge(card.styleName.trim(), "review")] : []),
        el("span", { class: "duration", hidden: "" }))));
  const notes = el("div", { class: "stack review-notes" });
  const decision = el("section", { class: "card decision", "aria-labelledby": "decision-title" },
    el("header", { class: "card-header" }, el("h3", { id: "decision-title" }, "Revisión")));
  const decisionBody = el("div", { class: "card-content stack" });
  if (review) decisionBody.append(el("p", { class: "alert", "data-tone": tone, role: "status" }, reviewNotices[review]));
  if (canReview(card) && (!review || review === "rejected")) {
    const feedback = el("textarea", { class: "field", maxlength: "2000", rows: "3" });
    const checkbox = el("input", { type: "checkbox" });
    const error = el("p", { id: "feedback-error", class: "alert error", role: "alert", hidden: "" });
    const changeBox = el("form", { id: "review-feedback", class: "stack change-form", hidden: "" },
      el("hr", { class: "separator" }),
      el("label", { class: "field-label" }, "Cambios para esta versión", feedback),
      error, el("label", { class: "checkbox" }, checkbox, "Guardar como regla"));
    const approve = button("Aprobar", () => send("approve"), "button");
    approve.setAttribute("aria-label", "Aprobar versión " + card.revision);
    const request = button("Pedir cambios", () => {
      changeBox.hidden = !changeBox.hidden;
      request.setAttribute("aria-expanded", String(!changeBox.hidden));
      if (!changeBox.hidden) feedback.focus();
    }, "button button-outline");
    request.setAttribute("aria-expanded", "false");
    request.setAttribute("aria-controls", changeBox.id);
    const save = el("button", { class: "button", type: "submit" }, "Enviar cambios");
    function clearError() {
      error.hidden = true;
      feedback.removeAttribute("aria-invalid");
      feedback.removeAttribute("aria-describedby");
    }
    feedback.addEventListener("input", clearError);
    const controls = [approve, request, save];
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
      controls.forEach(control => { control.disabled = true; });
      const saved = await submit(card, choice, feedback.value, checkbox.checked);
      if (!saved) controls.forEach(control => { control.disabled = false; });
    }
    changeBox.append(save);
    changeBox.addEventListener("submit", event => {
      event.preventDefault();
      send("request_changes");
    });
    decisionBody.append(el("div", { class: "actions" }, approve, request), changeBox);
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
