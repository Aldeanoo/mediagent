import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BusinessId, LinkCompleteResponse } from "@mos/schemas";
import { z } from "zod";

export const root = fileURLToPath(new URL("../../../", import.meta.url));
export const configDir = process.env.MOS_CLI_CONFIG_DIR ? resolve(process.env.MOS_CLI_CONFIG_DIR) : join(homedir(), ".marketing-os");
export const execute = promisify(execFile);
const credentialsPath = join(configDir, "credentials.json");
const settingsPath = join(configDir, "settings.json");

export const Settings = z.object({
  apiUrl: z.url(),
  businessId: BusinessId,
  workspaceDir: z.string().optional(),
  adapter: z.string().optional(),
});
const Credentials = LinkCompleteResponse.extend({ apiUrl: z.url() });
export type Credentials = z.output<typeof Credentials>;

export function loadEnv(): void {
  try { process.loadEnvFile(join(root, ".env")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function read<S extends z.ZodType>(path: string, schema: S): Promise<z.output<S> | undefined> {
  try { return schema.parse(JSON.parse(await readFile(path, "utf8"))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export const loadCredentials = () => read(credentialsPath, Credentials);
export const loadSettings = () => read(settingsPath, Settings);

async function protectDirectory(): Promise<void> {
  await mkdir(configDir, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") {
    await chmod(configDir, 0o700);
    return;
  }
  const { stdout } = await execute("whoami.exe", ["/user", "/fo", "csv", "/nh"], { windowsHide: true });
  const sid = stdout.match(/S-1-[\d-]+/)?.[0];
  if (!sid) throw new Error("No se pudo identificar al usuario actual para proteger las credenciales.");
  await execute("icacls.exe", [configDir, "/inheritance:r", "/grant:r", `*${sid}:(OI)(CI)F`], { windowsHide: true });
}

async function save(path: string, data: unknown, protect: boolean) {
  if (protect) await protectDirectory();
  else await mkdir(configDir, { recursive: true, mode: 0o700 });
  const temporary = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export const saveCredentials = (value: Credentials) => save(credentialsPath, Credentials.parse(value), true);
export const saveSettings = (value: z.output<typeof Settings>) => save(settingsPath, Settings.parse(value), false);

export function apiOrigin(value: string) {
  const url = new URL(value);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.username || url.password || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new Error("Usa HTTPS para la API o HTTP en el equipo local.");
  }
  return url.origin;
}
