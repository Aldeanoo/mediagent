// The only place in the page that names the Web App address.
// Its host must also be the one listed under "embeds" in panel.json (see README.md).
const WEB_APP_URL = "https://marketing-os-web-chi.vercel.app/app";

// After this long without attach resolving, tell the person the host is slow.
const SLOW_AFTER_MS = 12_000;

const slot = document.querySelector("#embed");
const message = document.querySelector("#message");
const messageText = document.querySelector("#message-text");
const status = document.querySelector("#status");
const homeButton = document.querySelector("#home");
const openButton = document.querySelector("#open");

const EMBED_ERRORS = {
  permission_denied: "Deska no permite mostrar este sitio. Revisa el host en panel.json.",
  invalid_args: "Deska no pudo colocar la Web App en el panel. Pulsa Inicio para reintentar.",
};

const OPEN_URL_ERRORS = {
  permission_denied: "Deska no permite abrir enlaces desde este panel. Revisa el permiso open-url.",
  invalid_args: "La dirección de la Web App no es válida. Revisa WEB_APP_URL en panel.js.",
  not_focused: "Haz clic en el panel y vuelve a pulsar «Abrir en el navegador».",
  rate_limited: "Espera un segundo y vuelve a intentarlo.",
  declined: "Se canceló la apertura del enlace.",
};

const OFFLINE_STATUS = "Sin conexión. La Web App no cargará hasta que vuelva la red.";

let embed = null;
let attaching = false;

function describe(error, known) {
  const code = error && typeof error === "object" ? error.code : undefined;
  if (code && known[code]) return known[code];
  const detail = error instanceof Error ? error.message : String(error);
  return code ? `${detail} (${code})` : detail;
}

function showLoading(text) {
  messageText.textContent = text;
  message.classList.remove("error");
  message.hidden = false;
  slot.setAttribute("aria-busy", "true");
}

function showError(text) {
  messageText.textContent = text;
  message.classList.add("error");
  message.hidden = false;
  slot.setAttribute("aria-busy", "false");
}

function showEmbed() {
  message.hidden = true;
  slot.setAttribute("aria-busy", "false");
}

function setStatus(text) {
  status.textContent = text;
}

async function attach() {
  attaching = true;
  homeButton.disabled = true;
  showLoading("Conectando con Deska…");
  const slowTimer = setTimeout(() => {
    showLoading("La Web App está tardando en cargar. Si no aparece, pulsa Inicio.");
  }, SLOW_AFTER_MS);
  try {
    await deska.ready();
    messageText.textContent = "Cargando la Web App…";
    embed = await deska.embed.attach(slot, WEB_APP_URL);
    showEmbed();
  } catch (error) {
    embed = null;
    console.error("deska.embed.attach failed", error);
    showError(`No se pudo mostrar la Web App. ${describe(error, EMBED_ERRORS)}`);
  } finally {
    clearTimeout(slowTimer);
    attaching = false;
    homeButton.disabled = false;
  }
}

// The embed handle has no navigate(): going home means removing the embed and attaching
// it again at WEB_APP_URL. The signed-in session belongs to the panel, so it survives this.
async function goHome() {
  if (attaching) return;
  setStatus(navigator.onLine ? "" : OFFLINE_STATUS);
  if (embed) {
    const current = embed;
    embed = null;
    try {
      await current.remove();
    } catch (error) {
      console.error("embed.remove failed", error);
      showError(`No se pudo quitar la Web App para volver al inicio. ${describe(error, EMBED_ERRORS)}`);
      return;
    }
  }
  await attach();
}

async function openInBrowser() {
  setStatus("");
  try {
    await deska.openUrl(WEB_APP_URL);
  } catch (error) {
    console.error("deska.openUrl failed", error);
    setStatus(`No se pudo abrir el navegador. ${describe(error, OPEN_URL_ERRORS)}`);
  }
}

function watchConnection() {
  window.addEventListener("offline", () => setStatus(OFFLINE_STATUS));
  window.addEventListener("online", () => {
    if (status.textContent === OFFLINE_STATUS) setStatus("");
  });
  if (!navigator.onLine) setStatus(OFFLINE_STATUS);
}

if (typeof window.deska === "undefined") {
  homeButton.disabled = true;
  openButton.disabled = true;
  showError("Este panel solo funciona dentro de Deska: no se encontró su SDK. Añádelo al canvas desde el Marketplace de Deska.");
} else {
  homeButton.addEventListener("click", goHome);
  openButton.addEventListener("click", openInBrowser);
  watchConnection();
  attach();
}
