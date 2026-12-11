import { readFileSync, writeFileSync } from "node:fs";
import { card, storyboardFiles } from "./fixtures.js";

const read = (file, encoding) => readFileSync(new URL(file, import.meta.url), encoding);
const write = (file, content) => writeFileSync(new URL(file, import.meta.url), content);

// Package the demo media with the HTML for the artifact publisher.
const assets = Object.fromEntries([...new Set([card.videoFile, card.posterFile, ...storyboardFiles])]
  .map(path => [path, { type: path.endsWith(".mp4") ? "video/mp4" : "image/jpeg",
    base64: read("../" + path, "base64") }]));
write("artifact-media.js", `
const assets = new Map(Object.entries(${JSON.stringify(assets)}).map(([path, { type, base64 }]) => {
  const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
  return [path, URL.createObjectURL(new Blob([bytes], { type }))];
}));
window.resolveHarnessAsset = path => assets.get(path) ?? new URL("../" + path, document.baseURI).href;
`);
write("artifact.html", read("harness.html", "utf8").replace(
  '<script type="module" src="harness.js"></script>',
  '<script src="artifact-media.js"></script>\n  <script type="module" src="harness.js"></script>',
));
