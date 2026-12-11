import { z } from "zod";
import { ApiFailure } from "./errors.ts";

const protocol = "mos-contact-sheet-v1";
const outcome = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("completed") }),
  z.strictObject({
    status: z.literal("failed"),
    code: z.enum(["source_unavailable", "source_changed", "unsupported_media", "render_failed", "upload_failed"]),
  }),
]);

export type ModalRequest = {
  businessId: string;
  jobId: string;
  assetId: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  frames: number;
  sourceUrl: string;
  uploadUrl: string;
};

export interface ModalExecutor {
  ready(): Promise<boolean>;
  execute(request: ModalRequest): Promise<z.output<typeof outcome>>;
}

export const modalUnavailable = () =>
  new ApiFailure(409, "modal_unavailable", "El ejecutor autorizado de Modal no está disponible.");

export function modalExecutor(
  env: NodeJS.ProcessEnv,
  storage: { origin: string; bucket: string; isPrivate(): Promise<boolean> },
  request: typeof fetch = fetch,
): ModalExecutor | undefined {
  const { MOS_MODAL_URL, MOS_MODAL_PROXY_KEY, MOS_MODAL_PROXY_SECRET, MOS_MODAL_WORKER_SECRET } = env;
  if (!MOS_MODAL_URL || !MOS_MODAL_PROXY_KEY || !MOS_MODAL_PROXY_SECRET || !MOS_MODAL_WORKER_SECRET
    || !/^[A-Za-z0-9_-]{32,128}$/.test(MOS_MODAL_WORKER_SECRET)) return;
  let base: URL;
  try { base = new URL(MOS_MODAL_URL); } catch { return; }
  if (base.protocol !== "https:" || !/^[a-z0-9-]+\.modal\.run$/.test(base.hostname)
    || base.port || base.username || base.password || base.pathname !== "/" || base.search || base.hash) return;
  const headers = {
    "Modal-Key": MOS_MODAL_PROXY_KEY,
    "Modal-Secret": MOS_MODAL_PROXY_SECRET,
    "X-MOS-Worker-Secret": MOS_MODAL_WORKER_SECRET,
    "Content-Type": "application/json",
  };
  const call = async (path: string, timeout: number, body?: unknown): Promise<unknown> => {
    try {
      const response = await request(new URL(path, base), {
        method: body === undefined ? "GET" : "POST", headers, redirect: "error",
        signal: AbortSignal.timeout(timeout), body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (response.ok) return await response.json();
    } catch { /* Do not expose URLs, headers or provider errors. */ }
    throw modalUnavailable();
  };
  return {
    async ready() {
      try {
        if (!(await storage.isPrivate())) return false;
        const info = z.object({ protocol: z.literal(protocol), storageOrigin: z.string(), bucket: z.string() })
          .safeParse(await call("/health", 8000));
        return info.success && info.data.storageOrigin === storage.origin && info.data.bucket === storage.bucket;
      } catch { return false; }
    },
    async execute(input) {
      const result = outcome.safeParse(await call("/execute", 105_000, { protocol, ...input }));
      if (!result.success) throw modalUnavailable();
      return result.data;
    },
  };
}
