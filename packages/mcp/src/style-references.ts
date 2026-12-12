import { readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { API_ROUTES, type StyleReference } from "@mos/schemas";
import { WorkspaceError, type Workspace } from "@mos/workspace";

const credentials = z.object({ businessIds: z.array(z.string()), apiUrl: z.url(), deviceToken: z.string().min(1) });
type Routes = typeof API_ROUTES;
type Route = { [K in keyof Routes]: Routes[K] extends { res: z.ZodType } ? K : never }[keyof Routes];

async function remoteCredentials(ws: Workspace) {
  if (process.env.MOS_STYLE_USE_LINKED_DEVICE !== "1") return;
  const dir = process.env.MOS_CLI_CONFIG_DIR ?? join(homedir(), ".marketing-os");
  const file = await readFile(resolve(dir, "credentials.json"), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  const result = file && credentials.safeParse(JSON.parse(file));
  if (result && result.success && result.data.businessIds.includes((await ws.business()).id)) return result.data;
}

export async function remoteStyle<K extends Route>(ws: Workspace, route: K, params: Record<string, string> = {}, body?: unknown) {
  const credential = await remoteCredentials(ws);
  if (!credential) return;
  const spec = API_ROUTES[route];
  const businessId = (await ws.business()).id;
  const base = new URL(credential.apiUrl);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname);
  if (base.username || base.password || (base.protocol !== "https:" && !(local && base.protocol === "http:"))) {
    throw new WorkspaceError("invalid", "La API enlazada debe usar HTTPS o una dirección local.");
  }
  const path = spec.path.replace(/:(\w+)/g, (_match, field: string) => encodeURIComponent(field === "businessId" ? businessId : params[field] ?? ""));
  const response = await fetch(new URL(path, base.origin), { method: spec.method, redirect: "error", signal: AbortSignal.timeout(30_000),
    headers: { Authorization: "Bearer " + credential.deviceToken, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).catch(() => { throw new WorkspaceError("invalid", "No se pudo conectar con la API enlazada."); });
  if (response.status === 404) return;
  const value = await response.json();
  if (!response.ok) {
    const message = z.object({ error: z.object({ message: z.string() }) }).safeParse(value);
    throw new WorkspaceError(response.status === 409 ? "version_conflict" : "invalid", message.success
      ? message.data.error.message : "La API no pudo completar la operación de estilo.");
  }
  return spec.res.parse(value) as z.output<Routes[K]["res"]>;
}

export async function referenceView(ws: Workspace, reference: StyleReference) {
  const { metrics, source, keyframes, contactSheetPath, ...fields } = reference;
  const root = await realpath(ws.dir);
  const absolute = async (path: string) => {
    const prefix = "references/" + reference.id + "/";
    if (!path.startsWith(prefix)) return;
    const target = await realpath(ws.p(path)).catch(() => undefined);
    if (!target) return;
    const rel = relative(root, target).split(sep).join("/");
    if (rel !== path || !await stat(target).then((info) => info.isFile(), () => false)) return;
    return target;
  };
  const frames = await Promise.all(keyframes.map(async (frame) => ({ ...frame, absolutePath: await absolute(frame.path) })));
  const contactSheetAbsolutePath = contactSheetPath ? await absolute(contactSheetPath) : undefined;
  const available = !!contactSheetAbsolutePath && frames.length > 0 && frames.every((frame) => frame.absolutePath);
  const audio = metrics?.audio;
  return { ...fields, source, keyframes: frames, contactSheetPath, contactSheetAbsolutePath,
    visualFilesAvailable: available,
    message: keyframes.length && !available ? "Abre esta referencia con el MCP del equipo que la analizó." : undefined,
    metrics: metrics && { schemaVersion: metrics.schemaVersion, probe: metrics.probe, shotStats: metrics.shotStats,
      shots: { columns: ["inicio", "fin", "duración", "transición", "movimiento"], rows: metrics.shots.map((shot) =>
        [shot.startSec, shot.endSec, shot.durationSec, shot.transition, shot.motion ?? null]) },
      color: metrics.color, hook: metrics.hook, audio: audio && { ...audio, transcript: audio.transcript?.slice(0, 1500) },
      textRegions: metrics.textRegions.slice(0, 24),
    },
  };
}
