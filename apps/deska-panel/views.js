import { activeJobs, canReview, hasPendingDecision, mediaPath, outcomeForCard } from "./state.js";

const labels = new Map(Object.entries({
  draft: "Borrador", rendering: "Renderizando", in_review: "En revisión", review: "En revisión",
  ready_for_review: "En revisión", changes_requested: "Cambios solicitados", approved: "Aprobado",
  final_ready: "Final listo", scheduled: "Programado", published: "Publicado", rejected: "Rechazado",
  queued: "En cola", analyzing: "Analizando", processing: "Procesando", completed: "Completado",
  failed: "Fallido", cancelled: "Cancelado", planned: "Planificado", pending: "Pendiente",
  correction: "Corrección", onboarding: "Configuración inicial", manual: "Añadida manualmente", example: "Ejemplo",
  render_preview: "Generar previsualización", render_final: "Renderizar versión final",
  analyze: "Analizar material", build_website: "Generar sitio web",
  import: "Importar material", proxy: "Preparar copias de revisión", contact_sheet: "Preparar fotogramas",
  transcribe: "Transcribir vídeo", photo_enhance: "Preparar fotos", qa: "Control de calidad", report: "Generar informe",
  reel: "Reel", photo: "Foto", carousel: "Carrusel", story: "Historia", post: "Publicación",
  instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", youtube: "YouTube",
  website: "Sitio web", google_business: "Perfil de Empresa en Google",
  prepared: "Preparado", awaiting_confirmation: "Por confirmar", proposed: "Propuesto", confirmed: "Confirmado",
}));
const label = value => labels.get(value) ?? "Estado desconocido";
const titles = card => card.title.trim() || "Contenido sin título";
const resolveLocalAsset = path => new URL(path, import.meta.url).href;
const decimal = new Intl.NumberFormat("es", { maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeZone: "UTC" });
const reviewNotices = {
  pending: ["Pendiente", "Decisión guardada. Pídele a tu agente que la procese."],
  applied: ["Aplicada", "El agente confirmó la decisión. Falta actualizar la ficha desde Marketing OS."],
  stale: ["Desfasada", "La versión ya no admite esta decisión. Pídele a tu agente que actualice la ficha."],
  not_found: ["No disponible", "El agente no encontró este contenido. Pídele que actualice la ficha."],
  rejected: ["No aplicada", "El agente rechazó esta decisión. Puedes enviar una nueva cuando corresponda."],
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
const empty = text => el("p", { class: "empty" }, text);
const badge = (text, kind = "") => el("span", { class: "badge " + kind }, text);
function button(text, onClick, className = "") {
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
  return el("ul", { class: "rows" }, ...jobs.map(job => {
    const title = labels.get(job.type) ?? "Trabajo de Marketing OS";
    const progress = Math.round(job.progress * 100);
    return el("li", { class: "row job" },
      el("div", { class: "line" }, el("strong", {}, title), badge(label(job.status), job.status === "failed" ? "error" : "")),
      ...(job.label ? [muted(job.label)] : []),
      ...(job.status === "failed" ? [] : [el("div", { class: "line progress" },
        el("progress", { value: job.progress, max: "1", "aria-label": title }),
        el("span", {}, progress + "%"))]));
  }));
}

export function emptyWorkspace() {
  return el("section", { class: "stack empty empty-workspace" },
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
    const image = el("img", { alt: `Miniatura ${index + 1} del inventario`, src: resolveAsset(path) });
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

export function homeView(state, showSpike, resolveAsset = resolveLocalAsset, pending, openContent) {
  const view = el("section", { class: "stack" });
  if (pending) view.append(el("section", { class: "line notice" },
    el("p", {}, pending === 1 ? "1 decisión pendiente de procesar" : `${pending} decisiones pendientes de procesar`),
    button("Ver contenido", openContent, "secondary")));
  if (state.inventory) {
    view.append(el("section", { class: "stack" },
      el("h2", {}, "Inventario"),
      el("dl", { class: "metrics" },
        ...[
          ["Vídeos", state.inventory.videos], ["Fotos", state.inventory.photos],
          ["Analizados", state.inventory.analyzed], ["Minutos", state.inventory.totalMinutes],
        ].map(([name, value]) => el("div", {},
          el("dt", {}, name), el("dd", {}, decimal.format(value)))),
      ),
      inventoryPreviews(state.inventory.thumbnailFiles ?? [], resolveAsset)));
  } else {
    view.append(empty("El inventario aparecerá cuando tu agente envíe el estado del negocio."));
  }
  view.append(el("section", { class: "stack" }, el("h2", {}, "Trabajos recientes"), jobRows(state)));
  if (showSpike) {
    const diagnostic = el("details", { class: "diagnostic" }, el("summary", {}, "Prueba de vídeo local"));
    diagnostic.addEventListener("toggle", () => {
      if (diagnostic.open && diagnostic.children.length === 1) {
        diagnostic.append(media({
          videoFile: "media/spike.mp4", posterFile: "media/spike-01.jpg",
          storyboardFiles: ["media/spike-01.jpg", "media/spike-02.jpg"],
        }, resolveAsset));
      }
      if (!diagnostic.open) diagnostic.querySelector("video")?.pause();
    });
    view.append(diagnostic);
  }
  return view;
}

export function reviewState(state, card) {
  if (!canReview(card)) return undefined;
  return hasPendingDecision(state, card) ? "pending" : outcomeForCard(state, card);
}

function reviewStatus(card, review) {
  if (review) return [reviewNotices[review][0], ["pending", "applied"].includes(review) ? "pending" : ""];
  return [label(card.status), canReview(card) ? "review" : ["approved", "final_ready"].includes(card.status) ? "positive" : ""];
}

export function contentList(state, select) {
  const title = el("h2", {}, "Contenido");
  if (!state.contents.length) return el("section", { class: "stack" }, title,
    empty("Tu agente puede enviar aquí contenido para revisar."));
  const list = el("ul", { class: "rows" }, ...state.contents.map(card => {
    const control = button("", () => select(card.contentId), "card");
    control.append(el("span", { class: "line" }, el("strong", {}, titles(card)),
      el("span", { class: "arrow", "aria-hidden": "true" }, "›")),
      el("span", { class: "card-meta" }, badge(...reviewStatus(card, reviewState(state, card))), "Versión " + card.revision));
    return el("li", {}, control);
  }));
  return el("section", { class: "stack" }, title, list);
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
  const message = muted("El agente aún no ha enviado una previsualización.");
  message.setAttribute("role", "status");
  message.hidden = Boolean(src);
  const container = el("section", { class: "stack media", "aria-label": card.status === "final_ready" ? "Vídeo final" : "Previsualización" }, message, frames);
  function showPlaybackError() {
    message.textContent = strip.children.length
      ? "No se pudo reproducir el vídeo. Puedes revisar los fotogramas disponibles."
      : "No se pudo reproducir el vídeo. Pide a tu agente que vuelva a copiar la previsualización.";
    message.hidden = false;
  }
  const imagePaths = card.storyboardFiles?.length ? card.storyboardFiles : poster ? [card.posterFile] : [];
  imagePaths.forEach((frame, index) => {
    const path = asset(frame, "image");
    if (!path) return;
    const image = el("img", { alt: `Fotograma ${index + 1}`, loading: "lazy", src: path });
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
      controls: "", playsinline: "", preload: "metadata", "aria-label": "Previsualización de vídeo",
      ...(poster && { poster }),
    });
    const duration = el("span", { class: "duration", hidden: "" });
    const player = el("figure", { class: "player" }, video,
      el("figcaption", { class: "line" }, card.status === "final_ready" ? "Entrega final" : "Previsualización", duration));
    video.addEventListener("loadedmetadata", () => {
      if (!Number.isFinite(video.duration)) return;
      const seconds = Math.round(video.duration);
      duration.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
      duration.hidden = false;
    });
    const retry = button("Reintentar vídeo", () => {
      retry.hidden = true;
      message.hidden = true;
      player.hidden = false;
      duration.hidden = true;
      video.load();
    }, "secondary");
    retry.hidden = true;
    video.addEventListener("error", () => {
      showPlaybackError();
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
  const [status, kind] = reviewStatus(card, review);
  const view = el("article", { class: "stack review-detail" },
    button("‹ Todo el contenido", back, "back"),
    el("div", { class: "stack detail-heading" },
      el("h2", { tabindex: "-1" }, titles(card)),
      el("div", { class: "card-meta" }, badge(status, kind),
        el("span", {}, "Versión ", el("span", { class: "version" }, String(card.revision))))));
  const notes = el("div", { class: "stack review-notes" });
  const decision = el("section", { class: "stack", "aria-label": "Revisión" });
  if (review) decision.append(el("p", { class: "notice", role: "status" }, reviewNotices[review][1]));
  if (canReview(card) && (!review || review === "rejected")) {
    const feedback = el("textarea", { maxlength: "2000", rows: "3" });
    const checkbox = el("input", { type: "checkbox" });
    const changeBox = el("form", { class: "stack note", hidden: "" },
      el("label", { class: "stack" }, "Cambios para esta versión", feedback),
      el("label", { class: "checkbox" }, checkbox, "Guardar como regla"));
    const approve = button("Aprobar versión " + card.revision, () => send("approve"), "primary");
    const request = button("Pedir cambios", () => {
      changeBox.hidden = !changeBox.hidden;
      request.setAttribute("aria-expanded", String(!changeBox.hidden));
      if (!changeBox.hidden) feedback.focus();
    }, "secondary");
    request.setAttribute("aria-expanded", "false");
    const error = el("p", { class: "notice error", role: "alert", hidden: "" });
    const save = el("button", { class: "primary", type: "submit" }, "Enviar cambios");
    const controls = [approve, request, save];
    async function send(choice) {
      error.hidden = true;
      if (choice === "request_changes" && !feedback.value.trim()) {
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
    decision.append(el("div", { class: "actions" }, approve, request), changeBox, error);
  }
  if (decision.children.length) notes.append(decision);
  if (card.caption) notes.append(el("section", { class: "stack note" },
    el("h3", {}, "Texto de la publicación"), el("p", { class: "copy" }, card.caption)));
  if (card.qaSummary) notes.append(el("section", { class: "stack note" },
    el("h3", {}, "Control de calidad"), el("p", { class: "copy" }, card.qaSummary)));
  notes.append(el("details", { class: "technical" }, el("summary", {}, "Detalle técnico"), el("code", {}, card.contentId)));
  view.append(el("div", { class: "review-layout" }, media(card, resolveAsset), notes));
  return view;
}

export function calendarView(state, select) {
  const view = el("section", { class: "stack" }, el("h2", {}, "Calendario"));
  const cards = new Map(state.contents.map(card => [card.contentId, card]));
  const sorted = [...state.calendar].sort((a, b) => a.date.localeCompare(b.date));
  if (!sorted.length) return el("section", { class: "stack" }, el("h2", {}, "Calendario"),
    empty("No hay publicaciones en el calendario."));
  view.append(el("ul", { class: "rows" }, ...sorted.map(entry => {
    const card = cards.get(entry.contentId);
    return el("li", { class: "row stack" },
      el("div", { class: "line" }, el("time", { datetime: entry.date }, formatDate(entry.date)),
        badge(label(entry.status))),
      el("div", { class: "line" }, card ? button(titles(card), () => select(card.contentId), "link")
        : el("span", {}, "Publicación sin ficha"), el("span", { class: "muted" }, labels.get(entry.platform.toLowerCase()) ?? "Otra plataforma")),
      ...(!card ? [el("details", { class: "technical" }, el("summary", {}, "Detalle técnico"), el("code", {}, entry.contentId))] : []));
  })));
  return view;
}

export function rulesView(state) {
  const view = el("section", { class: "stack" }, el("h2", {}, "Reglas"));
  view.append(state.rules.length ? el("ul", { class: "rows" }, ...state.rules.map(rule =>
    el("li", { class: "row stack" }, el("p", { class: "copy" }, rule.text),
      el("div", { class: "line" }, muted(labels.get(rule.source) ?? "Origen sin especificar"),
        rule.active === false ? badge("Desactivada") : badge("Activa", "positive"))))) : empty("El agente aún no ha enviado reglas para este negocio."));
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
  const build = button(website?.status === "completed" ? "Volver a generar" : "Generar sitio web", onBuild, "primary");
  build.disabled = Boolean(websiteRequest || building);
  view.append(build);
  if (websiteRequest) view.append(el("p", { role: "status", class: "notice" }, "Solicitud guardada. Pídele a tu agente que genere el sitio web."));
  if (!website) return view;

  view.append(el("p", { role: "status" }, label(website.status)));
  if (website.error) view.append(el("p", { class: "notice error" }, website.error));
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
    el("summary", {}, "Ruta local"), el("code", {}, website.localPath)));
  return view;
}

export function headerText(state) {
  return state.updatedAt ? "Último estado recibido: " + formatDate(state.updatedAt) : "Esperando el estado de tu agente";
}
