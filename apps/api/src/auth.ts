import { createHash } from "node:crypto";
import { z } from "zod";
import { ApiFailure } from "./errors.ts";
import type { Repo, Transaction } from "./repo.ts";

export type Actor = { kind: "user"; userId: string } | { kind: "device"; deviceId: string; businessId: string };
export type VerifyUser = (token: string) => Promise<string | null>;

export const hash = (value: string): string => createHash("sha256").update(value).digest("hex");
export const unauthorized = () => new ApiFailure(401, "unauthorized", "Inicia sesión o enlaza un dispositivo.");

export function supabaseVerifier(url: string | undefined, anonKey: string | undefined): VerifyUser {
  return async (token) => {
    if (!url || !anonKey) throw new ApiFailure(503, "auth_unavailable", "Configura Supabase Auth para iniciar sesión.");
    let response: Response;
    try {
      response = await fetch(new URL("/auth/v1/user", url), {
        headers: { apikey: anonKey, Authorization: "Bearer " + token }, signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new ApiFailure(503, "auth_unavailable", "Supabase Auth no está disponible.");
    }
    if ([400, 401, 403, 422].includes(response.status)) return null;
    if (!response.ok) throw new ApiFailure(503, "auth_unavailable", "Supabase Auth no está disponible.");
    const user = z.object({ id: z.uuid() }).safeParse(await response.json());
    return user.success ? user.data.id : null;
  };
}

export async function authenticate(repo: Repo, verifyUser: VerifyUser, authorization?: string, extensionOnly = false): Promise<Actor> {
  const token = authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw unauthorized();
  if (extensionOnly || token.startsWith("mos_device_")) {
    const pattern = extensionOnly ? /^mos_extension_[A-Za-z0-9_-]{43}$/ : /^mos_device_[A-Za-z0-9_-]{43}$/;
    if (!pattern.test(token)) throw unauthorized();
    const device = await repo.run((tx) => tx.device(hash(token)));
    if (!device) throw unauthorized();
    return { kind: "device", deviceId: device.id, businessId: device.businessId };
  }
  if (token.startsWith("mos_extension_")) throw unauthorized();
  const userId = await verifyUser(token);
  if (!userId) throw unauthorized();
  return { kind: "user", userId };
}

export const scoped = (tx: Transaction, actor: Actor) =>
  actor.kind === "device" ? Promise.resolve([actor.businessId]) : tx.businessIds(actor.userId);
