import type { ZodType } from "zod";
import {
  AnalyticsIngestBatch,
  AnalyticsIngestResponse,
  ExtensionConfig,
  ExtensionPairRequest,
  ExtensionPairResponse,
  type AnalyticsIngestItem,
} from "@mos/schemas/analytics-ingest";
import { collectClientMetadata } from "./client-metadata.ts";
import type { Connection } from "./state.ts";

export class ApiError extends Error {}

export function localApiBase(value: string): string {
  try {
    const url = new URL(value.trim());
    if (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) && url.port === "8787"
      && !url.search && !url.hash && !url.username && !url.password) {
      return url.origin + url.pathname.replace(/\/+$/, "");
    }
  } catch {
    // Keep diagnostics free of URLs supplied by a caller.
  }
  throw new ApiError("Usa una URL HTTP de localhost o 127.0.0.1 en el puerto 8787.");
}

async function request<T>(base: string, route: string, schema: ZodType<T>, options: { token?: string; body?: object } = {}): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  if (options.token) headers.set("Authorization", `Bearer ${options.token}`);
  if (options.body) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(localApiBase(base) + route, {
      method: options.body ? "POST" : "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(12_000),
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("No se pudo conectar con la API local de Marketing OS.");
  }
  if (!response.ok) {
    if (route === "/v1/extension/pair" && [400, 401, 403, 404, 410, 422].includes(response.status)) {
      throw new ApiError("La API rechazó el código de emparejamiento. Genera un código nuevo en Marketing OS.");
    }
    if ([401, 403].includes(response.status)) throw new ApiError("La API rechazó el acceso. Vuelve a emparejar la extensión.");
    throw new ApiError(`La API respondió con un error (HTTP ${response.status}).`);
  }
  const data = await response.json().catch(() => undefined);
  const result = schema.safeParse(data);
  if (!result.success) throw new ApiError("La respuesta de la API local no coincide con el contrato de la extensión.");
  return result.data;
}

export async function pair(apiBaseUrl: string, code: string): Promise<Connection> {
  const client = collectClientMetadata();
  const parsed = ExtensionPairRequest.safeParse({ code, client });
  if (!parsed.success) {
    throw new ApiError("La API rechazó el código de emparejamiento. Genera un código nuevo en Marketing OS.");
  }
  const result = await request(apiBaseUrl, "/v1/extension/pair", ExtensionPairResponse, { body: parsed.data });
  return { token: result.token, apiBaseUrl: localApiBase(result.apiBaseUrl), pairedAt: Date.now() };
}

export function config(connection: Connection): Promise<ExtensionConfig> {
  return request(connection.apiBaseUrl, "/v1/extension/config", ExtensionConfig, { token: connection.token });
}

export function ingest(connection: Connection, businessId: string, collectedAt: string, items: AnalyticsIngestItem[]) {
  const batch = AnalyticsIngestBatch.parse({ source: "extension", collectedAt, items, client: collectClientMetadata() });
  return request(connection.apiBaseUrl, `/v1/businesses/${encodeURIComponent(businessId)}/analytics/ingest`, AnalyticsIngestResponse, { token: connection.token, body: batch });
}
