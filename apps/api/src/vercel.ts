import { handle } from "hono/vercel";
import { createRuntimeApp } from "./runtime.ts";

export function createVercelApp(env: NodeJS.ProcessEnv = process.env) {
  return createRuntimeApp(env, { serverless: true }).app;
}

export function createVercelHandler(env: NodeJS.ProcessEnv = process.env) {
  return handle(createVercelApp(env));
}

let cachedApp: ReturnType<typeof createVercelApp> | undefined;

export function getVercelApp() {
  cachedApp ??= createVercelApp(process.env);
  return cachedApp;
}
