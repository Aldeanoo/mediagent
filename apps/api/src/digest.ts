import { hash } from "./auth.ts";

/** SHA-256 of a JSON value whose object keys are sorted, so equal data gives equal digests. */
export const digest = (value: unknown): string => hash(JSON.stringify(value, (_key, item: unknown) =>
  item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item));
