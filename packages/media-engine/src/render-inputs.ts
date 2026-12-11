import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";
import { EditPlan, RevisionRenderInputs, type RenderContext } from "@mos/schemas";
import { hashFile } from "./probe.ts";

/** JSON digest independent of object key order, including after a JSONB round trip. */
export function digestRenderData(value: unknown): string {
  const json = JSON.stringify(value, (_key, item) => {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      return Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]));
    }
    return item;
  });
  return createHash("sha256").update(json).digest("hex");
}

export async function assertRenderFile(path: string | undefined, expected: string, label: string) {
  if (!path || !isAbsolute(path) || await hashFile(path).catch(() => undefined) !== expected) {
    throw Object.assign(new Error(`${label}: falta el archivo fijado o su SHA-256 ha cambiado.`), { code: "render_input_changed" });
  }
}

/** Bind a revision to the bytes available on this device. Call again after rendering to detect changes during compute. */
export async function bindRenderInputs(plan: EditPlan, input: RevisionRenderInputs, ctx: RenderContext): Promise<RenderContext> {
  const pinned = RevisionRenderInputs.parse(input);
  const assets = new Map(pinned.assets.map((entry) => [entry.assetId, entry]));
  const ids = new Set(plan.clips.map(({ assetId }) => assetId));
  if (digestRenderData(EditPlan.parse(plan)) !== pinned.planSha256 || assets.size !== ids.size ||
    assets.size !== pinned.assets.length || [...ids].some((id) => !assets.has(id)) ||
    Boolean(pinned.closingCardSha256) !== plan.closingCard.enabled || Boolean(pinned.musicSha256) !== Boolean(plan.music)) {
    throw Object.assign(new Error("Los insumos fijados no corresponden al plan de la revisión."), { code: "invalid_render_inputs" });
  }
  const resolved = new Map<string, Awaited<ReturnType<RenderContext["getAsset"]>>>();
  for (const [id, entry] of assets) {
    ctx.signal?.throwIfAborted();
    const asset = await ctx.getAsset(id);
    if (asset.id !== id || asset.sha256 !== entry.sha256 || (entry.transcript && entry.transcript.assetId !== id)) {
      throw Object.assign(new Error("La identidad del recurso o la transcripción han cambiado: " + id), { code: "render_input_changed" });
    }
    await assertRenderFile(asset.originalPath, entry.sha256, "Original " + id);
    resolved.set(id, asset);
  }
  if (pinned.closingCardSha256) await assertRenderFile(ctx.closingCardPath, pinned.closingCardSha256, "Tarjeta de cierre");
  if (pinned.musicSha256) await assertRenderFile(ctx.musicPath, pinned.musicSha256, "Música");
  ctx.signal?.throwIfAborted();
  return {
    ...ctx,
    editing: pinned.editing,
    getAsset: async (id) => {
      const asset = resolved.get(id);
      if (!asset) throw new Error("Recurso fuera de la revisión: " + id);
      return asset;
    },
    getTranscript: async (id) => assets.get(id)?.transcript ?? null,
  };
}
