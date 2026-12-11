import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, resolve } from "node:path";
import type { PreviewSiteHandle, PreviewSiteOptions } from "./types.ts";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".woff2": "font/woff2",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

function mimeFor(filePath: string): string {
  return MIME_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

async function resolveStaticFile(rootDir: string, urlPath: string): Promise<string | null> {
  let pathname: string;
  try {
    pathname = decodeURIComponent(urlPath.split("?")[0] ?? "/");
  } catch {
    return null;
  }

  const normalized = normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, "");
  const candidate = resolve(rootDir, `.${normalized.startsWith("/") || normalized.startsWith("\\") ? normalized : `/${normalized}`}`);
  if (!candidate.startsWith(rootDir)) return null;

  try {
    const st = await stat(candidate);
    if (st.isFile()) return candidate;
    if (st.isDirectory()) {
      const idx = join(candidate, "index.html");
      const idxStat = await stat(idx);
      if (idxStat.isFile()) return idx;
    }
  } catch {
    // Try appending .html for clean URLs
    try {
      const htmlCand = `${candidate}.html`;
      if (htmlCand.startsWith(rootDir)) {
        const st = await stat(htmlCand);
        if (st.isFile()) return htmlCand;
      }
    } catch {
      return null;
    }
  }
  return null;
}

async function handleRequest(rootDir: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  const filePath = await resolveStaticFile(rootDir, req.url ?? "/");
  if (!filePath) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  const st = await stat(filePath);
  const contentType = mimeFor(filePath);
  const rangeHeader = req.headers.range;

  if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
    const [startStr, endStr] = rangeHeader.replace(/^bytes=/, "").split("-");
    const start = startStr ? Number.parseInt(startStr, 10) : 0;
    const end = endStr ? Math.min(Number.parseInt(endStr, 10), st.size - 1) : st.size - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= st.size) {
      res.writeHead(416, { "Content-Range": `bytes */${st.size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      "Content-Type": contentType,
      "Content-Range": `bytes ${start}-${end}/${st.size}`,
      "Accept-Ranges": "bytes",
      "Content-Length": end - start + 1,
      "Cache-Control": "no-cache",
    });
    if (method === "HEAD") {
      res.end();
      return;
    }
    createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": st.size,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
  });
  if (method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

/**
 * Serves a built static site (`distDir`) on a local HTTP port with Range support for video reels.
 */
export async function previewSite(options: PreviewSiteOptions): Promise<PreviewSiteHandle> {
  const rootDir = resolve(options.distDir);
  const host = options.host ?? "127.0.0.1";
  const requestedPort = options.port ?? 4321;

  const st = await stat(rootDir).catch(() => null);
  if (!st?.isDirectory()) {
    throw new Error(`distDir does not exist or is not a directory: ${rootDir}`);
  }

  const server = createServer((req, res) => {
    void handleRequest(rootDir, req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      }
      res.end(err instanceof Error ? err.message : "Internal Server Error");
    });
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(requestedPort, host, () => {
      server.removeListener("error", rejectListen);
      resolveListen();
    });
  });

  const addr = server.address() as AddressInfo;
  const port = addr.port;
  const url = `http://${host}:${port}`;

  return {
    url,
    host,
    port,
    close: () =>
      new Promise<void>((resolveClose, rejectClose) => {
        server.close((err) => (err ? rejectClose(err) : resolveClose()));
      }),
  };
}
