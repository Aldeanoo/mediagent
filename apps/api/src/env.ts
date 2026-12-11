import { fileURLToPath } from "node:url";

export const root = new URL("../../../", import.meta.url);

export function loadEnv(): void {
  try {
    process.loadEnvFile(fileURLToPath(new URL(".env", root)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

