import { z } from "zod";

export const HttpUrl = z.url({ protocol: /^https?$/ });

export function demoImagePath(path?: string): string | undefined {
  return path && /^\/demo\/[a-z0-9-]+\.jpg$/.test(path) ? path : undefined;
}

export function isExpired(expiresAt: string): boolean {
  const expires = Date.parse(expiresAt);
  return !Number.isFinite(expires) || expires <= Date.now();
}
