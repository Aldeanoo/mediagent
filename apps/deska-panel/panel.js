import { activeJobs, createStore, enqueueDecision, enqueueWebsiteBuild, execute, failureAnswer, matchesRevision } from "./state.js";
import { calendarView, contentDetail, contentList, el, headerText, homeView, rulesView, tabs, webView } from "./views.js";

export function start(deska, shell, resolveAsset) {
  if (!deska) {
    shell.replaceChildren(el("p", { class: "empty" }, "Abre este panel desde Deska para conectarlo con tu agente."));
    return;
  }
  const store = createStore(deska.storage);
  const title = el("h1", {}, "Marketing OS");
  const business = el("div", { class: "line business" }, title);
  const timestamp = el("p", { class: "muted" });
  const disconnected = el("p", { class: "notice", role: "status", hidden: "" },
    "El acceso de agentes está desactivado. Puedes seguir revisando el último estado guardado.");
  const storageNotice = el("p", { class: "notice", role: "status", hidden: "" },
    "El estado guardado no está disponible. Vuelve a abrir el panel para reintentar.");
  const nav = el("nav", { "aria-label": "Secciones" });
  const main = el("main", { class: "main" });
  const controls = tabs.map(([id, name]) => {
    const button = el("button", { type: "button" }, name);
    button.addEventListener("click", () => selectTab(id));
    nav.append(button);
    return [id, button];
  });
  const frame = el("div", { class: "frame" },
    el("header", { class: "header" }, business, timestamp), nav, disconnected, storageNotice, main);
  let init;
  let state;
  let connection;
  let visibility = { visible: false, idle: false };
  let timer;
  let viewKey;
  let renderedTab;
  let renderedCard;
  let lastNotice = 0;

  async function handleAction({ callId, action, input }) {
    let result;
    let change;
    try {
      await ready;
      change = await store.transaction(latest => execute(latest, action, input));
      result = change.result;
    } catch (error) {
      console.warn("Panel action failed", action, error?.code);
      result = failureAnswer(action);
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
  deska.on("theme", ({ mode }) => { shell.dataset.theme = mode; });
  document.addEventListener("visibilitychange", visibilityChanged);

  const ready = deska.ready().then(payload => {
    init = payload;
    visibility = init.visibility;
    shell.dataset.theme = init.theme?.mode ?? "light";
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
      show(change.state);
    } catch (error) {
      console.warn("Could not read panel storage", error?.code);
      if (init?.place !== "connector") {
        if (!init) shell.replaceChildren(storageNotice);
        storageNotice.hidden = false;
      }
    }
  }

  function show(next) {
    if (state && next.serial < state.serial) return;
    state = next;
    if (init.place === "connector") return;
    storageNotice.hidden = true;
    disconnected.hidden = connection !== false;
    title.textContent = state.business?.name ?? "Marketing OS";
    const example = business.querySelector(".example");
    if (state.business?.isExample && !example) business.append(el("span", { class: "badge example" }, "Ejemplo"));
    if (!state.business?.isExample) example?.remove();
    timestamp.textContent = headerText(state);
    for (const [tab, button] of controls) {
      if (tab === state.tab) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }

    const card = state.contents.find(card => card.contentId === state.focusedId);
    const review = card && [state.pendingDecisions, state.processing]
      .map(entries => entries.some(entry => matchesRevision(entry, card)));
    const visibleJobs = activeJobs(state);
    const data = {
      home: [state.inventory, visibleJobs],
      content: card ? [card, review] : [state.contents, state.pendingDecisions, state.processing],
      calendar: [state.calendar, state.contents],
      rules: state.rules,
      web: [state.business, state.website, state.websiteRequest],
    };
    const nextKey = JSON.stringify([state.tab, data[state.tab]]);
    if (nextKey !== viewKey) {
      const currentVideo = main.querySelector("video");
      const sameVideo = renderedTab === "content" && state.tab === "content" && renderedCard && card &&
        matchesRevision(renderedCard, card) && renderedCard.videoFile === card.videoFile &&
        renderedCard.posterFile === card.posterFile;
      const views = {
        home: () => homeView(state, init.panel.dev, resolveAsset),
        content: () => card ? contentDetail(state, card, () => selectTab("content"), submitDecision, resolveAsset)
          : contentList(state, selectContent),
        calendar: () => calendarView(state, selectContent),
        rules: () => rulesView(state),
        web: () => webView(state, requestWebsiteBuild, resolveAsset),
      };
      const view = (views[state.tab] ?? views.home)();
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
      if (state.tab === "content" && card &&
          (renderedTab !== "content" || renderedCard?.contentId !== card.contentId) && isVisible()) {
        main.querySelector("h2")?.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      }
      renderedCard = card;
      renderedTab = state.tab;
      viewKey = nextKey;
    }

    clearTimeout(timer);
    if (isVisible() && state.tab === "home") {
      const expiry = Math.min(...visibleJobs.flatMap(job => job.expiresAt ? [job.expiresAt] : []));
      if (Number.isFinite(expiry)) timer = setTimeout(() => show(state), Math.max(0, expiry - Date.now()));
    }
  }

  async function localAction(operation) {
    try {
      await ready;
      const change = await store.transaction(operation);
      show(change.state);
      return change.result?.ok === true;
    } catch (error) {
      storageNotice.hidden = false;
      console.warn("Could not save panel state", error?.code);
      return false;
    }
  }

  function selectTab(tab) {
    return localAction(latest => ({ next: { ...latest, tab, focusedId: null } }));
  }

  function selectContent(contentId) {
    return localAction(latest => execute(latest, "focus_content", { contentId, autoplay: false }));
  }

  async function requestWebsiteBuild() {
    const saved = await localAction(latest => enqueueWebsiteBuild(latest));
    if (saved) notify("Sitio web solicitado", "Pídele a tu agente que procese la solicitud de la web.");
  }

  async function submitDecision(card, decision, feedback, learnRule) {
    const saved = await localAction(latest => enqueueDecision(latest, card, decision, feedback, learnRule));
    if (saved) notify("Revisión guardada", "Pendiente: pídele a tu agente que procese la decisión.");
    return saved;
  }

  function notify(title, body) {
    if (init.permissions.includes("notify") && typeof deska.notify === "function" &&
        Date.now() - lastNotice >= 10_000) {
      lastNotice = Date.now();
      deska.notify({ title, body }).catch(() => {});
    }
  }
}
