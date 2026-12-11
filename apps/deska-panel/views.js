import { activeJobs, canReview, matchesRevision, mediaPath } from "./state.js";

const labels = new Map(Object.entries({
  draft: "Borrador", rendering: "Renderizando", in_review: "En revisión", review: "En revisión",
  ready_for_review: "En revisión", changes_requested: "Cambios solicitados", approved: "Aprobado",
  final_ready: "Final listo", scheduled: "Programado", published: "Publicado", rejected: "Rechazado",
  queued: "En cola", analyzing: "Analizando", processing: "Procesando", completed: "Completado",
  failed: "Fallido", cancelled: "Cancelado", planned: "Planificado", pending: "Pendiente",
  correction: "Corrección", onboarding: "Onboarding", manual: "Añadida manualmente", example: "Ejemplo",
  render_preview: "Generar previsualización", render_final: "Renderizar versión final",
  analyze: "Analizar material", build_website: "Generar sitio web",
}));
const label = value => labels.get(value) ?? value.replaceAll("_", " ");
const decimal = new Intl.NumberFormat("es", { maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeZone: "UTC" });
const pendingText = "Pendiente: pídele a tu agente que lo procese";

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
    const title = job.label || label(job.type);
    const progress = Math.round(job.progress * 100);
    return el("li", { class: "row job" },
      el("div", { class: "line" }, el("strong", {}, title), badge(label(job.status))),
      el("div", { class: "line progress" },
        el("progress", { value: job.progress, max: "1", "aria-label": title }),
        el("span", {}, progress + "%")));
  }));
}

export function homeView(state, showSpike, resolveAsset) {
  const view = el("section", { class: "stack" });
  if (state.inventory) {
    view.append(el("section", { class: "stack" },
      el("h2", {}, "Inventario"),
      el("dl", { class: "metrics" },
        ...[
          ["Vídeos", state.inventory.videos], ["Fotos", state.inventory.photos],
          ["Analizados", state.inventory.analyzed], ["Minutos", state.inventory.totalMinutes],
        ].map(([name, value]) => el("div", {},
          el("dt", {}, name), el("dd", {}, decimal.format(value)))))));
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

function reviewStatus(state, card) {
  if (state.pendingDecisions.some(entry => matchesRevision(entry, card))) return ["Pendiente", "pending"];
  if (state.processing.some(entry => matchesRevision(entry, card))) return ["Procesando", "pending"];
  return [label(card.status), card.status === "in_review" ? "review" : ""];
}

export function contentList(state, select) {
  const title = el("h2", {}, "Contenido");
  if (!state.contents.length) return el("section", { class: "stack" }, title,
    empty("Tu agente puede enviar aquí contenido para revisar."));
  const list = el("ul", { class: "rows" }, ...state.contents.map(card => {
    const control = button("", () => select(card.contentId), "card");
    control.append(el("span", { class: "line" }, el("strong", {}, card.title || card.contentId),
      el("span", { class: "arrow", "aria-hidden": "true" }, "›")),
      el("span", { class: "card-meta" }, badge(...reviewStatus(state, card)), "Versión " + card.revision));
    return el("li", {}, control);
  }));
  return el("section", { class: "stack" }, title, list);
}

function media(card, resolveAsset = path => new URL(path, import.meta.url).href) {
  function asset(value, kind) {
    const path = mediaPath(value, kind);
    return path && resolveAsset(path);
  }
  const src = asset(card.videoFile, "video");
  const poster = asset(card.posterFile, "image");
  const strip = el("div", { class: "storyboard", "aria-label": "Storyboard" });
  const imagePaths = card.storyboardFiles?.length ? card.storyboardFiles : poster ? [card.posterFile] : [];
  imagePaths.forEach((frame, index) => {
    const path = asset(frame, "image");
    if (!path) return;
    const image = el("img", { alt: `Fotograma ${index + 1}`, loading: "lazy", src: path });
    image.addEventListener("error", () => image.remove(), { once: true });
    strip.append(image);
  });
  const message = muted("El agente aún no ha enviado una previsualización.");
  message.setAttribute("role", "status");
  message.hidden = Boolean(src);
  const container = el("section", { class: "stack media", "aria-label": "Previsualización" }, message, strip);
  if (src) {
    const video = el("video", {
      controls: "", playsinline: "", preload: "metadata", "aria-label": "Previsualización de vídeo",
      ...(poster && { poster }),
    });
    video.addEventListener("error", () => {
      message.textContent = imagePaths.length
        ? "No se pudo reproducir el vídeo. Puedes revisar los fotogramas disponibles."
        : "No se pudo reproducir el vídeo. Pide a tu agente que vuelva a copiar la previsualización.";
      message.hidden = false;
      video.hidden = true;
    }, { once: true });
    video.src = src;
    container.prepend(video);
  }
  return container;
}

export function contentDetail(state, card, back, submit, resolveAsset) {
  const [status, kind] = reviewStatus(state, card);
  const view = el("article", { class: "stack" },
    button("‹ Todo el contenido", back, "back"),
    el("div", { class: "stack detail-heading" },
      el("h2", { tabindex: "-1" }, card.title || card.contentId),
      el("div", { class: "card-meta" }, badge(status, kind), "Versión " + card.revision)),
    media(card, resolveAsset));
  if (card.caption) view.append(el("section", { class: "stack note" },
    el("h3", {}, "Texto de la publicación"), el("p", { class: "copy" }, card.caption)));
  if (card.qaSummary) view.append(el("section", { class: "stack note" },
    el("h3", {}, "Control de calidad"), el("p", { class: "copy" }, card.qaSummary)));
  const decision = el("section", { class: "stack", "aria-label": "Revisión" });
  if (status === "Pendiente" && kind === "pending") {
    decision.append(el("p", { class: "notice", role: "status" }, pendingText));
  } else if (status === "Procesando" && kind === "pending") {
    decision.append(el("p", { class: "notice", role: "status" }, "Procesando la decisión."));
  } else if (canReview(card)) {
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
    const error = el("p", { class: "muted", role: "alert", hidden: "" });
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
      if (!saved) {
        error.textContent = "No se pudo guardar la decisión. Comprueba la versión e inténtalo de nuevo.";
        error.hidden = false;
        controls.forEach(control => { control.disabled = false; });
      }
    }
    changeBox.append(save);
    changeBox.addEventListener("submit", event => {
      event.preventDefault();
      send("request_changes");
    });
    decision.append(el("div", { class: "actions" }, approve, request), changeBox, error);
  }
  view.append(decision);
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
      el("div", { class: "line" }, card ? button(card.title || card.contentId, () => select(card.contentId), "link")
        : el("span", {}, entry.contentId), el("span", { class: "muted" }, entry.platform)));
  })));
  return view;
}

export function rulesView(state) {
  const view = el("section", { class: "stack" }, el("h2", {}, "Reglas"));
  view.append(state.rules.length ? el("ul", { class: "rows" }, ...state.rules.map(rule =>
    el("li", { class: "row stack" }, el("p", { class: "copy" }, rule.text),
      muted("Origen: " + label(rule.source))))) : empty("Aquí aparecerán las reglas del negocio y su origen."));
  return view;
}

export function webView(state, onBuild, resolveAsset = path => new URL(path, import.meta.url).href) {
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
  if (website.error) view.append(el("p", { class: "notice" }, website.error));
  if (website.sizeBytes !== undefined) view.append(muted(`${decimal.format(website.sizeBytes / 1_000_000)} MB`));
  const poster = mediaPath(website.posterFile, "image");
  if (poster) {
    const image = el("img", { class: "website-poster", src: resolveAsset(poster), alt: "Captura del sitio web" });
    image.addEventListener("error", () => image.replaceWith(muted("Captura no disponible.")), { once: true });
    view.append(image);
  } else if (website.status === "completed") {
    view.append(muted("Captura no disponible."));
  }
  if (website.localPath) view.append(el("div", { class: "stack" },
    el("strong", {}, "Ruta local"), el("code", { class: "website-path" }, website.localPath)));
  return view;
}

export function headerText(state) {
  return state.updatedAt ? "Último estado recibido: " + formatDate(state.updatedAt) : "Esperando el estado de tu agente";
}
