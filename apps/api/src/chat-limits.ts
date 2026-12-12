import { getConnInfo } from "@hono/node-server/conninfo";
import { isIP } from "node:net";
import type { AppContext } from "./app.ts";

export function chatLimits(env: NodeJS.ProcessEnv = process.env) {
  function integer(name: string, fallback: number, min: number, max: number) {
    const value = Number(env[name]);
    return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
  }
  return {
    anonymous: integer("MOS_CHAT_ANON_PER_HOUR", 20, 1, 1000),
    account: integer("MOS_CHAT_USER_PER_DAY", 100, 1, 10000),
    accountIp: integer("MOS_CHAT_AUTH_IP_PER_DAY", 200, 1, 10000),
    global: integer("MOS_CHAT_GLOBAL_PER_HOUR", 300, 1, 50000),
    input: integer("MOS_CHAT_MAX_INPUT_CHARS", 4000, 100, 16000),
    output: integer("MOS_CHAT_MAX_OUTPUT_TOKENS", 3072, 256, 16384),
    trustedHeader: env.MOS_CHAT_TRUSTED_IP_HEADER?.trim().toLowerCase() || (env.VERCEL === "1" ? "x-real-ip" : undefined),
  };
}

export const CHAT_BODY_BYTES = 192 * 1024;
const hour = 3600_000;
const day = 24 * hour;

export function createChatLimiter(limits: ReturnType<typeof chatLimits>, now = Date.now) {
  const buckets = new Map<string, { count: number; expires: number }>();
  let nextSweep = 0;
  return (ip: string, principal?: string) => {
    const time = now();
    if (time >= nextSweep) {
      for (const [key, bucket] of buckets) if (bucket.expires <= time) buckets.delete(key);
      nextSweep = time + 60_000;
    }
    const checks: Array<[string, number, number]> = [
      ["all", limits.global, hour],
      principal ? ["account-ip:" + ip, limits.accountIp, day] : ["demo-ip:" + ip, limits.anonymous, hour],
    ];
    if (principal) checks.push(["principal:" + principal, limits.account, day]);
    const entries = checks.map(([key, max, window]) => {
      const current = buckets.get(key);
      return { key, max, bucket: current && current.expires > time ? current : { count: 0, expires: time + window } };
    });
    const retry = Math.max(0, ...entries.filter(({ bucket, max }) => bucket.count >= max)
      .map(({ bucket }) => Math.ceil((bucket.expires - time) / 1000)));
    if (retry) return retry;
    for (const { key, bucket } of entries) buckets.set(key, { ...bucket, count: bucket.count + 1 });
    return 0;
  };
}

export function clientIp(context: AppContext, trustedHeader?: string) {
  const forwarded = trustedHeader && context.req.header(trustedHeader)?.trim();
  if (forwarded && isIP(forwarded)) return forwarded.replace(/^::ffff:/i, "");
  try {
    return getConnInfo(context).remote.address?.replace(/^::ffff:/i, "") ?? "unknown";
  } catch {
    return "unknown";
  }
}

export function abusiveInput(text: string) {
  return /[\u0000-\u0008\u000b\u000c\u000e-\u001f]|(\S)\1{95}|(?:https?:\/\/[^\s]+\s*){12}/iu.test(text);
}
