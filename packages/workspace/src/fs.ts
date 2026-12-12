import { mkdir, readFile, rename, rm, writeFile, readdir, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import type { VersionErrorCode } from "@mos/schemas";
import type { z } from "zod";

export class WorkspaceError extends Error {
  constructor(
    public code: "not_found" | "version_conflict" | "invalid" | "path_escape" | "exists" | "invalid_transition" | "upload_rejected" | VersionErrorCode,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "WorkspaceError";
  }
}

/** Throws if `target` is not inside `root` (prevents ../ escapes from agent input). */
export function ensureInside(root: string, target: string): string {
  const abs = isAbsolute(target) ? resolve(target) : resolve(root, target);
  const rel = relative(resolve(root), abs);
  if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel) && !rel.split(sep).includes(".."))) return abs;
  throw new WorkspaceError("path_escape", `path escapes workspace: ${target}`);
}

export async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

export async function readJson<S extends z.ZodType>(path: string, schema: S): Promise<z.infer<S>> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new WorkspaceError("not_found", `missing ${path}`);
    throw e;
  }
  const parsed = schema.safeParse(JSON.parse(raw));
  if (!parsed.success) throw new WorkspaceError("invalid", `invalid data in ${path}`, parsed.error.issues);
  return parsed.data;
}

export async function readJsonOr<S extends z.ZodType>(path: string, schema: S, fallback: z.infer<S>): Promise<z.infer<S>> {
  if (!(await exists(path))) return fallback;
  return readJson(path, schema);
}

/** Atomic write: temp file + rename, so a crash never leaves half-written JSON. */
export async function writeJson(path: string, data: unknown): Promise<void> {
  await writeText(path, JSON.stringify(data, null, 2) + "\n");
}

export async function writeText(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(tmp, text, { encoding: "utf8", flag: "wx" });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

const locks = new Map<string, Promise<unknown>>();
/** Serializes read-modify-write cycles per file inside this process. */
export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(key, next);
  try {
    return await next;
  } finally {
    if (locks.get(key) === next) locks.delete(key);
  }
}

/** SQLite supplies an OS-level lock released automatically if its process exits. No job data lives in this file. */
export async function tryDiskLock<T>(path: string, fn: () => Promise<T>): Promise<{ value: T } | undefined> {
  const db = new DatabaseSync(path);
  try {
    try {
      db.exec("PRAGMA busy_timeout = 0; BEGIN IMMEDIATE");
    } catch (error) {
      if ([5, 6].includes((error as { errcode?: number }).errcode ?? -1)) return;
      throw error;
    }
    return { value: await fn() };
  } finally {
    db.close();
  }
}

export async function withDiskLock<T>(path: string, fn: () => Promise<T>): Promise<T> {
  return withLock(path, async () => {
    for (let attempt = 0; attempt < 400; attempt++) {
      const locked = await tryDiskLock(path, fn);
      if (locked) return locked.value;
      await delay(25);
    }
    throw new WorkspaceError("version_conflict", "Otra operación local mantiene el recurso ocupado.");
  });
}

/**
 * Read → mutate → validate → write, with optimistic concurrency on `version`
 * when the entity has one and `expectedVersion` is given.
 */
export async function updateJson<S extends z.ZodType>(
  path: string,
  schema: S,
  mutate: (current: z.infer<S>) => z.infer<S> | Promise<z.infer<S>>,
  opts: { expectedVersion?: number; bumpVersion?: boolean } = {},
): Promise<z.infer<S>> {
  return withLock(path, async (): Promise<z.infer<S>> => {
    const current = await readJson(path, schema);
    const cv = (current as { version?: number }).version;
    if (opts.expectedVersion !== undefined && cv !== undefined && cv !== opts.expectedVersion) {
      throw new WorkspaceError("version_conflict", `expected version ${opts.expectedVersion}, found ${cv}`, { current });
    }
    let next: z.infer<S> = (await mutate(structuredClone(current))) as z.infer<S>;
    if (opts.bumpVersion !== false && cv !== undefined) next = { ...(next as object), version: cv + 1 } as z.infer<S>;
    if ((next as { updatedAt?: string }).updatedAt !== undefined) (next as { updatedAt?: string }).updatedAt = new Date().toISOString();
    const valid = schema.parse(next) as z.infer<S>;
    await writeJson(path, valid);
    return valid;
  });
}

export async function listDirs(path: string): Promise<string[]> {
  if (!(await exists(path))) return [];
  const entries = await readdir(path, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory()).map((e) => e.name);
}

export const nowIso = () => new Date().toISOString();
