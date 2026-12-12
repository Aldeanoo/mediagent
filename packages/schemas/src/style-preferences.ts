import type { EditingPreferences, StyleRule } from "./business.ts";
import type { QaReport } from "./content.ts";
import { EditPlan } from "./edit-plan.ts";
import { StyleProfile, type RenderStyle, type StyleReference, type StyleVisualAnalysis } from "./style-reference.ts";

function distribution<T extends string>(values: readonly T[]): Partial<Record<T, number>> {
  const proportions: Partial<Record<T, number>> = {};
  for (const value of values) proportions[value] = (proportions[value] ?? 0) + 1 / values.length;
  for (const value of values) proportions[value] = Math.min(1, Math.round(proportions[value]! * 1000) / 1000);
  return proportions;
}

export function deriveStyleProfile(reference: StyleReference, visual: StyleVisualAnalysis, name = "Estilo de referencia"): StyleProfile {
  const { metrics } = reference;
  const stats = metrics?.shotStats;
  const bpm = metrics?.audio?.bpm;
  const sizeMatch = visual.subtitleStyle.size?.match(/^(\d+)\s*px$/i);
  const size = sizeMatch ? Number(sizeMatch[1]) : 0;
  const highlight = visual.subtitleStyle.highlight;
  const textColor = visual.subtitleStyle.color;
  const weight = visual.subtitleStyle.weight?.toLowerCase();
  const color = metrics?.color;
  const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
  return StyleProfile.parse({
    name,
    cutRhythm: { targetShotSec: [Math.max(.05, stats?.p10ShotSec ?? 1), Math.max(.05, stats?.p90ShotSec ?? 3)], cutsPerMin: stats?.cutsPerMin },
    hook: { seconds: Math.max(.1, Math.min(3, metrics?.hook?.firstCutSec ?? 3)), technique: visual.structure.hook },
    structure: [
      { name: "Gancho", startSec: 0, guidance: visual.structure.hook },
      { name: "Desarrollo", guidance: visual.structure.development },
      ...visual.structure.beats.map(({ atSec, description }) => ({ name: "Hito", startSec: atSec, guidance: description })),
      { name: "Cierre", endSec: metrics?.probe.durationSec || undefined, guidance: visual.structure.closing },
    ],
    color: { ...color, preset: (color?.warmth ?? 0) > .045 ? "warm-natural" : "natural", notes: visual.colorGrade,
      grade: color && {
        brightness: clamp(((color.brightness ?? .5) - .5) * .2, .08),
        contrast: clamp(((color.contrast ?? .5) - .5) * .4, .18),
        saturation: clamp(((color.saturation ?? .16) - .16) * 1.5, .24),
        warmth: clamp(Math.min(0, color.warmth ?? 0) * .25, .10),
      } },
    subtitles: { style: visual.subtitleStyle.style,
      position: visual.subtitleStyle.position ?? "bottom", case: visual.subtitleStyle.case,
      highlightColor: highlight && /^#[a-f0-9]{6}$/i.test(highlight) ? highlight : undefined,
      fontHint: visual.subtitleStyle.fontLook?.slice(0, 100),
      textColor: textColor && /^#[a-f0-9]{6}$/i.test(textColor) ? textColor : undefined,
      bold: weight === "bold" || weight === "negrita" ? true : weight === "regular" || weight === "normal" ? false : undefined,
      sizePx: size >= 12 && size <= 200 ? size : undefined },
    framing: visual.framing, cameraMovement: visual.cameraMovement,
    motionMix: metrics && distribution(metrics.shots.flatMap(({ motion }) => motion ?? [])),
    transitionMix: metrics && distribution(metrics.shots.slice(1).map(({ transition }) => transition)),
    textCues: visual.onScreenText.map(({ atSec, position, role }) => ({ atSec, position, role })),
    music: { mood: visual.music, bpmRange: bpm ? [Math.max(1, bpm - 3), bpm + 3] : undefined, cutOnBeat: (metrics?.audio?.cutOnBeatRatio ?? 0) >= .5 },
    transitions: visual.transitions, effects: visual.effects,
    onScreenText: visual.onScreenText.map(({ position, role }) => role + " · " + position).filter((value, index, list) => list.indexOf(value) === index),
    notes: [...visual.doList, ...visual.dontList.map((item) => ("Evitar " + item).slice(0, 1000))],
  });
}

export function referenceRenderStyle(reference: StyleReference): RenderStyle | undefined {
  if (reference.status !== "ready" || !reference.profile) return;
  return { styleReferenceId: reference.id, applied: [], profile: reference.profile, userBrief: reference.userBrief,
    referenceDurationSec: reference.metrics?.probe.durationSec,
    referenceBeatTimesSec: reference.metrics?.audio?.beatTimesSec.slice(0, 1200) };
}

/** Free-text rules are interpreted by the planner. Explicit rule checks win for machine-mapped fields. */
export function styleEditing(editing: EditingPreferences, style: RenderStyle | undefined, rules: readonly StyleRule[]): EditingPreferences {
  const profile = style?.profile;
  if (!profile) return editing;
  const rule = (name: string) => rules.filter((item) => item.active && ["all", "video"].includes(item.scope) && item.check?.check === name)
    .at(-1)?.check?.value;
  const position = rule("subtitle_position");
  const subtitleStyle = rule("subtitle_style");
  const color = rule("color_profile");
  const hook = rule("hook_seconds");
  const shots = rule("shot_change_seconds");
  const highlight = rule("subtitle_highlight_color");
  const font = rule("subtitle_font");
  const size = rule("subtitle_size");
  const textCase = rule("subtitle_case") ?? profile.subtitles.case;
  const ruleMusic = rule("music_mood");
  const chosenStyle = subtitleStyle === "none" || subtitleStyle === "static" || subtitleStyle === "karaoke" ? subtitleStyle : profile.subtitles.style;
  return {
    ...editing,
    hookSeconds: typeof hook === "number" && hook > 0 ? hook : profile.hook.seconds,
    shotChangeSeconds: Array.isArray(shots) && shots.length === 2 && shots.every((n) => typeof n === "number" && n > 0) && shots[0] <= shots[1]
      ? [shots[0], shots[1]] : profile.cutRhythm.targetShotSec,
    colorProfile: color === "natural" || color === "warm-natural" || color === "none" ? color : profile.color.preset,
    subtitles: {
      ...editing.subtitles,
      enabled: chosenStyle !== "none",
      position: position === "top" || position === "middle" || position === "bottom" ? position : profile.subtitles.position,
      style: chosenStyle,
      font: typeof font === "string" ? font : profile.subtitles.fontHint ?? editing.subtitles.font,
      activeWordColor: typeof highlight === "string" && /^#[a-f0-9]{6}$/i.test(highlight) ? highlight : profile.subtitles.highlightColor ?? editing.subtitles.activeWordColor,
      sizePx: typeof size === "number" && Number.isInteger(size) && size >= 12 && size <= 200 ? size : profile.subtitles.sizePx ?? editing.subtitles.sizePx,
      textCase: textCase === "upper" || textCase === "lower" || textCase === "sentence" ? textCase : editing.subtitles.textCase,
    },
    music: { ...editing.music, mood: typeof ruleMusic === "string" ? ruleMusic : profile.music.mood ?? editing.music.mood },
  };
}

/** Where prose rules govern a field, keep the agent's explicitly planned value. */
export function renderStylePlan(plan: EditPlan, editing: EditingPreferences, style: RenderStyle | undefined, rules: readonly StyleRule[]): EditPlan {
  if (!style?.profile) return plan;
  const machine = (key: string) => rules.some((rule) => rule.active && ["all", "video"].includes(rule.scope) && rule.check?.check === key);
  const editorialRules = rules.some((rule) => rule.active && ["all", "video"].includes(rule.scope) && !rule.check);
  const { subtitles } = editing;
  const subtitleStyle = !editorialRules || machine("subtitle_style");
  const subtitlePosition = !editorialRules || machine("subtitle_position");
  const color = !editorialRules || machine("color_profile");
  const hasGrade = color && !machine("color_profile");
  const applied = [...(subtitleStyle ? ["subtitle_style"] : []),
    ...(subtitlePosition ? ["subtitle_position"] : []), ...(color ? ["color"] : [])];
  return EditPlan.parse({ ...plan, style: { ...style, applied: [...new Set([...(plan.style?.applied ?? []), ...applied])].slice(0, 24) },
    colorProfile: color ? editing.colorProfile : plan.colorProfile,
    styleGrade: hasGrade ? style.profile.color.grade : undefined,
    subtitles: { ...plan.subtitles,
      enabled: subtitleStyle ? subtitles.enabled : plan.subtitles.enabled,
      style: subtitleStyle && subtitles.style !== "none" ? subtitles.style : plan.subtitles.style,
      position: subtitlePosition ? subtitles.position : plan.subtitles.position,
      font: !editorialRules || machine("subtitle_font") ? subtitles.font?.slice(0, 100) : plan.subtitles.font,
      sizePx: !editorialRules || machine("subtitle_size") ? subtitles.sizePx : plan.subtitles.sizePx,
      textCase: !editorialRules || machine("subtitle_case") ? subtitles.textCase : plan.subtitles.textCase,
      textColor: !editorialRules ? style.profile.subtitles.textColor : plan.subtitles.textColor,
      bold: !editorialRules ? style.profile.subtitles.bold : plan.subtitles.bold,
      activeWordColor: !editorialRules || machine("subtitle_highlight_color") ? subtitles.activeWordColor : plan.subtitles.activeWordColor },
  });
}

/** A finished upload has no edit plan to compare against the piece's style. */
export function uploadedStyleQa(qa: QaReport | undefined, selection: { styleId?: string; styleReferenceId?: string }): QaReport | undefined {
  if (!qa || (!selection.styleId && !selection.styleReferenceId)) return qa;
  return { ...qa, checks: [...qa.checks, {
    name: "style_upload_unchecked", passed: false, severity: "warning",
    detail: "No se puede comprobar la conformidad con el estilo de la pieza porque la versión subida no tiene un plan de edición.",
  }] };
}
