import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const panelRoot = resolve(fileURLToPath(new URL("../../apps/deska-panel/", import.meta.url)));
const devRoot = resolve(fileURLToPath(new URL("./", import.meta.url)));
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
const port = Number(process.argv[2] ?? 4173);

export const server = createServer((req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const entry = ["/", "/dev/index.html"].includes(url.pathname) ? "/dev/harness.html" : url.pathname;
    const decoded = decodeURIComponent(entry);
    const inDev = decoded.startsWith("/dev/");
    const baseRoot = inDev ? devRoot : panelRoot;
    const relPath = inDev ? decoded.slice("/dev/".length) : decoded.replace(/^\/+/, "");
    const file = resolve(baseRoot, relPath);
    const type = types[extname(file)];
    if (!file.startsWith(baseRoot + sep) || !type) throw new Error("Unsupported path");
    const { size } = statSync(file);
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (range && start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
      return;
    }
    res.setHeader("Content-Type", type);
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "no-store");
    if (range) res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    res.writeHead(range ? 206 : 200, { "Content-Length": end - start + 1 });
    if (req.method === "HEAD" || !size) res.end();
    else createReadStream(file, { start, end }).pipe(res);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${server.address().port}/`));
