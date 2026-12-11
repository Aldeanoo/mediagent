import type { MediaEngine } from "@mos/schemas";

let cached: MediaEngine | null = null;

export class EngineUnavailableError extends Error {
  code = "engine_unavailable" as const;
  constructor(cause: unknown) {
    super(`@mos/media-engine is not available: ${(cause as Error)?.message ?? cause}`);
  }
}

/**
 * Loads the media engine lazily so the core (and MCP tools that don't render)
 * work even while the engine package is being built. Accepts `createMediaEngine()`,
 * a `mediaEngine` instance or a default export.
 */
export async function getEngine(): Promise<MediaEngine> {
  if (cached) return cached;
  try {
    const mod: Record<string, unknown> = await import("@mos/media-engine" as string);
    const candidate =
      typeof mod.createMediaEngine === "function"
        ? await (mod.createMediaEngine as () => MediaEngine | Promise<MediaEngine>)()
        : (mod.mediaEngine ?? (typeof mod.default === "function" ? await (mod.default as () => MediaEngine)() : mod.default));
    if (!candidate || typeof (candidate as MediaEngine).render !== "function") throw new Error("module does not export a MediaEngine");
    cached = candidate as MediaEngine;
    return cached;
  } catch (e) {
    throw new EngineUnavailableError(e);
  }
}

/** For tests. */
export function setEngine(engine: MediaEngine | null) {
  cached = engine;
}
