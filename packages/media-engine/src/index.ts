import type { MediaEngine } from "@mos/schemas";
import { makeContactSheet } from "./contact-sheet.ts";
import { detectHardware } from "./hardware.ts";
import { enhancePhoto } from "./photo.ts";
import { probe } from "./probe.ts";
import { makeProxy } from "./proxy.ts";
import { render } from "./render.ts";
import { transcribe } from "./transcribe.ts";
import { validatePlan } from "./validate.ts";
import { importVersion } from "./upload.ts";
import { verify } from "./verify.ts";

export function createMediaEngine(): MediaEngine {
  return { detectHardware, probe, makeProxy, makeContactSheet, transcribe, validatePlan, render, verify, importVersion, enhancePhoto };
}

export const mediaEngine = createMediaEngine();

export { detectHardware, probe, makeProxy, makeContactSheet, transcribe, validatePlan, render, verify, importVersion, enhancePhoto };
export { verifyFile, type FileRules } from "./verify.ts";
export { detectVideoAcceleration, type VideoAccelerationCaps } from "./hardware.ts";
export { EnginePlanError } from "./validate.ts";
export { makePanelVideo } from "./panel-video.ts";
export { hashFile, readMedia, mediaFacts } from "./probe.ts";
export { MediaTimeout, mediaTimeouts } from "./process.ts";
export { assertRenderFile, bindRenderInputs, digestRenderData } from "./render-inputs.ts";
export { resolveSubtitleSafeZone, subtitleSafeMargins, verifyAssSafeZone } from "./subtitles.ts";
export { buildBlurMaskFilters, validateBlurMasks } from "./blur-masks.ts";
export * from "./style-reference.ts";
export { WhisperWorkerClient, getWhisperWorkerStats, shutdownMediaWorkers } from "./whisper-client.ts";
