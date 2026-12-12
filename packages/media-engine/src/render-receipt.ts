import { readFile } from "node:fs/promises";
import type { EditPlan, MediaAsset, RenderContext, RenderKind } from "@mos/schemas";
import { hashFile } from "./probe.ts";
import { digestRenderData } from "./render-inputs.ts";

export const renderReceiptPath = (mp4: string) => mp4 + ".proof.json";

/** Rebuild the receipt from expected render inputs and the observed MP4 digest. */
export async function renderReceipt(input: {
  plan: EditPlan;
  kind: RenderKind;
  ctx: RenderContext;
  assets: Map<string, MediaAsset>;
  ass?: string;
  music?: string;
  musicSha256?: string;
  closing?: string;
  closingSha256?: string;
  fileSha256: string;
}) {
  const { plan, kind, ctx, assets, ass, music, closing, fileSha256 } = input;
  const inputsSha256 = digestRenderData({
    plan, editing: ctx.editing,
    originals: [...assets.values()].map(({ id, sha256 }) => ({ id, sha256 })),
    ass,
    musicSha256: input.musicSha256 ?? (music && await hashFile(music)),
    closingSha256: input.closingSha256 ?? (closing && await hashFile(closing)),
  });
  return { schemaVersion: 1, kind, fileSha256, inputsSha256 };
}

export async function receiptMatches(path: string, expected: Awaited<ReturnType<typeof renderReceipt>>) {
  try {
    const observed: unknown = JSON.parse(await readFile(renderReceiptPath(path), "utf8"));
    return digestRenderData(observed) === digestRenderData(expected);
  } catch {
    return false;
  }
}
