import { expect, test } from "vitest";
import { EditPlan, ReferenceMetrics, newId } from "@mos/schemas";
import { styleChecks } from "../src/style-qa.ts";

test("style mismatches report measured numbers as warnings", () => {
  const plan = EditPlan.parse({ title: "Reel", clips: [{ assetId: newId("asset"), start: 0, end: 4 }],
    style: { styleReferenceId: newId("styleReference"), applied: [], referenceDurationSec: 8,
      profile: { name: "Rápido", cutRhythm: { targetShotSec: [1, 1.4] }, hook: { seconds: 1, technique: "Abrir con texto" },
        color: { preset: "natural", warmth: .25 }, subtitles: { style: "static", position: "top" },
        music: { cutOnBeat: true }, structure: [{ name: "Cierre", startSec: 7, guidance: "Resultado" }] } } });
  const metrics = ReferenceMetrics.parse({ schemaVersion: 1, shots: [
    { startSec: 0, endSec: 4, durationSec: 4, transition: "unknown" },
  ], shotStats: { count: 1, cutsPerMin: 0, meanShotSec: 4, medianShotSec: 4, p10ShotSec: 4, p90ShotSec: 4 },
    color: { warmth: 0 }, audio: { cutOnBeatRatio: .25 }, hook: { peakSec: 2 } });
  const checks = styleChecks(plan, metrics);
  expect(checks).toHaveLength(7);
  expect(checks.every(({ severity, passed }) => severity === "warning" && !passed)).toBe(true);
  expect(checks.find(({ name }) => name === "style_shot_lengths")?.detail).toContain("1 a 1,4 s");
  expect(checks.find(({ name }) => name === "style_shot_lengths")?.detail).toContain("un solo plano de 4 s");
  expect(checks.find(({ name }) => name === "style_beat")?.detail).toContain("25 %");
  expect(styleChecks({ ...plan, style: undefined }, metrics)).toEqual([]);
});
