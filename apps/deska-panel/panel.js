import { actionErrors, createStore, enqueueDecision, enqueueUpload, enqueueWebsiteBuild, execute, failureAnswer, highQualityFailed, isActionAnswer, matchesRevision } from "./state.js";
import { calendarView, contentDetail, contentList, el, emptyWorkspace, headerText, homeModel, homeView, reviewState, rulesView, tabs, updatePreviewDuration, webView } from "./views.js";
import { createIntake } from "./intake.js";

export function start(deska, shell, resolveAsset) {
  if (!deska) {
    shell.replaceChildren(el("p", { class: "alert empty" }, "Abre este panel desde Deska para conectarlo con tu agente."));
    return;
  }
  const store = createStore(deska.storage);
  const title = el("h1", { translate: "no" }, "Conectando con Deska");
  const brand = el("div", { class: "brand", translate: "no" }, "Marketing OS");
  const business = el("div", { class: "business" }, title);
  const timestamp = el("p", { class: "muted" });
  const disconnected = el("p", { class: "alert", "data-tone": "warning", role: "status", hidden: "" },
    "El acceso de agentes está desactivado. Puedes seguir revisando el último estado guardado.");
  const retryStorage = el("button", { type: "button", class: "button button-outline button-sm" }, "Volver a consultar");
  retryStorage.addEventListener("click", () => refresh());
  const storageNotice = el("div", { class: "alert error", hidden: "" },
    el("p", { role: "status" }, "No se pudo consultar el estado guardado."), retryStorage);
  const actionNotice = el("p", { class: "alert error", role: "alert", hidden: "" });
  const migrationNotice = el("p", { class: "alert", "data-tone": "warning", role: "status", hidden: "" },
    "Hay decisiones de una versión anterior cuyo negocio no se pudo identificar. Revisa esas fichas desde el negocio correspondiente.");
  const nav = el("nav", { class: "tabs", "aria-label": "Secciones" });
  const main = el("main", { class: "main", "aria-busy": "true" },
    el("div", { class: "alert empty loading", role: "status" },
      "Consultando el estado guardado…", el("span", { class: "skeleton", "aria-hidden": "true" })));
  const controls = tabs.map(([id, name]) => {
    const button = el("button", { type: "button" }, name);
    button.addEventListener("click", () => selectTab(id));
    nav.append(button);
    return [id, button];
  });
  nav.hidden = true;
  const intake = createIntake(deska, localAction, (action, input) => localAction(latest => execute(latest, action, input)));
  intake.menu.hidden = true;
  const frame = el("div", { class: "frame" },
    el("header", { class: "header" }, brand, business, timestamp, intake.menu), nav, disconnected, storageNotice,
    migrationNotice, actionNotice, intake.batches, main, intake.dialog);
  let init;
  let state;
  let connection;
  let visibility = { visible: false, idle: false };
  let timer;
  let viewKey;
  let renderedTab;
  let renderedCard;
  let renderedBusinessId;
  let lastNotice = 0;
  let latestAction = 0;

  async function handleAction({ callId, action, input }) {
    const sequence = ++latestAction;
    const deadline = performance.now() + 27_000;
    let result;
    let change;
    let timerId;
    try {
      const task = ready.then(() => store.transaction(latest =>
        performance.now() < deadline ? execute(latest, action, input) : { result: failureAnswer(action) }));
      const timeout = new Promise((_, reject) => {
        timerId = setTimeout(() => reject(new Error("Panel action deadline")), 27_000);
      });
      change = await Promise.race([task, timeout]);
      result = isActionAnswer(action, change.result) ? change.result : failureAnswer(action);
      storageNotice.hidden = true;
    } catch (error) {
      console.warn("Panel action failed", action, error?.code);
      result = failureAnswer(action);
      if (init?.place !== "connector") storageNotice.hidden = false;
    } finally {
      clearTimeout(timerId);
    }
    try {
      await deska.agent.respond(callId, result);
    } catch (error) {
      console.warn("Panel response refused", action, error?.code);
    }
    if (change) {
      show(change.state);
      if (change.autoplay && isVisible() && change.state.serial >= state.serial) {
        main.querySelector("video")?.play().catch(() => {});
      }
    }
    if (sequence === latestAction && init?.place !== "connector") {
      if (result.error) report(actionErrors[result.error] ?? actionErrors.failed);
      else actionNotice.hidden = true;
    }
  }

  deska.on("agent.action", handleAction);
  deska.on("agent.connected", ({ tasks }) => {
    connection = tasks > 0;
    disconnected.hidden = connection !== false;
  });
  deska.on("storage", ({ key }) => {
    if (key === store.key && isVisible()) refresh();
  });
  deska.on("visibility", next => {
    visibility = next;
    visibilityChanged();
  });
  document.addEventListener("visibilitychange", visibilityChanged);

  const ready = deska.ready().then(payload => {
    init = payload;
    visibility = init.visibility;
    if (init.place !== "connector") shell.replaceChildren(frame);
  });
  refresh();

  function isVisible() {
    return init?.place !== "connector" && visibility.visible && !document.hidden;
  }

  function visibilityChanged() {
    if (isVisible()) refresh();
    else {
      clearTimeout(timer);
      main.querySelector("video")?.pause();
    }
  }

  async function refresh() {
    try {
      await ready;
      const change = await store.transaction();
      storageNotice.hidden = true;
      show(change.state);
    } catch (error) {
      console.warn("Could not read panel storage", error?.code);
      if (init?.place !== "connector") {
        if (!init) shell.replaceChildren(el("p", { class: "alert error", role: "status" },
          "No se pudo conectar con Deska. Vuelve a abrir el panel."));
        else if (!state) main.replaceChildren();
        main.removeAttribute("aria-busy");
        storageNotice.hidden = false;
      }
    }
  }

  function show(next) {
    if (state && next.serial < state.serial) return;
    state = next;
    if (init.place === "connector") return;
    intake.show(next);
    main.removeAttribute("aria-busy");
    nav.hidden = !state.business;
    disconnected.hidden = connection !== false;
    migrationNotice.hidden = !state.unassignedDecisions.length;
    title.textContent = state.business?.name ?? "Tu estudio de contenido";
    const example = business.querySelector(".example");
    if (state.business?.isExample && !example) business.append(el("span", { class: "badge example", "data-tone": "warning" }, "Ejemplo"));
    if (!state.business?.isExample) example?.remove();
    timestamp.textContent = headerText(state);
    timestamp.hidden = !state.updatedAt;
    for (const [tab, button] of controls) {
      if (tab === state.tab) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }

    const card = state.contents.find(card => card.contentId === state.focusedId);
    const businessId = state.business?.id;
    // The home key is the very value homeView draws from, so it cannot miss a field it shows.
    const home = homeModel(state);
    const data = {
      home,
      // The detail also reads the HQ jobs to offer a retry for the version waiting to be in use.
      content: card ? [card, reviewState(state, card), highQualityFailed(card)] : state.contents.map(item => [item, reviewState(state, item)]),
      calendar: [state.calendar, state.contents],
      rules: [state.rules, state.ruleAttachments],
      web: [state.business, state.website, state.websiteRequest],
    };
    const nextKey = JSON.stringify([businessId, state.tab, data[state.tab]]);
    if (nextKey !== viewKey) {
      actionNotice.hidden = true;
      const currentVideo = main.querySelector("video");
      const sameVideo = renderedBusinessId === businessId && renderedTab === "content" &&
        state.tab === "content" && renderedCard && card &&
        matchesRevision(renderedCard, card) && renderedCard.videoFile === card.videoFile &&
        renderedCard.posterFile === card.posterFile &&
        // A reworked version keeps its file names; a new updatedAt may mean new bytes.
        renderedCard.updatedAt === card.updatedAt;
      const openCard = contentId => selectContent(businessId, contentId);
      const views = {
        home: () => homeView(home, {
          resolveAsset, openTab: selectTab, openContent: openCard,
          upload: () => intake.open("path"), createPiece: () => intake.open("piece"),
          buildWebsite: async () => {
            if (await requestWebsiteBuild(businessId)) selectTab("web");
          },
        }),
        content: () => card ? contentDetail(state, card, () => selectTab("content"),
          (...args) => submitDecision(businessId, ...args), resolveAsset) : contentList(state, openCard),
        calendar: () => calendarView(state, openCard),
        rules: () => rulesView(state, resolveAsset),
        web: () => webView(state, () => requestWebsiteBuild(businessId), resolveAsset),
      };
      const view = state.business ? (views[state.tab] ?? views.home)() : emptyWorkspace();
      const newMedia = view.querySelector(".media");
      if (sameVideo && currentVideo && !currentVideo.error && newMedia &&
          JSON.stringify(renderedCard.storyboardFiles) === JSON.stringify(card.storyboardFiles)) {
        // Keep the live player and its fallback together while review controls update.
        const playing = !currentVideo.paused;
        newMedia.replaceWith(currentVideo.closest(".media"));
        main.replaceChildren(view);
        if (playing && isVisible()) currentVideo.play().catch(() => {});
      } else {
        currentVideo?.pause();
        main.replaceChildren(view);
      }
      if (state.tab === "content" && card) updatePreviewDuration(view);
      if (state.tab === "content" && card &&
          (renderedTab !== "content" || renderedCard?.contentId !== card.contentId) && isVisible()) {
        focusView();
      }
      renderedCard = card;
      renderedTab = state.tab;
      renderedBusinessId = businessId;
      viewKey = nextKey;
    }

    clearTimeout(timer);
    if (isVisible() && state.tab === "home") {
      // Redraw when a finished job leaves Inicio or the local day turns, whichever comes first.
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      const next = Math.min(midnight.valueOf(), ...home.jobs.recent.flatMap(job => job.expiresAt ? [job.expiresAt] : []));
      timer = setTimeout(() => show(state), Math.max(0, next - Date.now()));
    }
  }

  /** Moves focus to the heading of the view on screen and shows it from the top. */
  function focusView() {
    const heading = main.querySelector("h2");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  async function localAction(operation) {
    actionNotice.hidden = true;
    try {
      await ready;
      const change = await store.transaction(operation);
      storageNotice.hidden = true;
      show(change.state);
      return change.result;
    } catch (error) {
      console.warn("Could not save panel state", error?.code);
      return { ok: false, error: "failed" };
    }
  }

  function report(message) {
    actionNotice.textContent = message;
    actionNotice.hidden = false;
  }

  async function selectTab(tab) {
    const result = await localAction(latest => ({ next: { ...latest, tab, focusedId: null } }));
    if (!result.ok) report("No se pudo abrir la sección. Vuelve a intentarlo.");
    // A control inside the previous view left with it. Navigation from the tab bar keeps its focus.
    else if (!document.activeElement || document.activeElement === document.body) focusView();
  }

  async function selectContent(businessId, contentId) {
    const result = await localAction(latest => execute(latest, "focus_content", { businessId, contentId, autoplay: false }));
    if (!result.ok) report(result.error === "failed" ? "No se pudo abrir la ficha. Vuelve a intentarlo."
      : "La ficha cambió o ya no está disponible en este negocio.");
  }

  async function requestWebsiteBuild(businessId) {
    const result = await localAction(latest => enqueueWebsiteBuild(latest, Date.now(), businessId));
    if (result.ok) notify("Sitio web solicitado", "Pídele a tu agente que procese la solicitud de la web.");
    else report(result.error === "conflict" ? "Cambió el negocio o ya hay una solicitud para este sitio."
      : "No se pudo guardar la solicitud. Vuelve a intentarlo.");
    return result.ok;
  }

  /** Queues a decision on the card's version. For "upload_version" the second value is the path of the video. */
  async function submitDecision(businessId, card, decision, feedback, learnRule, mode) {
    const upload = decision === "upload_version";
    const result = await localAction(latest => upload ? enqueueUpload(latest, card, feedback, businessId)
      : enqueueDecision(latest, card, decision, feedback, learnRule, businessId, mode));
    if (result.ok) {
      notify("Decisión guardada", "Pendiente: pídele a tu agente que procese la decisión.");
      return true;
    }
    const messages = {
      conflict: "La ficha cambió o ya tiene una decisión. Revisa su estado antes de continuar.",
      full: "La cola de este negocio está llena. Pídele a tu agente que procese las decisiones pendientes.",
      invalid: upload ? "Escribe la ruta completa de un vídeo MP4 o MOV de hasta 512 caracteres."
        : "Comprueba que los cambios tengan entre 1 y 2000 caracteres.",
      failed: "No se pudo guardar la decisión. Vuelve a intentarlo.",
    };
    report(messages[result.error]);
    return false;
  }

  function notify(title, body) {
    if (init.permissions.includes("notify") && typeof deska.notify === "function" &&
        Date.now() - lastNotice >= 10_000) {
      lastNotice = Date.now();
      deska.notify({ title, body }).catch(() => {});
    }
  }
}
