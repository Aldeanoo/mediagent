import { serve } from "@hono/node-server";
import { loadEnv } from "./env.ts";
import { createRuntimeApp } from "./runtime.ts";

loadEnv();
const { app, compute, port, hostname } = createRuntimeApp(process.env, { serverless: false });
serve({ fetch: app.fetch, port, hostname }, (info) => console.log(`Marketing OS API en http://${hostname}:${info.port}`));
compute.start();
