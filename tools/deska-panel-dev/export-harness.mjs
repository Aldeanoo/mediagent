
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { card, storyboardFiles } from "./fixtures.js";

const bundle = new URL("artifact/", import.meta.url);
const panelSource = new URL("../../apps/deska-panel/", import.meta.url);
const devSource = new URL("./", import.meta.url);
for (const dir of ["dev/", "fonts/"]) mkdirSync(new URL(dir, bundle), { recursive: true });

for (const file of [
  "panel.css", "panel.js", "panel.json", "state.js", "views.js", "intake.js",
  "fonts/fraunces-latin-wght-normal.woff2", "fonts/fraunces-OFL.txt",
  "fonts/plus-jakarta-sans-latin-wght-normal.woff2", "fonts/plus-jakarta-sans-OFL.txt",
  "fonts/jetbrains-mono-latin-wght-normal.woff2", "fonts/jetbrains-mono-OFL.txt",
]) copyFileSync(new URL(file, panelSource), new URL(file, bundle));

for (const file of [
  "fixtures.js", "harness.css", "harness.js",
]) copyFileSync(new URL(file, devSource), new URL("dev/" + file, bundle));

const write = (file, content) => writeFileSync(new URL(file, bundle), content);

// Package the demo media with the HTML for the artifact publisher.
const assets = Object.fromEntries([...new Set([card.videoFile, card.posterFile, ...storyboardFiles])]
  .map(path => [path, { type: path.endsWith(".mp4") ? "video/mp4" : "image/jpeg",
    base64: readFileSync(new URL(path, panelSource), "base64") }]));
write("dev/artifact-media.js", [
  "const assets = new Map(Object.entries(" + JSON.stringify(assets) + ").map(([path, { type, base64 }]) => {",
  "  const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));",
  "  return [path, URL.createObjectURL(new Blob([bytes], { type }))];",
  "}));",
  'window.resolveHarnessAsset = path => assets.get(path) ?? new URL("../" + path, document.baseURI).href;',
  "",
].join("\n"));

const html = readFileSync(new URL("harness.html", import.meta.url), "utf8").replace(
  '<script type="module" src="harness.js"></script>',
  '<script src="artifact-media.js"></script>\n  <script type="module" src="harness.js"></script>',
);
write("dev/index.html", html.replace("<body>", '<body data-scenario="revision">'));

const frames = [
  { title: "Revisión a 360 px", scenario: "revision", width: 360, height: 1550 },
  { title: "Reglas a 480 px", scenario: "reglas", width: 480, height: 670 },
  { title: "Inventario a 1200 px", scenario: "miniaturas", width: 1200, height: 680 },
];
for (const { scenario } of frames) {
  write("dev/" + scenario + ".html", html.replace("<body>", '<body data-panel-only data-scenario="' + scenario + '">'));
}
write("deska.canvas.json", JSON.stringify({
  version: 1,
  pages: [{
    id: "panel", title: "Marketing OS", flow: "row",
    sections: [{ frames: frames.map(({ title, scenario, width, height }) =>
      ({ title, file: "dev/" + scenario + ".html", width, height })) }],
  }],
}, null, 2));
