import type { MediaEngine } from "@mos/schemas";
import { makeContactSheet } from "./contact-sheet.ts";
import { detectHardware } from "./hardware.ts";
import { enhancePhoto } from "./photo.ts";
import { probe } from "./probe.ts";
import { makeProxy } from "./proxy.ts";
import { render } from "./render.ts";
import { transcribe } from "./transcribe.ts";
import { validatePlan } from "./validate.ts";
import { verify } from "./verify.ts";

export const mediaEngine: MediaEngine = {
  detectHardware, probe, makeProxy, makeContactSheet, transcribe, validatePlan, render, verify, enhancePhoto,
};

export { detectHardware, probe, makeProxy, makeContactSheet, transcribe, validatePlan, render, verify, enhancePhoto };
export { EnginePlanError } from "./validate.ts";
