import type { EditClip, EditPlan, MediaAsset, RenderContext, RenderKind } from "@mos/schemas";

export const aspects: Record<EditPlan["format"], readonly [number, number]> = {
  "9:16": [9, 16], "4:5": [4, 5], "1:1": [1, 1], "16:9": [16, 9],
};
export const clipFrames = (clip: EditClip, fps: number) => Math.max(1, Math.round((clip.end - clip.start) / clip.speed * fps));
export const cardFrames = (plan: EditPlan) => plan.closingCard.enabled ? Math.max(1, Math.round(plan.closingCard.durationSec * plan.fps)) : 0;
export const contentFrames = (plan: EditPlan) => plan.clips.reduce((total, clip) => total + clipFrames(clip, plan.fps), 0);
export const durationSec = (plan: EditPlan) => (contentFrames(plan) + cardFrames(plan)) / plan.fps;

export function outputSize(plan: EditPlan, kind: RenderKind, ctx: RenderContext, assets: Map<string, MediaAsset>) {
  const [aspectWidth, aspectHeight] = aspects[plan.format];
  const short = Math.min(aspectWidth, aspectHeight);
  const dimensions = (size: number) => ({
    width: 2 * Math.round(size * aspectWidth / short / 2),
    height: 2 * Math.round(size * aspectHeight / short / 2),
  });
  if (kind === "preview") return dimensions(720);
  const uhd = dimensions(2160);
  const nativeUhd = plan.clips.every(({ assetId, crop }) => {
    const probe = assets.get(assetId)?.probe;
    const width = (probe?.width ?? 0) * (typeof crop === "string" ? 1 : crop.w);
    const height = (probe?.height ?? 0) * (typeof crop === "string" ? 1 : crop.h);
    return width >= uhd.width && height >= uhd.height;
  });
  return ctx.editing.finalResolution === "2160p" && nativeUhd ? uhd : dimensions(1080);
}

export async function resolveAssets(plan: EditPlan, ctx: RenderContext): Promise<Map<string, MediaAsset>> {
  const ids = [...new Set(plan.clips.map(({ assetId }) => assetId))];
  return new Map(await Promise.all(ids.map(async (id) => [id, await ctx.getAsset(id)] as const)));
}
