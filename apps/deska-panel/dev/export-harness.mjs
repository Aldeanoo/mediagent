import { readFileSync, writeFileSync } from "node:fs";

const read = (file, encoding) => readFileSync(new URL(file, import.meta.url), encoding);
const write = (file, content) => writeFileSync(new URL(file, import.meta.url), content);

// The artifact publisher accepts JavaScript but rejects stand-alone MP4 files.
const video = read("../media/spike.mp4", "base64");
write("artifact-media.js", `
const bytes = Uint8Array.from(atob(${JSON.stringify(video)}), character => character.charCodeAt(0));
const video = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
window.resolveHarnessAsset = path => path === "media/spike.mp4"
  ? video : new URL("../" + path, document.baseURI).href;
`);
write("artifact.html", read("harness.html", "utf8").replace(
  '<script type="module" src="harness.js"></script>',
  '<script src="artifact-media.js"></script>\n  <script type="module" src="harness.js"></script>',
));
