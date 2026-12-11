const video = document.querySelector("video");
function showFallback() {
  video.hidden = true;
  document.querySelector("#fallback").hidden = false;
  document.querySelector("#frames").hidden = false;
}
video.addEventListener("error", showFallback);
if (video.error) showFallback();
window.deska?.ready();
