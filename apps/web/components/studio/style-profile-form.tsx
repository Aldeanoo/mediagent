"use client";

import * as React from "react";
import { AlertCircle, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { StyleProfile } from "@mos/schemas";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  COLOR_PRESET_LABELS,
  formatDecimal,
  MOTION_LABELS,
  POSITION_LABELS,
  SUBTITLE_STYLE_LABELS,
  TEXT_ROLE_LABELS,
  TRANSITION_LABELS,
} from "@/lib/style-reference-helpers";

const MOTION_KEYS = ["static", "handheld", "pan_tilt", "zoom_ish", "fast_action"] as const;
const TRANSITION_KEYS = ["cut", "dissolve", "fade", "whip", "unknown"] as const;
const POSITION_KEYS = ["top", "middle", "bottom"] as const;
const ROLE_KEYS = ["title", "caption", "cta", "label"] as const;

type MotionKey = (typeof MOTION_KEYS)[number];
type TransitionKey = (typeof TRANSITION_KEYS)[number];

interface DraftStructureBlock {
  name: string;
  startSec: string;
  endSec: string;
  guidance: string;
}

interface DraftTextCue {
  atSec: string;
  role: (typeof ROLE_KEYS)[number];
  position: (typeof POSITION_KEYS)[number];
}

function linesToArray(text: string, max: number): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, max);
}

function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim().replace(",", ".");
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function buildMixDraft<K extends string>(
  keys: readonly K[],
  record?: Partial<Record<K, number>>
): Record<K, string> {
  const out = {} as Record<K, string>;
  for (const key of keys) {
    const val = record?.[key];
    out[key] = val !== undefined ? String(Math.round(val * 100)) : "";
  }
  return out;
}

function parseMixDraft<K extends string>(
  keys: readonly K[],
  draft: Record<K, string>
): Partial<Record<K, number>> | undefined {
  const result: Partial<Record<K, number>> = {};
  let hasAny = false;
  for (const key of keys) {
    const num = parseOptionalNumber(draft[key]);
    if (num !== undefined && num >= 0) {
      result[key] = Math.round(clamp(num, 0, 100) * 10) / 1000;
      hasAny = true;
    }
  }
  return hasAny ? result : undefined;
}

export interface StyleProfileFormProps {
  profile: StyleProfile;
  busy?: boolean;
  error?: string | null;
  submitLabel?: string;
  onSave: (profile: StyleProfile) => Promise<void> | void;
}

export function StyleProfileForm({
  profile,
  busy = false,
  error,
  submitLabel = "Guardar perfil de estilo",
  onSave,
}: StyleProfileFormProps) {
  const idPrefix = React.useId();

  const [name, setName] = React.useState(profile.name);
  const [minShot, setMinShot] = React.useState(String(profile.cutRhythm.targetShotSec[0]));
  const [maxShot, setMaxShot] = React.useState(String(profile.cutRhythm.targetShotSec[1]));
  const [cutsPerMin, setCutsPerMin] = React.useState(
    profile.cutRhythm.cutsPerMin !== undefined ? String(profile.cutRhythm.cutsPerMin) : ""
  );

  const [hookSeconds, setHookSeconds] = React.useState(String(profile.hook.seconds));
  const [hookTechnique, setHookTechnique] = React.useState(profile.hook.technique);

  const [structure, setStructure] = React.useState<DraftStructureBlock[]>(() =>
    profile.structure.map((block) => ({
      name: block.name,
      startSec: block.startSec !== undefined ? String(block.startSec) : "",
      endSec: block.endSec !== undefined ? String(block.endSec) : "",
      guidance: block.guidance,
    }))
  );

  const [colorPreset, setColorPreset] = React.useState<StyleProfile["color"]["preset"]>(
    profile.color.preset
  );
  const [brightness, setBrightness] = React.useState(profile.color.brightness ?? 0.5);
  const [contrast, setContrast] = React.useState(profile.color.contrast ?? 0.5);
  const [saturation, setSaturation] = React.useState(profile.color.saturation ?? 0.45);
  const [warmth, setWarmth] = React.useState(profile.color.warmth ?? 0);
  const [gradeBrightness, setGradeBrightness] = React.useState(profile.color.grade?.brightness ?? 0);
  const [gradeContrast, setGradeContrast] = React.useState(profile.color.grade?.contrast ?? 0);
  const [gradeSaturation, setGradeSaturation] = React.useState(profile.color.grade?.saturation ?? 0);
  const [gradeWarmth, setGradeWarmth] = React.useState(profile.color.grade?.warmth ?? 0);
  const [colorNotes, setColorNotes] = React.useState(profile.color.notes ?? "");

  const [subStyle, setSubStyle] = React.useState<StyleProfile["subtitles"]["style"]>(
    profile.subtitles.style
  );
  const [subPosition, setSubPosition] = React.useState<StyleProfile["subtitles"]["position"]>(
    profile.subtitles.position
  );
  const [subCase, setSubCase] = React.useState<string>(profile.subtitles.case ?? "none");
  const [subFontHint, setSubFontHint] = React.useState(profile.subtitles.fontHint ?? "");
  const [subTextColor, setSubTextColor] = React.useState(profile.subtitles.textColor ?? "#FFFFFF");
  const [subHighlightColor, setSubHighlightColor] = React.useState(
    profile.subtitles.highlightColor ?? "#E53935"
  );
  const [subBold, setSubBold] = React.useState(Boolean(profile.subtitles.bold));
  const [subSizePx, setSubSizePx] = React.useState(
    profile.subtitles.sizePx !== undefined ? String(profile.subtitles.sizePx) : ""
  );

  const [framing, setFraming] = React.useState(profile.framing ?? "");
  const [cameraMovement, setCameraMovement] = React.useState(profile.cameraMovement ?? "");
  const [motionMix, setMotionMix] = React.useState<Record<MotionKey, string>>(() =>
    buildMixDraft(MOTION_KEYS, profile.motionMix)
  );
  const [transitionMix, setTransitionMix] = React.useState<Record<TransitionKey, string>>(() =>
    buildMixDraft(TRANSITION_KEYS, profile.transitionMix)
  );

  const [musicMood, setMusicMood] = React.useState(profile.music.mood ?? "");
  const [bpmMin, setBpmMin] = React.useState(
    profile.music.bpmRange ? String(profile.music.bpmRange[0]) : ""
  );
  const [bpmMax, setBpmMax] = React.useState(
    profile.music.bpmRange ? String(profile.music.bpmRange[1]) : ""
  );
  const [cutOnBeat, setCutOnBeat] = React.useState(Boolean(profile.music.cutOnBeat));

  const [transitionsText, setTransitionsText] = React.useState(profile.transitions.join("\n"));
  const [effectsText, setEffectsText] = React.useState(profile.effects.join("\n"));
  const [onScreenText, setOnScreenText] = React.useState(profile.onScreenText.join("\n"));
  const [notesText, setNotesText] = React.useState(profile.notes.join("\n"));
  const [textCues, setTextCues] = React.useState<DraftTextCue[]>(() =>
    (profile.textCues ?? []).map((cue) => ({
      atSec: String(cue.atSec),
      role: cue.role,
      position: cue.position,
    }))
  );

  const [validationError, setValidationError] = React.useState<string | null>(null);

  const resetToInitial = React.useCallback(() => {
    setName(profile.name);
    setMinShot(String(profile.cutRhythm.targetShotSec[0]));
    setMaxShot(String(profile.cutRhythm.targetShotSec[1]));
    setCutsPerMin(
      profile.cutRhythm.cutsPerMin !== undefined ? String(profile.cutRhythm.cutsPerMin) : ""
    );
    setHookSeconds(String(profile.hook.seconds));
    setHookTechnique(profile.hook.technique);
    setStructure(
      profile.structure.map((block) => ({
        name: block.name,
        startSec: block.startSec !== undefined ? String(block.startSec) : "",
        endSec: block.endSec !== undefined ? String(block.endSec) : "",
        guidance: block.guidance,
      }))
    );
    setColorPreset(profile.color.preset);
    setBrightness(profile.color.brightness ?? 0.5);
    setContrast(profile.color.contrast ?? 0.5);
    setSaturation(profile.color.saturation ?? 0.45);
    setWarmth(profile.color.warmth ?? 0);
    setGradeBrightness(profile.color.grade?.brightness ?? 0);
    setGradeContrast(profile.color.grade?.contrast ?? 0);
    setGradeSaturation(profile.color.grade?.saturation ?? 0);
    setGradeWarmth(profile.color.grade?.warmth ?? 0);
    setColorNotes(profile.color.notes ?? "");
    setSubStyle(profile.subtitles.style);
    setSubPosition(profile.subtitles.position);
    setSubCase(profile.subtitles.case ?? "none");
    setSubFontHint(profile.subtitles.fontHint ?? "");
    setSubTextColor(profile.subtitles.textColor ?? "#FFFFFF");
    setSubHighlightColor(profile.subtitles.highlightColor ?? "#E53935");
    setSubBold(Boolean(profile.subtitles.bold));
    setSubSizePx(profile.subtitles.sizePx !== undefined ? String(profile.subtitles.sizePx) : "");
    setFraming(profile.framing ?? "");
    setCameraMovement(profile.cameraMovement ?? "");
    setMotionMix(buildMixDraft(MOTION_KEYS, profile.motionMix));
    setTransitionMix(buildMixDraft(TRANSITION_KEYS, profile.transitionMix));
    setMusicMood(profile.music.mood ?? "");
    setBpmMin(profile.music.bpmRange ? String(profile.music.bpmRange[0]) : "");
    setBpmMax(profile.music.bpmRange ? String(profile.music.bpmRange[1]) : "");
    setCutOnBeat(Boolean(profile.music.cutOnBeat));
    setTransitionsText(profile.transitions.join("\n"));
    setEffectsText(profile.effects.join("\n"));
    setOnScreenText(profile.onScreenText.join("\n"));
    setNotesText(profile.notes.join("\n"));
    setTextCues(
      (profile.textCues ?? []).map((cue) => ({
        atSec: String(cue.atSec),
        role: cue.role,
        position: cue.position,
      }))
    );
    setValidationError(null);
  }, [profile]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setValidationError(null);

    const parsedMinShot = parseOptionalNumber(minShot);
    const parsedMaxShot = parseOptionalNumber(maxShot);
    if (!parsedMinShot || !parsedMaxShot || parsedMinShot <= 0 || parsedMaxShot < parsedMinShot) {
      setValidationError(
        "El rango de duración de plano debe tener valores positivos con mínimo menor o igual que el máximo."
      );
      return;
    }

    const parsedHook = parseOptionalNumber(hookSeconds);
    if (!parsedHook || parsedHook <= 0) {
      setValidationError("La duración del gancho debe ser mayor que 0 segundos.");
      return;
    }

    const parsedBpmMin = parseOptionalNumber(bpmMin);
    const parsedBpmMax = parseOptionalNumber(bpmMax);
    let bpmRange: [number, number] | undefined;
    if (parsedBpmMin !== undefined || parsedBpmMax !== undefined) {
      if (!parsedBpmMin || !parsedBpmMax || parsedBpmMin <= 0 || parsedBpmMax < parsedBpmMin) {
        setValidationError(
          "El rango de BPM requiere mínimo y máximo positivos (mínimo menor o igual que máximo)."
        );
        return;
      }
      bpmRange = [parsedBpmMin, parsedBpmMax];
    }

    const parsedSize = parseOptionalNumber(subSizePx);
    if (parsedSize !== undefined && (!Number.isInteger(parsedSize) || parsedSize < 12 || parsedSize > 200)) {
      setValidationError("El tamaño de subtítulos debe ser un entero entre 12 y 200 px.");
      return;
    }

    const hexRegex = /^#[0-9a-f]{6}$/i;
    if (subTextColor.trim() && !hexRegex.test(subTextColor.trim())) {
      setValidationError("El color de texto de subtítulos debe tener formato hexadecimal #RRGGBB.");
      return;
    }
    if (subHighlightColor.trim() && !hexRegex.test(subHighlightColor.trim())) {
      setValidationError("El color de realce de subtítulos debe tener formato hexadecimal #RRGGBB.");
      return;
    }

    const parsedStructure = [];
    for (const block of structure) {
      if (!block.name.trim() && !block.guidance.trim()) continue;
      if (!block.name.trim() || !block.guidance.trim()) {
        setValidationError("Cada bloque de estructura debe incluir nombre e indicación.");
        return;
      }
      const startSec = parseOptionalNumber(block.startSec);
      const endSec = parseOptionalNumber(block.endSec);
      parsedStructure.push({
        name: block.name.trim(),
        ...(startSec !== undefined && startSec >= 0 ? { startSec } : {}),
        ...(endSec !== undefined && endSec > 0 ? { endSec } : {}),
        guidance: block.guidance.trim(),
      });
    }

    const parsedCues = [];
    for (const cue of textCues) {
      const atSec = parseOptionalNumber(cue.atSec);
      if (atSec === undefined || atSec < 0) {
        setValidationError("Cada rótulo programado necesita un segundo válido (≥ 0).");
        return;
      }
      parsedCues.push({ atSec, role: cue.role, position: cue.position });
    }

    const candidate = {
      name: name.trim(),
      cutRhythm: {
        targetShotSec: [parsedMinShot, parsedMaxShot] as [number, number],
        ...(parseOptionalNumber(cutsPerMin) !== undefined
          ? { cutsPerMin: Math.max(0, parseOptionalNumber(cutsPerMin)!) }
          : {}),
      },
      hook: {
        seconds: parsedHook,
        technique: hookTechnique.trim(),
      },
      structure: parsedStructure,
      color: {
        preset: colorPreset,
        brightness: Math.round(brightness * 100) / 100,
        contrast: Math.round(contrast * 100) / 100,
        saturation: Math.round(saturation * 100) / 100,
        warmth: Math.round(warmth * 100) / 100,
        grade: {
          brightness: Math.round(gradeBrightness * 100) / 100,
          contrast: Math.round(gradeContrast * 100) / 100,
          saturation: Math.round(gradeSaturation * 100) / 100,
          warmth: Math.round(gradeWarmth * 100) / 100,
        },
        ...(colorNotes.trim() ? { notes: colorNotes.trim() } : {}),
      },
      subtitles: {
        style: subStyle,
        position: subPosition,
        ...(subCase !== "none" ? { case: subCase } : {}),
        ...(subFontHint.trim() ? { fontHint: subFontHint.trim() } : {}),
        ...(subTextColor.trim() ? { textColor: subTextColor.trim().toUpperCase() } : {}),
        ...(subHighlightColor.trim() ? { highlightColor: subHighlightColor.trim().toUpperCase() } : {}),
        bold: subBold,
        ...(parsedSize !== undefined ? { sizePx: parsedSize } : {}),
      },
      ...(framing.trim() ? { framing: framing.trim() } : {}),
      ...(cameraMovement.trim() ? { cameraMovement: cameraMovement.trim() } : {}),
      ...(parseMixDraft(MOTION_KEYS, motionMix)
        ? { motionMix: parseMixDraft(MOTION_KEYS, motionMix) }
        : {}),
      ...(parseMixDraft(TRANSITION_KEYS, transitionMix)
        ? { transitionMix: parseMixDraft(TRANSITION_KEYS, transitionMix) }
        : {}),
      music: {
        ...(musicMood.trim() ? { mood: musicMood.trim() } : {}),
        ...(bpmRange ? { bpmRange } : {}),
        cutOnBeat,
      },
      transitions: linesToArray(transitionsText, 40),
      effects: linesToArray(effectsText, 40),
      onScreenText: linesToArray(onScreenText, 40),
      ...(parsedCues.length ? { textCues: parsedCues } : {}),
      notes: linesToArray(notesText, 80),
    };

    const parsed = StyleProfile.safeParse(candidate);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setValidationError(
        issue
          ? `Revisa el campo «${issue.path.join(".") || "perfil"}»: ${issue.message}`
          : "Revisa los campos del perfil antes de guardar."
      );
      return;
    }

    await onSave(parsed.data);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      {validationError || error ? (
        <Alert variant="destructive" className="border-destructive/30 bg-destructive-soft py-2.5">
          <AlertCircle aria-hidden="true" />
          <AlertDescription className="text-xs text-destructive">
            {validationError ?? error}
          </AlertDescription>
        </Alert>
      ) : null}

      {/* 1. Identity, Rhythm & Hook */}
      <Card className="py-4 gap-3">
        <CardHeader className="px-4">
          <CardTitle as="h3" className="font-sans text-sm font-semibold">
            Identidad, ritmo de cortes y gancho
          </CardTitle>
          <CardDescription className="text-xs">
            Define la cadencia de planos y los primeros segundos de apertura.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 flex flex-col gap-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor={`${idPrefix}-name`} className="text-xs">
                Nombre del perfil
              </Label>
              <Input
                id={`${idPrefix}-name`}
                name="profileName"
                maxLength={120}
                value={name}
                disabled={busy}
                onChange={(event) => setName(event.target.value)}
                className="h-9"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-min-shot`} className="text-xs">
                Duración mínima por plano (s)
              </Label>
              <Input
                id={`${idPrefix}-min-shot`}
                name="minShotSec"
                type="number"
                step="0.1"
                min="0.1"
                max="30"
                value={minShot}
                disabled={busy}
                onChange={(event) => setMinShot(event.target.value)}
                className="h-9 font-mono tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-max-shot`} className="text-xs">
                Duración máxima por plano (s)
              </Label>
              <Input
                id={`${idPrefix}-max-shot`}
                name="maxShotSec"
                type="number"
                step="0.1"
                min="0.1"
                max="60"
                value={maxShot}
                disabled={busy}
                onChange={(event) => setMaxShot(event.target.value)}
                className="h-9 font-mono tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-cuts-min`} className="text-xs">
                Cortes por minuto (opcional)
              </Label>
              <Input
                id={`${idPrefix}-cuts-min`}
                name="cutsPerMin"
                type="number"
                step="0.5"
                min="0"
                max="180"
                value={cutsPerMin}
                disabled={busy}
                onChange={(event) => setCutsPerMin(event.target.value)}
                className="h-9 font-mono tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-hook-sec`} className="text-xs">
                Duración del gancho (s)
              </Label>
              <Input
                id={`${idPrefix}-hook-sec`}
                name="hookSeconds"
                type="number"
                step="0.1"
                min="0.1"
                max="15"
                value={hookSeconds}
                disabled={busy}
                onChange={(event) => setHookSeconds(event.target.value)}
                className="h-9 font-mono tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor={`${idPrefix}-hook-tech`} className="text-xs">
                Técnica de gancho
              </Label>
              <Textarea
                id={`${idPrefix}-hook-tech`}
                name="hookTechnique"
                rows={2}
                maxLength={1000}
                value={hookTechnique}
                disabled={busy}
                onChange={(event) => setHookTechnique(event.target.value)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Color & Grading */}
      <Card className="py-4 gap-3">
        <CardHeader className="px-4">
          <CardTitle as="h3" className="font-sans text-sm font-semibold">
            Color y etalonaje
          </CardTitle>
          <CardDescription className="text-xs">
            Perfil base, objetivos medidos y compensaciones de etalonaje (−0,25 a +0,25).
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5 max-w-xs">
            <Label htmlFor={`${idPrefix}-color-preset`} className="text-xs">
              Perfil de color
            </Label>
            <Select
              value={colorPreset}
              onValueChange={(value) => setColorPreset(value as StyleProfile["color"]["preset"])}
              disabled={busy}
            >
              <SelectTrigger id={`${idPrefix}-color-preset`} className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(["natural", "warm-natural", "none"] as const).map((preset) => (
                  <SelectItem key={preset} value={preset}>
                    {COLOR_PRESET_LABELS[preset]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                { id: "brightness", label: "Objetivo brillo", value: brightness, set: setBrightness, min: 0, max: 1, step: 0.01 },
                { id: "contrast", label: "Objetivo contraste", value: contrast, set: setContrast, min: 0, max: 1, step: 0.01 },
                { id: "saturation", label: "Objetivo saturación", value: saturation, set: setSaturation, min: 0, max: 1, step: 0.01 },
                { id: "warmth", label: "Objetivo calidez", value: warmth, set: setWarmth, min: -1, max: 1, step: 0.02 },
              ] as const
            ).map((item) => (
              <div key={item.id} className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor={`${idPrefix}-col-${item.id}`} className="text-xs">
                    {item.label}
                  </Label>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {formatDecimal(item.value, 2)}
                  </span>
                </div>
                <input
                  id={`${idPrefix}-col-${item.id}`}
                  type="range"
                  min={item.min}
                  max={item.max}
                  step={item.step}
                  value={item.value}
                  disabled={busy}
                  onChange={(event) => item.set(Number(event.target.value))}
                  className="accent-primary h-2 w-full cursor-pointer"
                />
              </div>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 rounded-lg border border-border bg-muted/25 p-3">
            {(
              [
                { id: "g-bright", label: "Ajuste de brillo (etalonaje)", value: gradeBrightness, set: setGradeBrightness },
                { id: "g-cont", label: "Ajuste de contraste (etalonaje)", value: gradeContrast, set: setGradeContrast },
                { id: "g-sat", label: "Ajuste de saturación (etalonaje)", value: gradeSaturation, set: setGradeSaturation },
                { id: "g-warm", label: "Ajuste de calidez (etalonaje)", value: gradeWarmth, set: setGradeWarmth },
              ] as const
            ).map((item) => (
              <div key={item.id} className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor={`${idPrefix}-${item.id}`} className="text-xs text-muted-foreground">
                    {item.label}
                  </Label>
                  <span className="font-mono text-[11px] text-foreground tabular-nums">
                    {item.value > 0 ? `+${formatDecimal(item.value, 2)}` : formatDecimal(item.value, 2)}
                  </span>
                </div>
                <input
                  id={`${idPrefix}-${item.id}`}
                  type="range"
                  min={-0.25}
                  max={0.25}
                  step={0.01}
                  value={item.value}
                  disabled={busy}
                  onChange={(event) => item.set(Number(event.target.value))}
                  className="accent-primary h-2 w-full cursor-pointer"
                />
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-color-notes`} className="text-xs">
              Notas de color
            </Label>
            <Textarea
              id={`${idPrefix}-color-notes`}
              rows={2}
              maxLength={1000}
              value={colorNotes}
              disabled={busy}
              onChange={(event) => setColorNotes(event.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {/* 3. Subtitles */}
      <Card className="py-4 gap-3">
        <CardHeader className="px-4">
          <CardTitle as="h3" className="font-sans text-sm font-semibold">
            Subtítulos
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-sub-style`} className="text-xs">
              Estilo
            </Label>
            <Select
              value={subStyle}
              onValueChange={(value) => setSubStyle(value as StyleProfile["subtitles"]["style"])}
              disabled={busy}
            >
              <SelectTrigger id={`${idPrefix}-sub-style`} className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(["karaoke", "static", "none"] as const).map((item) => (
                  <SelectItem key={item} value={item}>
                    {SUBTITLE_STYLE_LABELS[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-sub-pos`} className="text-xs">
              Posición
            </Label>
            <Select
              value={subPosition}
              onValueChange={(value) =>
                setSubPosition(value as StyleProfile["subtitles"]["position"])
              }
              disabled={busy}
            >
              <SelectTrigger id={`${idPrefix}-sub-pos`} className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {POSITION_KEYS.map((pos) => (
                  <SelectItem key={pos} value={pos}>
                    {POSITION_LABELS[pos]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-sub-case`} className="text-xs">
              Caja tipográfica
            </Label>
            <Select value={subCase} onValueChange={setSubCase} disabled={busy}>
              <SelectTrigger id={`${idPrefix}-sub-case`} className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sin fijar</SelectItem>
                <SelectItem value="sentence">Tipo frase</SelectItem>
                <SelectItem value="upper">MAYÚSCULAS</SelectItem>
                <SelectItem value="lower">minúsculas</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-sub-font`} className="text-xs">
              Tipografía sugerida
            </Label>
            <Input
              id={`${idPrefix}-sub-font`}
              maxLength={100}
              value={subFontHint}
              disabled={busy}
              onChange={(event) => setSubFontHint(event.target.value)}
              placeholder="Ej. Nunito, Montserrat…"
              className="h-9"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-sub-size`} className="text-xs">
              Tamaño (px)
            </Label>
            <Input
              id={`${idPrefix}-sub-size`}
              type="number"
              min="12"
              max="200"
              step="1"
              value={subSizePx}
              disabled={busy}
              onChange={(event) => setSubSizePx(event.target.value)}
              placeholder="44"
              className="h-9 font-mono tabular-nums"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 self-end h-9">
            <Label htmlFor={`${idPrefix}-sub-bold`} className="text-xs cursor-pointer">
              Negrita
            </Label>
            <Switch
              id={`${idPrefix}-sub-bold`}
              checked={subBold}
              disabled={busy}
              onCheckedChange={setSubBold}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-sub-text-color`} className="text-xs">
              Color del texto
            </Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Selector de color de texto de subtítulos"
                value={/^#[0-9a-f]{6}$/i.test(subTextColor) ? subTextColor : "#FFFFFF"}
                disabled={busy}
                onChange={(event) => setSubTextColor(event.target.value.toUpperCase())}
                className="h-9 w-10 shrink-0 cursor-pointer rounded-md border border-input bg-background p-0.5"
              />
              <Input
                id={`${idPrefix}-sub-text-color`}
                value={subTextColor}
                disabled={busy}
                onChange={(event) => setSubTextColor(event.target.value)}
                className="h-9 font-mono text-xs uppercase"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-sub-hi-color`} className="text-xs">
              Color de realce (karaoke)
            </Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Selector de color de realce de subtítulos"
                value={/^#[0-9a-f]{6}$/i.test(subHighlightColor) ? subHighlightColor : "#E53935"}
                disabled={busy}
                onChange={(event) => setSubHighlightColor(event.target.value.toUpperCase())}
                className="h-9 w-10 shrink-0 cursor-pointer rounded-md border border-input bg-background p-0.5"
              />
              <Input
                id={`${idPrefix}-sub-hi-color`}
                value={subHighlightColor}
                disabled={busy}
                onChange={(event) => setSubHighlightColor(event.target.value)}
                className="h-9 font-mono text-xs uppercase"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 4. Framing, Camera & Music */}
      <Card className="py-4 gap-3">
        <CardHeader className="px-4">
          <CardTitle as="h3" className="font-sans text-sm font-semibold">
            Encuadre, cámara y música
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 flex flex-col gap-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-framing`} className="text-xs">
                Encuadre
              </Label>
              <Textarea
                id={`${idPrefix}-framing`}
                rows={2}
                maxLength={1000}
                value={framing}
                disabled={busy}
                onChange={(event) => setFraming(event.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-camera`} className="text-xs">
                Movimiento de cámara
              </Label>
              <Textarea
                id={`${idPrefix}-camera`}
                rows={2}
                maxLength={1000}
                value={cameraMovement}
                disabled={busy}
                onChange={(event) => setCameraMovement(event.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor={`${idPrefix}-music-mood`} className="text-xs">
                Ambiente musical
              </Label>
              <Input
                id={`${idPrefix}-music-mood`}
                maxLength={1000}
                value={musicMood}
                disabled={busy}
                onChange={(event) => setMusicMood(event.target.value)}
                className="h-9"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-bpm-min`} className="text-xs">
                BPM mínimo
              </Label>
              <Input
                id={`${idPrefix}-bpm-min`}
                type="number"
                min="40"
                max="240"
                value={bpmMin}
                disabled={busy}
                onChange={(event) => setBpmMin(event.target.value)}
                className="h-9 font-mono tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-bpm-max`} className="text-xs">
                BPM máximo
              </Label>
              <Input
                id={`${idPrefix}-bpm-max`}
                type="number"
                min="40"
                max="240"
                value={bpmMax}
                disabled={busy}
                onChange={(event) => setBpmMax(event.target.value)}
                className="h-9 font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/25 px-3 py-2.5">
            <div className="flex flex-col gap-0.5">
              <Label htmlFor={`${idPrefix}-cut-beat`} className="text-xs font-medium cursor-pointer">
                Alinear cortes al pulso musical
              </Label>
              <p className="text-[11px] text-muted-foreground">
                Activa el aviso QA de sincronía a ±80 ms respecto al pulso detectado.
              </p>
            </div>
            <Switch
              id={`${idPrefix}-cut-beat`}
              checked={cutOnBeat}
              disabled={busy}
              onCheckedChange={setCutOnBeat}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
              <p className="text-xs font-medium text-foreground">Proporción de movimiento (%)</p>
              <div className="grid grid-cols-2 gap-2">
                {MOTION_KEYS.map((key) => (
                  <div key={key} className="flex flex-col gap-1">
                    <Label htmlFor={`${idPrefix}-motion-${key}`} className="text-[11px] text-muted-foreground">
                      {MOTION_LABELS[key]}
                    </Label>
                    <Input
                      id={`${idPrefix}-motion-${key}`}
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      value={motionMix[key]}
                      disabled={busy}
                      onChange={(event) =>
                        setMotionMix((prev) => ({ ...prev, [key]: event.target.value }))
                      }
                      className="h-8 font-mono text-xs tabular-nums"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
              <p className="text-xs font-medium text-foreground">Proporción de transiciones (%)</p>
              <div className="grid grid-cols-2 gap-2">
                {TRANSITION_KEYS.map((key) => (
                  <div key={key} className="flex flex-col gap-1">
                    <Label htmlFor={`${idPrefix}-trans-${key}`} className="text-[11px] text-muted-foreground">
                      {TRANSITION_LABELS[key]}
                    </Label>
                    <Input
                      id={`${idPrefix}-trans-${key}`}
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      value={transitionMix[key]}
                      disabled={busy}
                      onChange={(event) =>
                        setTransitionMix((prev) => ({ ...prev, [key]: event.target.value }))
                      }
                      className="h-8 font-mono text-xs tabular-nums"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 5. Structure & Text Cues */}
      <Card className="py-4 gap-3">
        <CardHeader className="px-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle as="h3" className="font-sans text-sm font-semibold">
                Estructura y rótulos programados
              </CardTitle>
              <CardDescription className="text-xs">
                Bloques narrativos e hitos de texto en pantalla con marcas de tiempo.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy || structure.length >= 43}
              onClick={() =>
                setStructure((prev) => [
                  ...prev,
                  { name: "Bloque", startSec: "", endSec: "", guidance: "" },
                ])
              }
            >
              <Plus aria-hidden="true" data-icon="inline-start" />
              Añadir bloque
            </Button>
          </div>
        </CardHeader>
        <CardContent className="px-4 flex flex-col gap-3">
          {structure.length === 0 ? (
            <p className="text-xs text-muted-foreground">Sin bloques de estructura definidos.</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {structure.map((block, index) => (
                <div
                  key={index}
                  className="grid gap-2 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-12 items-start"
                >
                  <div className="sm:col-span-3 flex flex-col gap-1">
                    <Label htmlFor={`${idPrefix}-st-name-${index}`} className="text-[11px] text-muted-foreground">
                      Bloque
                    </Label>
                    <Input
                      id={`${idPrefix}-st-name-${index}`}
                      value={block.name}
                      disabled={busy}
                      onChange={(event) =>
                        setStructure((prev) =>
                          prev.map((item, idx) =>
                            idx === index ? { ...item, name: event.target.value } : item
                          )
                        )
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2 flex flex-col gap-1">
                    <Label htmlFor={`${idPrefix}-st-start-${index}`} className="text-[11px] text-muted-foreground">
                      Inicio (s)
                    </Label>
                    <Input
                      id={`${idPrefix}-st-start-${index}`}
                      type="number"
                      step="0.1"
                      min="0"
                      value={block.startSec}
                      disabled={busy}
                      onChange={(event) =>
                        setStructure((prev) =>
                          prev.map((item, idx) =>
                            idx === index ? { ...item, startSec: event.target.value } : item
                          )
                        )
                      }
                      className="h-8 font-mono text-xs tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2 flex flex-col gap-1">
                    <Label htmlFor={`${idPrefix}-st-end-${index}`} className="text-[11px] text-muted-foreground">
                      Fin (s)
                    </Label>
                    <Input
                      id={`${idPrefix}-st-end-${index}`}
                      type="number"
                      step="0.1"
                      min="0.1"
                      value={block.endSec}
                      disabled={busy}
                      onChange={(event) =>
                        setStructure((prev) =>
                          prev.map((item, idx) =>
                            idx === index ? { ...item, endSec: event.target.value } : item
                          )
                        )
                      }
                      className="h-8 font-mono text-xs tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-4 flex flex-col gap-1">
                    <Label htmlFor={`${idPrefix}-st-guid-${index}`} className="text-[11px] text-muted-foreground">
                      Indicación
                    </Label>
                    <Input
                      id={`${idPrefix}-st-guid-${index}`}
                      value={block.guidance}
                      disabled={busy}
                      onChange={(event) =>
                        setStructure((prev) =>
                          prev.map((item, idx) =>
                            idx === index ? { ...item, guidance: event.target.value } : item
                          )
                        )
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-1 flex sm:justify-end sm:pt-5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8 text-muted-foreground hover:text-destructive"
                      aria-label={`Eliminar bloque ${block.name || index + 1}`}
                      disabled={busy}
                      onClick={() =>
                        setStructure((prev) => prev.filter((_, idx) => idx !== index))
                      }
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-2 pt-2 border-t border-border">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-foreground">Hitos de texto en pantalla</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || textCues.length >= 40}
                onClick={() =>
                  setTextCues((prev) => [...prev, { atSec: "0", role: "title", position: "top" }])
                }
              >
                <Plus aria-hidden="true" data-icon="inline-start" />
                Añadir rótulo
              </Button>
            </div>
            {textCues.length > 0 ? (
              <div className="flex flex-col gap-2">
                {textCues.map((cue, index) => (
                  <div
                    key={index}
                    className="grid gap-2 rounded-lg border border-border bg-muted/20 p-2.5 sm:grid-cols-10 items-end"
                  >
                    <div className="sm:col-span-2 flex flex-col gap-1">
                      <Label htmlFor={`${idPrefix}-cue-at-${index}`} className="text-[11px] text-muted-foreground">
                        Segundo
                      </Label>
                      <Input
                        id={`${idPrefix}-cue-at-${index}`}
                        type="number"
                        step="0.1"
                        min="0"
                        value={cue.atSec}
                        disabled={busy}
                        onChange={(event) =>
                          setTextCues((prev) =>
                            prev.map((item, idx) =>
                              idx === index ? { ...item, atSec: event.target.value } : item
                            )
                          )
                        }
                        className="h-8 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-4 flex flex-col gap-1">
                      <Label htmlFor={`${idPrefix}-cue-role-${index}`} className="text-[11px] text-muted-foreground">
                        Función
                      </Label>
                      <Select
                        value={cue.role}
                        onValueChange={(value) =>
                          setTextCues((prev) =>
                            prev.map((item, idx) =>
                              idx === index
                                ? { ...item, role: value as DraftTextCue["role"] }
                                : item
                            )
                          )
                        }
                        disabled={busy}
                      >
                        <SelectTrigger id={`${idPrefix}-cue-role-${index}`} className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ROLE_KEYS.map((role) => (
                            <SelectItem key={role} value={role}>
                              {TEXT_ROLE_LABELS[role]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="sm:col-span-3 flex flex-col gap-1">
                      <Label htmlFor={`${idPrefix}-cue-pos-${index}`} className="text-[11px] text-muted-foreground">
                        Banda
                      </Label>
                      <Select
                        value={cue.position}
                        onValueChange={(value) =>
                          setTextCues((prev) =>
                            prev.map((item, idx) =>
                              idx === index
                                ? { ...item, position: value as DraftTextCue["position"] }
                                : item
                            )
                          )
                        }
                        disabled={busy}
                      >
                        <SelectTrigger id={`${idPrefix}-cue-pos-${index}`} className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {POSITION_KEYS.map((pos) => (
                            <SelectItem key={pos} value={pos}>
                              {POSITION_LABELS[pos]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="sm:col-span-1 flex sm:justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:text-destructive"
                        aria-label={`Eliminar rótulo ${index + 1}`}
                        disabled={busy}
                        onClick={() =>
                          setTextCues((prev) => prev.filter((_, idx) => idx !== index))
                        }
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* 6. Transitions, Effects, On-screen text & Notes */}
      <Card className="py-4 gap-3">
        <CardHeader className="px-4">
          <CardTitle as="h3" className="font-sans text-sm font-semibold">
            Transiciones, efectos, textos y notas
          </CardTitle>
          <CardDescription className="text-xs">
            Escribe una indicación por línea.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-transitions`} className="text-xs">
              Transiciones
            </Label>
            <Textarea
              id={`${idPrefix}-transitions`}
              rows={3}
              value={transitionsText}
              disabled={busy}
              onChange={(event) => setTransitionsText(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-effects`} className="text-xs">
              Efectos
            </Label>
            <Textarea
              id={`${idPrefix}-effects`}
              rows={3}
              value={effectsText}
              disabled={busy}
              onChange={(event) => setEffectsText(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-ost`} className="text-xs">
              Patrones de texto en pantalla
            </Label>
            <Textarea
              id={`${idPrefix}-ost`}
              rows={3}
              value={onScreenText}
              disabled={busy}
              onChange={(event) => setOnScreenText(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-notes`} className="text-xs">
              Notas y criterios clave
            </Label>
            <Textarea
              id={`${idPrefix}-notes`}
              rows={3}
              value={notesText}
              disabled={busy}
              onChange={(event) => setNotesText(event.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={resetToInitial}>
          <RotateCcw aria-hidden="true" data-icon="inline-start" />
          Restablecer cambios
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Save aria-hidden="true" data-icon="inline-start" />
          )}
          {busy ? "Guardando…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
