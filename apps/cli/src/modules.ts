import { readFile } from "node:fs/promises";
import { platform } from "node:os";
import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { type DeviceMetadata, HardwareReport } from "@mos/schemas";
import { z } from "zod";
import type { WorkspaceAdapter, createApiClient } from "@mos/sync";
import { root } from "./config.ts";

export async function workspaceModule(name: string, knownPath: string): Promise<Record<string, unknown> | undefined> {
  try {
    return await import(name) as Record<string, unknown>;
  } catch (error) {
    const e = error as NodeJS.ErrnoException;
    if (e.code !== "ERR_MODULE_NOT_FOUND" || !e.message.includes("'" + name + "'")) throw error;
  }
  const directory = resolve(root, knownPath);
  let manifest: string;
  try {
    manifest = await readFile(resolve(directory, "package.json"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  const { main } = z.object({ name: z.literal(name), main: z.string() }).parse(JSON.parse(manifest));
  const entry = resolve(directory, main);
  if (!entry.startsWith(directory + sep)) throw new Error("La entrada del paquete queda fuera de su carpeta.");
  return await import(pathToFileURL(entry).href) as Record<string, unknown>;
}

export async function loadAdapter(modulePath: string | undefined, options: { workspaceDir?: string; stateFile?: string }) {
  const mod = modulePath
    ? await import(pathToFileURL(resolve(modulePath)).href) as Record<string, unknown>
    : await import("./workspace-adapter.ts");
  const factory = mod?.createSyncAdapter;
  if (typeof factory !== "function") {
    throw new Error("Falta createSyncAdapter en @mos/workspace. Configura MOS_WORKSPACE_ADAPTER con el módulo del adaptador.");
  }
  const adapter = await factory(options) as WorkspaceAdapter & {
    publishLocalRenders?(businessId: string, client: ReturnType<typeof createApiClient>): Promise<number>;
  };
  if (!adapter || typeof adapter.collectChanges !== "function" || typeof adapter.acknowledge !== "function"
    || typeof adapter.applyRemoteChanges !== "function") {
    throw new Error("El módulo no implementa WorkspaceAdapter.");
  }
  return adapter;
}

export async function detectDeviceCapabilities(): Promise<HardwareReport | undefined> {
  try {
    const mod = await workspaceModule("@mos/media-engine", "packages/media-engine");
    const detect = typeof mod?.detectHardware === "function"
      ? mod.detectHardware as (opts?: { force?: boolean }) => Promise<unknown>
      : undefined;
    if (!detect) return undefined;
    const parsed = HardwareReport.safeParse(await detect());
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export async function detectDeviceMetadata(options?: {
  workspaceDir?: string;
  businessId?: string;
}): Promise<DeviceMetadata> {
  const osLabel = platform() === "win32" ? "Windows" : platform() === "darwin" ? "macOS" : "Linux";
  const workspaceDir = options?.workspaceDir
    ? resolve(options.workspaceDir)
    : resolve(root, process.env.MOS_WORKSPACES_DIR || "workspaces");
  let sourceFolders: string[] | undefined;
  if (options?.businessId) {
    try {
      const mod = await workspaceModule("@mos/workspace", "packages/workspace");
      const Workspace = mod?.Workspace as {
        open?: (ref: string, dir: string) => Promise<{ sources(): Promise<Array<{ path: string }>> }>;
      } | undefined;
      if (typeof Workspace?.open === "function") {
        const ws = await Workspace.open(options.businessId, workspaceDir);
        const folders = (await ws.sources()).map((source) => source.path).filter(Boolean).slice(0, 20);
        if (folders.length) sourceFolders = folders;
      }
    } catch {
      // Optional: workspace may not exist locally yet.
    }
  }
  return {
    os: osLabel,
    platform: process.platform,
    workspaceDir,
    ...(sourceFolders ? { sourceFolders } : {}),
  };
}
