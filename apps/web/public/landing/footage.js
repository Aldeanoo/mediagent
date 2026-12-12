const reel = document.querySelector(".lp-reel");
const playLink = reel?.querySelector(".lp-reel-play");

playLink?.addEventListener("click", (event) => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

  const video = reel.querySelector("video");
  event.preventDefault();
  video.src = video.dataset.src;
  video.controls = true;
  video.tabIndex = 0;
  reel.querySelector("picture").hidden = true;
  playLink.hidden = true;
  video.focus();
  void video.play().catch(() => {
    // The native controls allow a second attempt.
  });
});

const viewport = document.querySelector(".lp-oven-viewport");
const revealButton = viewport?.querySelector(".lp-oven-button");
const ovenClip = viewport?.querySelector("video");

ovenClip?.addEventListener("playing", () => {
  ovenClip.dataset.playing = "true";
});

revealButton?.addEventListener("click", () => {
  const revealed = revealButton.getAttribute("aria-pressed") !== "true";
  revealButton.setAttribute("aria-pressed", String(revealed));
  viewport.dataset.revealed = String(revealed);

  if (!revealed) {
    ovenClip.pause();
    if (ovenClip.readyState) ovenClip.currentTime = 0;
    delete ovenClip.dataset.playing;
    return;
  }

  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  if (!ovenClip.getAttribute("src")) ovenClip.src = ovenClip.dataset.src;
  void ovenClip.play().catch(() => {
    // The real color frame remains visible if playback fails.
  });
});

function setLocaleCookie(locale) {
  if (locale !== "es" && locale !== "en") return;
  document.cookie = `mos_locale=${locale}; path=/; max-age=31536000; samesite=lax`;
}

document.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;

  const switcher = target.closest("[data-locale-switch]");
  if (switcher instanceof HTMLElement) {
    setLocaleCookie(switcher.dataset.localeSwitch);
    return;
  }

  const dismiss = target.closest("[data-dismiss-locale-banner]");
  if (dismiss instanceof HTMLElement) {
    setLocaleCookie(dismiss.dataset.dismissLocaleBanner);
    const banner = dismiss.closest("[data-locale-banner]");
    if (banner instanceof HTMLElement) {
      banner.hidden = true;
    }
  }
});
