import { API_ROUTES, ApiError } from "@mos/schemas";
import { z } from "zod";

export class ApiClientError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string, public readonly details?: unknown) {
    super(message);
  }
}

export interface ApiOptions {
  baseUrl: string;
  token?: string;
  fetch?: typeof globalThis.fetch;
}

type Routes = typeof API_ROUTES;
type Route = { [K in keyof Routes]: Routes[K] extends { res: z.ZodType } ? K : never }[keyof Routes];

/** Create a bearer-aware HTTP client for the JSON routes with a response schema. */
export function createApiClient(options: ApiOptions) {
  const request = options.fetch ?? globalThis.fetch;
  return async function call<K extends Route>(key: K, input: {
    params?: Record<string, string>;
    query?: Record<string, string | undefined>;
    body?: unknown;
    headers?: Record<string, string>;
    signal?: AbortSignal;
  } = {}): Promise<z.output<Routes[K]["res"]>> {
    const route = API_ROUTES[key];
    const path = route.path.replace(/:([a-zA-Z]+)/g, (_, param: string) => {
      const value = input.params?.[param];
      if (!value) throw new Error("Falta el parámetro " + param);
      return encodeURIComponent(value);
    });
    const url = new URL(path, options.baseUrl);
    for (const [name, value] of Object.entries(input.query ?? {})) {
      if (value !== undefined) url.searchParams.set(name, value);
    }
    const fence = AbortSignal.timeout(20_000);
    const signal = input.signal ? AbortSignal.any([input.signal, fence]) : fence;
    let response: Response;
    try {
      response = await request(url, {
        method: route.method, signal, redirect: "error",
        headers: {
          Accept: "application/json",
          ...(options.token ? { Authorization: "Bearer " + options.token } : {}),
          ...(input.body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...input.headers,
        },
        body: input.body === undefined ? undefined : JSON.stringify(input.body),
      });
    } catch {
      throw new ApiClientError(0, "network_error", "No se pudo conectar con la API.");
    }
    const body: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      const problem = ApiError.safeParse(body);
      if (problem.success) {
        const { code, message, details } = problem.data.error;
        throw new ApiClientError(response.status, code, message, details);
      }
      throw new ApiClientError(response.status, "http_error", "La API devolvió un error HTTP " + response.status + ".");
    }
    const parsed = route.res.safeParse(body);
    if (!parsed.success) throw new ApiClientError(response.status, "invalid_response", "La respuesta de la API no cumple el contrato.");
    return parsed.data as z.output<Routes[K]["res"]>;
  };
}
