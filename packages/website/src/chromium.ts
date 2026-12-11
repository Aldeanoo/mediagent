import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

type Viewport = { width: number; height: number };
type Metrics = { width: number; height: number; scrollWidth: number; ready: boolean };
type Reply = { id: number; result?: Record<string, unknown>; error?: { message: string } };

async function retry<T>(read: () => Promise<T | undefined>, milliseconds: number): Promise<T | undefined> {
  const until = Date.now() + milliseconds;
  for (;;) {
    const value = await read();
    if (value !== undefined || Date.now() >= until) return value;
    await delay(80);
  }
}

function command(socket: WebSocket, id: number, method: string, params = {}) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const done = (error?: Error, value?: Record<string, unknown>) => {
      clearTimeout(timer);
      socket.removeEventListener("message", receive);
      socket.removeEventListener("close", closed);
      if (error) reject(error);
      else resolve(value ?? {});
    };
    const receive = (event: MessageEvent) => {
      const reply = JSON.parse(String(event.data)) as Reply;
      if (reply.id === id) done(reply.error ? new Error(reply.error.message) : undefined, reply.result);
    };
    const closed = () => done(new Error("Chromium cerró la captura."));
    const timer = setTimeout(() => done(new Error(`Chromium agotó el tiempo de ${method}.`)), 7000);
    socket.addEventListener("message", receive);
    socket.addEventListener("close", closed, { once: true });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

export async function captureChromium(executable: string, profile: string, url: string, viewport: Viewport) {
  const browser = spawn(executable, [
    "--headless", "--no-first-run", "--disable-background-networking", "--hide-scrollbars",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
  ], { windowsHide: true, stdio: "ignore" });
  let browserError: Error | undefined;
  browser.once("error", (error) => { browserError = error; });
  const stopped = new Promise((resolve) => browser.once("close", resolve));
  let socket: WebSocket | undefined;
  let id = 0;
  try {
    const endpoint = await retry(async () => {
      if (browserError) throw browserError;
      const file = await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => undefined);
      const port = Number(file?.split("\n")[0]);
      return port ? `http://127.0.0.1:${port}/json/list` : undefined;
    }, 7000);
    if (!endpoint) throw new Error("No se pudo iniciar Chromium para la captura.");
    const targets = await (await fetch(endpoint, { signal: AbortSignal.timeout(3000) })).json() as
      { type: string; webSocketDebuggerUrl?: string }[];
    const address = targets.find((target) => target.type === "page")?.webSocketDebuggerUrl;
    if (!address) throw new Error("Chromium no abrió una página para la captura.");
    socket = new WebSocket(address);
    const connection = socket;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("No se pudo conectar con Chromium.")), 3000);
      connection.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      connection.addEventListener("error", () => { clearTimeout(timer); reject(new Error("Falló la conexión con Chromium.")); }, { once: true });
    });
    const call = (method: string, params?: object) => command(connection, ++id, method, params);
    await call("Emulation.setDeviceMetricsOverride", { ...viewport, deviceScaleFactor: 1, mobile: false });
    await call("Page.navigate", { url });
    const metrics = () => call("Runtime.evaluate", {
      expression: `({
        width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth,
        ready: location.href !== "about:blank" && document.readyState === "complete" &&
          document.fonts.status === "loaded" && [...document.getAnimations()].every(animation => animation.playState !== "running")
      })`,
      returnByValue: true,
    }).then((result) => (result.result as { value?: Metrics } | undefined)?.value);
    const page = await retry(async () => {
      const current = await metrics();
      return current?.ready ? current : undefined;
    }, 4500) ?? await metrics();
    if (page?.width !== viewport.width || page.height !== viewport.height) {
      throw new Error("Chromium devolvió un tamaño de página distinto al solicitado.");
    }
    const { data } = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    if (typeof data !== "string") throw new Error("Chromium no devolvió la captura.");
    return { png: Buffer.from(data, "base64"), scrollWidth: page.scrollWidth };
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: ++id, method: "Browser.close" }));
    if (await Promise.race([stopped.then(() => false), delay(1000, true, { ref: false })])) browser.kill();
    socket?.close();
  }
}
