import { randomBytes } from "node:crypto";
import { ANALYTICS_EXTENSION_NAME, newId, type DeviceMetadata, type HardwareReport } from "@mos/schemas";
import { hash, type Actor } from "./auth.ts";
import { ApiFailure } from "./errors.ts";
import { requireScope } from "./operations.ts";
import { addSeconds } from "./queue.ts";
import type { Repo } from "./repo.ts";

const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function deviceLink(repo: Repo, verifyUrl: string) {
  // Rate-limit unsuccessful exchanges. Use the actual peer address at the Hono entry point.
  const attempts = new Map<string, { count: number; until: number }>();
  let nextSweep = 0;
  function failedAttempts(peer: string) {
    const now = Date.now();
    if (now >= nextSweep) {
      for (const [key, state] of attempts) if (state.until <= now) attempts.delete(key);
      nextSweep = now + 60_000;
    }
    const state = attempts.get(peer);
    if (state && state.until > now) return state;
    const fresh = { count: 0, until: now + 60_000 };
    attempts.set(peer, fresh);
    return fresh;
  }

  return {
    async start(actor: Actor, businessId: string, purpose: "worker" | "extension" = "worker") {
      if (actor.kind !== "user") throw new ApiFailure(403, "user_required", "El código debe solicitarse desde una cuenta de usuario.");
      return repo.run(async (tx) => {
        await requireScope(tx, actor, businessId);
        const expiresAt = addSeconds(await tx.now(), 600);
        for (let attempt = 0; attempt < 4; attempt++) {
          const code = Array.from(randomBytes(8), (byte) => alphabet[byte % 32]).join("");
          if (await tx.addLink({ hash: hash(purpose === "extension" ? "extension:" + code : code), businessId, expiresAt })) return { code, expiresAt, verifyUrl };
        }
        throw new ApiFailure(503, "link_unavailable", "No se pudo reservar un código. Inténtalo de nuevo.");
      });
    },

    async complete(
      body: { code: string; deviceName: string; capabilities?: HardwareReport; metadata?: DeviceMetadata },
      peer: string,
      purpose: "worker" | "extension" = "worker",
    ) {
      const rate = failedAttempts(peer);
      if (rate.count >= 20) throw new ApiFailure(429, "link_rate_limited", "Demasiados intentos. Espera un minuto.");
      rate.count++;
      const code = body.code.toUpperCase();
      const deviceToken = (purpose === "extension" ? "mos_extension_" : "mos_device_") + randomBytes(32).toString("base64url");
      const device = await repo.run(async (tx) => {
        const name = purpose === "extension" ? ANALYTICS_EXTENSION_NAME : body.deviceName.trim();
        if (purpose === "worker" && name === ANALYTICS_EXTENSION_NAME) return;
        if (!name || !/^[0-9A-HJKMNP-TV-Z]{8}$/.test(code)) return;
        return tx.redeemLink(hash(purpose === "extension" ? "extension:" + code : code), await tx.now(), {
          id: newId("device"),
          tokenHash: hash(deviceToken),
          name,
          kind: purpose,
          capabilities: purpose === "worker" ? body.capabilities : undefined,
          metadata: body.metadata,
        });
      });
      if (!device) throw new ApiFailure(400, "invalid_link_code", "El código no es válido, caducó o ya se usó.");
      rate.count--;
      return { deviceId: device.id, deviceToken, businessIds: [device.businessId] };
    },
  };
}
