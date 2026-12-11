import { el } from "./views.js";

const button = (text, action, style = "") => {
  const control = el("button", { type: "button", class: "button " + style }, text);
  control.addEventListener("click", action);
  return control;
};
const checkbox = (text, name) => el("label", { class: "checkbox" }, el("input", { type: "checkbox", name }), text);
const field = (label, control) => el("label", { class: "stack" }, label, control);
const bytes = new Intl.NumberFormat("es", { maximumFractionDigits: 1 });
const displaySize = (size) => size >= 1048576 ? bytes.format(size / 1048576) + " MB" : bytes.format(size / 1024) + " KB";
const localPath = /^(?:[a-z]:[\\/]|\/(?![\\/]))/i;
const platforms = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", youtube: "YouTube", website: "Web", google_business: "Perfil de Empresa de Google" };
const mediaAccept = ".mp4,.mov,.m4v,.webm,.heic,.heif,.avif,.jpg,.jpeg,.png,.webp,.wav,.m4a,.mp3";
const demoFiles = [{ name: "IMG_1439.MOV", sizeBytes: 6477731, durationSec: 8.4 }, { name: "IMG_1440.MOV", sizeBytes: 8723980, durationSec: 12.3 }];
const mockDelay = () => new Promise(resolve => setTimeout(resolve, 220));

export function createIntake(deska, save, sendAction) {
  let state;
  let dialogView;
  let shown;
  let chosen = [];
  let busy = false;
  const title = el("h2", { id: "intake-title" });
  const content = el("div", { class: "stack" });
  const status = el("p", { class: "muted", role: "status" });
  const close = button("Cerrar", () => dialog.close(), "button-outline button-sm");
  const dialog = el("dialog", { class: "intake-dialog card", "aria-labelledby": "intake-title" },
    el("div", { class: "actions intake-head" }, title, close), content, status);
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => { void deska.agent.offer?.({}).catch(() => {}); });
  const menu = el("details", { class: "intake-menu" }, el("summary", { class: "button" }, "Subir contenido"),
    el("div", { class: "actions" },
      button("Subir archivos", () => open("browser"), "button-outline button-sm"),
      button("Usar carpeta del dispositivo", () => open("path"), "button-outline button-sm"),
      button("Crear pieza", () => open("piece"), "button-outline button-sm")));
  const batches = el("section", { class: "stack", "aria-label": "Lotes recientes", hidden: "" });

  function open(view, selection = []) {
    menu.open = false;
    chosen = selection;
    dialogView = view;
    status.textContent = "";
    render();
    if (!dialog.open) dialog.showModal();
  }

  async function offer(operation, payload) {
    status.textContent = "Preparando solicitud…";
    try {
      const offered = await deska.agent.offer?.({ text: JSON.stringify({ operation, businessId: state.business.id, ...payload }) });
      status.textContent = offered ? "Pulsa «Send to task» en la barra del panel para enviar la solicitud." :
        "Abre una tarea de Marketing OS y activa el acceso de agentes al panel.";
    } catch { status.textContent = "Activa el acceso de agentes al panel y vuelve a intentarlo."; }
  }

  function render() {
    title.textContent = dialogView === "piece" ? "Crear pieza" : "Subir contenido";
    const example = state.business?.isExample;
    const label = example ? el("span", { class: "badge example intake-example", "data-tone": "warning" }, "Ejemplo") : null;
    const tabs = dialogView === "piece" ? null : el("div", { class: "actions", role: "group", "aria-label": "Origen del material" },
      button("Desde este navegador", () => open("browser"), dialogView === "browser" ? "" : "button-outline"),
      button("Desde una ruta del equipo vinculado", () => open("path"), dialogView === "path" ? "" : "button-outline"));
    content.replaceChildren(...[label, tabs, dialogView === "path" ? pathView(example) :
      dialogView === "piece" ? pieceView(example) : browserView(example)].filter(Boolean));
  }

  function browserView(example) {
    const limit = el("p", { class: "muted" }, "El almacenamiento gratuito de la Web App admite 50 MB por archivo. Para tomas 4K, utiliza la ruta del equipo.");
    if (!example) return el("div", { class: "stack" }, limit,
      el("p", {}, "Para transferir archivos al almacenamiento, abre Estudio de contenido en la Web App y elige «Subir archivos». Aquí puedes importar una carpeta del equipo mediante el agente."),
      button("Usar carpeta del dispositivo", () => open("path"), "button-outline"));
    const list = el("ul", { class: "stack", "aria-label": "Cola de subida" });
    const files = el("input", { type: "file", accept: mediaAccept, multiple: "", hidden: "" });
    const folder = el("input", { type: "file", webkitdirectory: "", multiple: "", hidden: "" });
    let queued = [];
    function add(items) {
      queued = [...queued, ...items].slice(0, 30);
      list.replaceChildren(...queued.map(file => el("li", {}, file.name + " · " + displaySize(file.size))));
      submit.disabled = !queued.length;
    }
    files.addEventListener("change", () => add(Array.from(files.files)));
    folder.addEventListener("change", () => add(Array.from(folder.files)));
    const submit = button("Subir archivos", async () => {
      busy = true;
      close.disabled = submit.disabled = true;
      const valid = queued.filter(file => file.size > 0 && file.size <= 50 * 1024 * 1024 && mediaAccept.split(",").some(ext => file.name.toLowerCase().endsWith(ext)));
      const rows = queued.map(file => {
        const progress = el("progress", { value: "0", max: "1", "aria-label": "Progreso de " + file.name });
        return { progress, row: el("li", {}, file.name + " · " + (valid.includes(file) ? displaySize(file.size) : "Archivo rechazado"), progress) };
      });
      list.replaceChildren(...rows.map(({ row }) => row));
      for (const [index, item] of rows.entries()) {
        if (!valid.includes(queued[index])) continue;
        await mockDelay();
        item.progress.value = 1;
      }
      if (valid.length) await demoBatch("Subida desde el navegador", valid.length);
      status.textContent = valid.length ? "Lote de ejemplo incorporado." : "Selecciona un archivo multimedia de hasta 50 MB.";
      busy = false;
      close.disabled = false;
    });
    submit.disabled = true;
    const zone = el("div", { class: "stack intake-drop" }, el("p", {}, "Arrastra vídeos, fotos, audio o carpetas"),
      el("div", { class: "actions" }, button("Elegir archivos", () => files.click(), "button-outline"),
        button("Elegir carpeta", () => folder.click(), "button-outline")), files, folder);
    zone.addEventListener("dragover", event => event.preventDefault());
    zone.addEventListener("drop", event => { event.preventDefault(); if (!busy) add(Array.from(event.dataTransfer.files)); });
    return el("div", { class: "stack" }, zone, limit, list, submit);
  }

  function pathView(example) {
    const existing = state.intakeRequest;
    const result = existing && state.intakePreview?.requestId === existing.requestId ? state.intakePreview : null;
    const devices = state.intakeCatalog?.devices ?? [];
    const select = el("select", { name: "device", class: "field" },
      ...[{ id: "deska", name: example ? "Equipo de Fuoco Lento · Ejemplo" : "Este equipo · Agente de Deska" },
        ...devices.map(device => ({ ...device, name: device.name + (device.online ? " · En línea" : " · Desconectado") }))]
        .map(device => el("option", { value: device.id }, device.name)));
    select.value = existing?.deviceId ?? "deska";
    const path = el("input", { name: "path", type: "text", class: "field", maxlength: "2048", autocomplete: "off", spellcheck: "false",
      placeholder: "C:\\Users\\…\\Videos\\lote-12", value: existing?.path ?? "", required: "" });
    const recursive = checkbox("Incluir subcarpetas", "recursive");
    recursive.querySelector("input").checked = !!existing?.recursive;
    const previewReady = !!result?.files?.length && !!result.manifest;
    const submit = el("button", { type: "submit", class: previewReady ? "button button-outline button-sm" : "button" },
      previewReady ? "Actualizar vista previa" : "Ver vista previa");
    const form = el("form", { class: "stack" },
      field("Equipo vinculado", select), field("Ruta de la carpeta", path), recursive);
    if (!previewReady) form.append(
      el("p", { class: "muted" }, "El agente de Deska puede leer esta ruta con import_media y add_source_folder. Para vincular otro equipo, usa marketing-os link."),
      submit);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const value = path.value.trim();
      if (!localPath.test(value) || value.split(/[\\/]/).some(part => part === ".." || part === ".")) {
        path.setAttribute("aria-invalid", "true");
        status.textContent = "Introduce una ruta absoluta a una carpeta del equipo.";
        path.focus();
        return;
      }
      const request = { requestId: crypto.randomUUID(), path: value, recursive: recursive.querySelector("input").checked, deviceId: select.value };
      const scope = state.business.id;
      const saved = await save(latest => latest.business?.id === scope
        ? { next: { ...latest, intakeRequest: request, intakePreview: undefined } }
        : { result: { ok: false, error: "conflict" } });
      if (!saved.ok) { status.textContent = "No se pudo guardar la solicitud."; return; }
      if (!example) { await offer("preview_source_folder", request); return; }
      status.textContent = "Leyendo archivos de ejemplo…";
      await mockDelay();
      await sendAction("set_intake_preview", { businessId: scope, requestId: request.requestId,
        manifest: "0".repeat(64), total: demoFiles.length, files: demoFiles });
      status.textContent = "Vista previa de ejemplo disponible.";
    });
    if (result?.error) form.append(el("p", { class: "alert error", role: "alert" }, result.error));
    if (previewReady) {
      const preview = el("div", { class: "stack" },
        el("h3", {}, "Vista previa · " + result.total + " archivos"),
        el("ul", { class: "stack intake-files" }, ...result.files.map(file => el("li", {},
          file.name + " · " + displaySize(file.sizeBytes) + (file.durationSec === undefined ? "" : " · " + bytes.format(file.durationSec) + " s")))));
      const proxies = checkbox("Generar proxies", "proxies");
      const contactSheets = checkbox("Generar hojas de contacto", "contactSheets");
      const currentPath = () => path.value.trim() === existing.path && select.value === existing.deviceId &&
        recursive.querySelector("input").checked === existing.recursive;
      const confirm = button("Confirmar importación", async () => {
        if (!currentPath()) return;
        if (!example) {
          await offer("import_media", { ...existing, previewJobId: result.previewJobId, manifest: result.manifest, confirmed: true,
            proxies: proxies.querySelector("input").checked, contactSheets: contactSheets.querySelector("input").checked });
          return;
        }
        const id = existing.requestId;
        await sendAction("set_intake_batch", { businessId: state.business.id, requestId: id, label: "Lote de Fuoco Lento",
          assetIds: [], total: demoFiles.length, status: "processing", progress: .5 });
        await mockDelay();
        await demoBatch("Lote de Fuoco Lento", demoFiles.length, id);
        status.textContent = "Lote de ejemplo incorporado.";
      });
      form.addEventListener("input", (event) => {
        if (![path, select, recursive.querySelector("input")].includes(event.target)) return;
        confirm.disabled = !currentPath();
        status.textContent = confirm.disabled ? "La selección cambió. Solicita otra vista previa." : "";
      });
      preview.append(proxies, contactSheets, el("div", { class: "actions" }, submit, confirm));
      form.append(preview);
    } else if (result?.total === 0) form.append(el("p", {}, "La carpeta no contiene archivos multimedia compatibles."));
    return form;
  }

  async function demoBatch(label, total, requestId = crypto.randomUUID()) {
    const assetIds = (state.intakeCatalog?.assets ?? []).slice(0, total).map(({ id }) => id);
    await sendAction("set_intake_batch", { businessId: state.business.id, requestId, label, assetIds, total, status: "completed", progress: 1 });
  }

  function pieceView(example) {
    const catalog = state.intakeCatalog;
    const campaigns = catalog?.campaigns ?? [];
    const assets = catalog?.assets ?? [];
    if (!campaigns.length || !assets.length) return el("div", { class: "stack" },
      el("p", {}, "Para crear una pieza, actualiza el catálogo de campañas y material con tu agente."),
      button("Solicitar catálogo", () => offer("get_panel_snapshot", {}), "button-outline"));
    const campaign = el("select", { name: "campaignId", class: "field", required: "" },
      ...campaigns.map(({ id, name }) => el("option", { value: id }, name)));
    const network = el("select", { name: "platform", class: "field" },
      ...Object.entries(platforms).map(([id, name]) => el("option", { value: id }, name)));
    const inventory = el("fieldset", { class: "stack intake-files" }, el("legend", {}, "Material del inventario"),
      ...assets.map(({ id, name }) => {
        const label = checkbox(name, "assetId");
        const input = label.querySelector("input");
        input.checked = chosen.includes(id);
        input.value = id;
        return label;
      }));
    const form = el("form", { class: "stack" },
      field("Título", el("input", { name: "title", class: "field", maxlength: "120", required: "" })),
      field("Objetivo", el("textarea", { name: "objective", class: "field", maxlength: "1000", required: "" })),
      field("Red", network), field("Campaña", campaign), inventory, el("button", { type: "submit", class: "button" }, "Crear pieza"));
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const values = new FormData(form);
      const assetIds = values.getAll("assetId");
      if (!assetIds.length || assetIds.length > 60) { status.textContent = "Selecciona entre 1 y 60 archivos."; return; }
      const { assetId: _asset, ...brief } = Object.fromEntries(values);
      if (!example) { await offer("create_piece", { ...brief, assetIds }); return; }
      await mockDelay();
      await sendAction("set_job", { businessId: state.business.id, jobId: crypto.randomUUID(), type: "render_preview",
        status: "queued", progress: 0, label: "Ejemplo · " + brief.title.slice(0, 120) });
      status.textContent = "Pieza de ejemplo en cola.";
    });
    return form;
  }

  function show(next) {
    const previous = state;
    state = next;
    menu.hidden = !state.business;
    if (previous?.business?.id !== next.business?.id && dialog.open) dialog.close();
    const data = state.intakeBatches ?? [];
    batches.hidden = !data.length;
    if (JSON.stringify(data) !== shown) {
      shown = JSON.stringify(data);
      batches.replaceChildren(el("h2", {}, "Lotes recientes"), ...data.map(batch =>
        el("article", { class: "card card-content stack" }, el("h3", {}, batch.label),
          el("p", { class: "muted" }, batch.message ?? (batch.status === "completed" ? batch.total + " archivos en el inventario" :
            batch.status === "failed" ? "No se pudo importar el lote." : "Importando…")),
          batch.status === "processing" ? el("progress", { max: "1", value: String(batch.progress), "aria-label": "Progreso del lote" }) :
            batch.status === "completed" ? button("Crear pieza con este material", () => open("piece", batch.assetIds), "button-outline button-sm") :
              el("span", { hidden: "" }))));
    }
    if (dialog.open && dialogView === "path" && next.intakePreview && JSON.stringify(next.intakePreview) !== JSON.stringify(previous?.intakePreview)) render();
    if (dialog.open && dialogView === "piece" && JSON.stringify(next.intakeCatalog) !== JSON.stringify(previous?.intakeCatalog)) render();
  }

  return { menu, dialog, batches, show };
}
