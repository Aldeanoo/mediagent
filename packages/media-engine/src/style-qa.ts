import type { EditPlan, QaReport, ReferenceMetrics } from "@mos/schemas";
import { contentFrames } from "./timeline.ts";

const styleLabel = { karaoke: "karaoke", static: "estáticos", none: "desactivados" };
const positionLabel = { top: "arriba", middle: "al centro", bottom: "abajo" };
const number = (value: number) => value.toLocaleString("es", { maximumFractionDigits: 2 });

export function styleChecks(plan: EditPlan, measured: ReferenceMetrics): QaReport["checks"] {
  const style = plan.style;
  const profile = style?.profile;
  if (!profile) return [];
  const checks: QaReport["checks"] = [];
  const add = (name: string, passed: boolean, detail: string) => checks.push({ name: "style_" + name, passed, detail, severity: "warning" });
  const stats = measured.shotStats;
  if (stats) {
    const [min, max] = profile.cutRhythm.targetShotSec;
    const conforming = measured.shots.filter(({ durationSec }) => durationSec >= min - .08 && durationSec <= max + .08).length;
    const rhythm = stats.count === 1 ? "El detector ve un solo plano de " + number(stats.meanShotSec) + " s."
      : "El reel corta cada " + number(stats.meanShotSec) + " s de media (mediana " + number(stats.medianShotSec) +
        " s, p10/p90 " + number(stats.p10ShotSec) + "/" + number(stats.p90ShotSec) + " s).";
    add("shot_lengths", stats.medianShotSec >= min - .08 && stats.medianShotSec <= max + .08 && conforming / Math.max(1, stats.count) >= .65,
      "La referencia propone planos de " + number(min) + " a " + number(max) + " s. " + rhythm +
      " " + conforming + " de " + stats.count + " planos están en el rango.");
  }
  const hook = Math.min(measured.hook?.firstCutSec ?? Infinity, measured.hook?.peakSec || Infinity,
    ...plan.overlays.filter(({ start }) => start <= 3).map(({ start }) => start));
  add("hook", hook <= profile.hook.seconds + .08,
    (Number.isFinite(hook) ? "Primer corte, pico o rótulo a " + number(hook) + " s." : "Sin corte, pico o rótulo inicial medible.") +
    " Objetivo del gancho " + number(profile.hook.seconds) + " s.");
  const subtitles = plan.subtitles;
  add("subtitles", profile.subtitles.style === "none" ? !subtitles.enabled
    : subtitles.enabled && subtitles.style === profile.subtitles.style && subtitles.position === profile.subtitles.position,
  "Subtítulos esperados " + (profile.subtitles.style === "none" ? styleLabel.none
    : styleLabel[profile.subtitles.style] + " " + positionLabel[profile.subtitles.position]) + ". En el plan " +
    (subtitles.enabled ? styleLabel[subtitles.style] + " " + positionLabel[subtitles.position] : styleLabel.none) + ".");
  const bpmRange = profile.music.bpmRange;
  const bpm = measured.audio?.bpm;
  if (bpmRange && bpm !== undefined) add("tempo", bpm >= bpmRange[0] && bpm <= bpmRange[1],
    "Pulso del reel de " + number(bpm) + " BPM frente al objetivo de " + number(bpmRange[0]) + " a " + number(bpmRange[1]) + " BPM.");
  if (profile.music.cutOnBeat) {
    const ratio = measured.audio?.cutOnBeatRatio;
    add("beat", ratio !== undefined && ratio >= .65, ratio === undefined
      ? "No se encontró un pulso estable para comparar los cortes con la tolerancia de 80 ms."
      : number(ratio * 100) + " % de cortes a ±80 ms de un pulso. Objetivo 65 %.");
  }
  for (const [field, label, tolerance] of [
    ["brightness", "brillo", .12], ["contrast", "contraste", .15],
    ["saturation", "saturación", .10], ["warmth", "calidez", .12],
  ] as const) {
    const expected = profile.color[field];
    const actual = measured.color?.[field];
    if (expected !== undefined && actual !== undefined) add("color_" + field, Math.abs(actual - expected) <= tolerance,
      "Diferencia de " + label + " " + number(actual - expected) + " (reel " + number(actual) + ", objetivo " + number(expected) + ").");
  }
  const length = contentFrames(plan) / plan.fps;
  const expectedLength = style.referenceDurationSec ?? Math.max(...profile.structure.map(({ endSec, startSec }) => endSec ?? startSec ?? 0), 0);
  if (expectedLength) add("duration", Math.abs(length - expectedLength) <= Math.max(2, expectedLength * .25),
    "Montaje de " + number(length) + " s frente a " + number(expectedLength) + " s de referencia o hitos.");
  if (profile.motionMix && Object.keys(profile.motionMix).length && measured.shots.length) {
    const moving = measured.shots.filter(({ motion }) => motion && motion !== "static").length;
    const target = 1 - (profile.motionMix.static ?? 0);
    add("motion", Math.abs(moving / measured.shots.length - target) <= .35,
      "Movimiento en " + moving + " de " + measured.shots.length + " planos. La referencia tiene " + number(target * 100) + " % de planos en movimiento.");
  }
  if (profile.transitionMix && Object.keys(profile.transitionMix).length && measured.shots.length) {
    const transitions = measured.shots.slice(1);
    const cuts = transitions.filter(({ transition }) => transition === "cut").length;
    const target = profile.transitionMix.cut ?? 0;
    add("transitions", transitions.length > 0 && Math.abs(cuts / transitions.length - target) <= .35,
      transitions.length ? cuts + " de " + transitions.length + " transiciones son cortes secos. En la referencia son " + number(target * 100) + " %."
        : "El detector ve un solo plano en el reel. La referencia sí contiene transiciones.");
  }
  if (profile.textCues?.length) {
    const matching = profile.textCues.filter(({ atSec, position }) =>
      plan.overlays.some(({ start, end, position: placed }) => placed === position && start <= atSec + .4 && end >= atSec - .4)).length;
    add("text_cues", matching === profile.textCues.length,
      matching + " de " + profile.textCues.length + " hitos de texto tienen un rótulo en la misma zona cerca del segundo esperado.");
  }
  if (profile.structure.length) {
    const outside = profile.structure.filter(({ startSec, endSec }) =>
      (startSec !== undefined && startSec >= length) || (endSec !== undefined && endSec > length + .08)).length;
    add("structure", outside === 0, (profile.structure.length - outside) + " de " + profile.structure.length +
      " bloques o hitos caben en " + number(length) + " s. Revisa visualmente gancho, desarrollo y cierre.");
  }
  return checks;
}
