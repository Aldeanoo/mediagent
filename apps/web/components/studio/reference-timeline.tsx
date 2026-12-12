"use client";

import * as React from "react";
import type { ReferenceMetrics } from "@mos/schemas";
import { ToneBadge } from "@/components/studio/ui-primitives";
import {
  formatDecimal,
  formatTimecode,
  MOTION_LABELS,
  POSITION_LABELS,
  TRANSITION_LABELS,
} from "@/lib/style-reference-helpers";
import { cn } from "@/lib/utils";

const MOTION_TONE_BAR: Record<string, string> = {
  static: "bg-muted-foreground/35",
  handheld: "bg-primary/65",
  pan_tilt: "bg-chart-3/75",
  zoom_ish: "bg-chart-5/75",
  fast_action: "bg-primary",
};

export interface ReferenceTimelineProps {
  metrics: ReferenceMetrics;
  currentTimeSec: number;
  onSeek: (sec: number) => void;
}

export function ReferenceTimeline({
  metrics,
  currentTimeSec,
  onSeek,
}: ReferenceTimelineProps) {
  const totalSec = React.useMemo(() => {
    const lastShotEnd = metrics.shots.at(-1)?.endSec ?? 0;
    return Math.max(metrics.probe.durationSec ?? 0, lastShotEnd, 0.1);
  }, [metrics]);

  const hookEndSec = Math.min(3, totalSec);
  const hookPct = (hookEndSec / totalSec) * 100;
  const playheadPct = Math.max(0, Math.min(100, (currentTimeSec / totalSec) * 100));
  const beats = metrics.audio?.beatTimesSec ?? [];
  const textRegions = metrics.textRegions ?? [];

  const activeShotIndex = metrics.shots.findIndex(
    (shot, idx) =>
      currentTimeSec >= shot.startSec &&
      (currentTimeSec < shot.endSec || idx === metrics.shots.length - 1)
  );
  const activeShot = activeShotIndex >= 0 ? metrics.shots[activeShotIndex] : metrics.shots[0];

  if (metrics.shots.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        No se detectaron segmentos de planos en esta referencia.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="reference-timeline">
      {/* Header strip with timecode & legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-mono font-semibold text-foreground tabular-nums">
            {formatTimecode(currentTimeSec)}
          </span>
          <span className="text-muted-foreground">/</span>
          <span className="font-mono text-muted-foreground tabular-nums">
            {formatTimecode(totalSec)}
          </span>
          {activeShot ? (
            <ToneBadge tone="neutral" className="text-[11px] font-mono tabular-nums">
              Plano {Math.max(1, activeShotIndex + 1)}/{metrics.shots.length} ·{" "}
              {formatDecimal(activeShot.durationSec)} s
            </ToneBadge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2 w-3 rounded-xs bg-primary-soft border border-primary/50" />
            Ventana de gancho (0–3 s)
          </span>
          {beats.length > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-block h-2.5 w-0.5 bg-warning" />
              Pulsos ({beats.length})
            </span>
          ) : null}
        </div>
      </div>

      {/* Main interactive shot track */}
      <div className="relative flex flex-col gap-1.5 rounded-lg border border-border bg-muted/25 p-3">
        {/* Hook window indicator bar */}
        <div className="relative h-4 w-full" aria-hidden="true">
          <div
            className="absolute inset-y-0 left-0 flex items-center rounded-xs border border-primary/35 bg-primary-soft px-1.5 text-[10px] font-medium text-primary truncate"
            style={{ width: `${Math.min(100, hookPct)}%` }}
          >
            Gancho 0–{formatDecimal(hookEndSec, 0)} s
          </div>
          {/* Playhead tick */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-foreground"
            style={{ left: `${playheadPct}%` }}
          />
        </div>

        {/* Shot segments */}
        <div
          role="group"
          aria-label="Línea de tiempo de planos de la referencia"
          className="relative flex h-11 w-full overflow-hidden rounded-md border border-border bg-background"
        >
          {metrics.shots.map((shot, index) => {
            const widthPct = Math.max(2, (shot.durationSec / totalSec) * 100);
            const isCurrent = index === activeShotIndex;
            const isNonCut = index > 0 && shot.transition !== "cut";
            return (
              <button
                key={`${shot.startSec}-${index}`}
                type="button"
                onClick={() => onSeek(shot.startSec)}
                title={`Plano ${index + 1}: ${formatTimecode(shot.startSec)}–${formatTimecode(shot.endSec)} (${formatDecimal(shot.durationSec)} s · ${TRANSITION_LABELS[shot.transition] ?? shot.transition}${shot.motion ? ` · ${MOTION_LABELS[shot.motion] ?? shot.motion}` : ""})`}
                aria-label={`Ir al plano ${index + 1}, ${formatTimecode(shot.startSec)}, duración ${formatDecimal(shot.durationSec)} segundos`}
                aria-pressed={isCurrent}
                style={{ width: `${widthPct}%` }}
                className={cn(
                  "group relative flex h-full flex-col items-start justify-between border-r border-border/80 px-1.5 py-1 text-left transition-colors focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring cursor-pointer last:border-r-0",
                  isCurrent
                    ? "bg-primary-soft text-foreground"
                    : index % 2 === 0
                      ? "bg-card hover:bg-accent/70 text-foreground"
                      : "bg-secondary/50 hover:bg-accent/70 text-foreground"
                )}
              >
                <span className="font-mono text-[10px] font-medium tabular-nums truncate max-w-full">
                  {index + 1}
                </span>
                <span className="font-mono text-[10px] text-muted-foreground tabular-nums truncate max-w-full">
                  {formatDecimal(shot.durationSec)}s
                </span>
                {isNonCut ? (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-0 bottom-0 w-1 bg-warning"
                    title={TRANSITION_LABELS[shot.transition] ?? shot.transition}
                  />
                ) : null}
                {shot.motion ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute inset-x-0 bottom-0 h-1",
                      MOTION_TONE_BAR[shot.motion] ?? "bg-muted-foreground/30"
                    )}
                  />
                ) : null}
              </button>
            );
          })}

          {/* Beat ticks overlay */}
          {beats.length > 0 ? (
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
              {beats.map((beat, idx) => {
                const leftPct = (beat / totalSec) * 100;
                if (leftPct < 0 || leftPct > 100) return null;
                return (
                  <span
                    key={`${beat}-${idx}`}
                    data-beat-tick="true"
                    style={{ left: `${leftPct}%` }}
                    className="absolute top-0 h-2.5 w-px bg-warning/85"
                  />
                );
              })}
            </div>
          ) : null}

          {/* Playhead line */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 z-10 w-0.5 bg-foreground shadow-xs"
            style={{ left: `${playheadPct}%` }}
          />
        </div>

        {/* On-screen text bands */}
        {textRegions.length > 0 ? (
          <div className="flex flex-col gap-1 pt-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Bandas de texto en pantalla
            </span>
            <div className="flex flex-col gap-1">
              {(["top", "middle", "bottom"] as const).map((band) => {
                const bandLabel = POSITION_LABELS[band] ?? band;
                const markers = textRegions.filter((region) => region.band === band);
                return (
                  <div key={band} className="flex items-center gap-2">
                    <span className="w-14 shrink-0 text-[10px] text-muted-foreground">
                      {bandLabel}
                    </span>
                    <div className="relative h-3 flex-1 rounded-xs bg-background border border-border/70">
                      {markers.map((region, idx) => {
                        const leftPct = Math.max(0, Math.min(96, (region.atSec / totalSec) * 100));
                        return (
                          <button
                            key={`${band}-${region.atSec}-${idx}`}
                            type="button"
                            onClick={() => onSeek(region.atSec)}
                            title={`Texto en banda ${bandLabel.toLowerCase()} a ${formatTimecode(region.atSec)} (${Math.round(region.confidence * 100)} %)`}
                            aria-label={`Texto en banda ${bandLabel.toLowerCase()} en ${formatTimecode(region.atSec)}`}
                            style={{ left: `${leftPct}%` }}
                            className="absolute top-0.5 h-2 w-2.5 rounded-xs bg-primary/80 hover:bg-primary cursor-pointer"
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Motion & transitions summary per shot */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
          {activeShot ? (
            <>
              <span className="text-muted-foreground">Plano seleccionado:</span>
              <ToneBadge tone="neutral" className="text-[10px]">
                Transición: {TRANSITION_LABELS[activeShot.transition] ?? activeShot.transition}
              </ToneBadge>
              {activeShot.motion ? (
                <ToneBadge tone="neutral" className="text-[10px]">
                  Movimiento: {MOTION_LABELS[activeShot.motion] ?? activeShot.motion}
                </ToneBadge>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
