"use client";

import * as React from "react";
import { Check, Film, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface StoryboardBeat {
  id: string;
  timecode: string;
  label: string;
  note: string;
  ruleTag: string;
  src: string;
  alt: string;
}

const STORYBOARD_BEATS: StoryboardBeat[] = [
  {
    id: "hook",
    timecode: "00:00–00:02.6",
    label: "Gancho en horno de leña",
    note: "La pala mete la pizza cruda al horno encendido. Añadido en v2 por regla aprendida.",
    ruleTag: "rul_01M9HVV1… (corrección)",
    src: "/demo/landing/v2-hook.webp",
    alt: "Pala metiendo la pizza cruda en el horno de leña encendido",
  },
  {
    id: "hands",
    timecode: "00:02.6–00:06.5",
    label: "Estirado en banco de granito",
    note: "Manos sobre la masa con karaoke en italiano abajo, sin tapar la acción.",
    ruleTag: "Subtítulos IT tercio inferior",
    src: "/demo/landing/hands-bench.webp",
    alt: "Manos estirando masa de pizza sobre banco de granito con subtítulos en italiano",
  },
  {
    id: "narration",
    timecode: "00:06.5–00:16.8",
    label: "Explicación en cocina real",
    note: "El pizzaiolo narra el proceso con sonido ambiente; nunca se corta una frase a medias.",
    ruleTag: "Continuidad de diálogo",
    src: "/demo/landing/dough-karaoke.webp",
    alt: "Pizzaiolo de perfil estirando masa mientras explica los ingredientes en italiano",
  },
  {
    id: "baked",
    timecode: "00:27.8–00:30.1",
    label: "Resultado recién horneado",
    note: "Plano de producto sobre la caja tras salir del horno, tono natural BT.709.",
    ruleTag: "Color HLG → SDR natural",
    src: "/demo/landing/baked-pizza.webp",
    alt: "Pizza napolitana recién salida del horno sobre el banco",
  },
  {
    id: "closing",
    timecode: "00:30.1–00:34.1",
    label: "Cierre de marca Fuoco Lento",
    note: "Último fotograma congelado durante 4 segundos con cartela limpia sin solapar subtítulos.",
    ruleTag: "Cierre 4 s · negocio de ejemplo",
    src: "/demo/landing/closing-card.webp",
    alt: "Pizza recién horneada con la cartela final de Pizzeria Fuoco Lento",
  },
];

const QA_CHECKS = [
  "Tono natural BT.709 verificado (origen iPhone HLG)",
  "Subtítulos karaoke en italiano terminan antes del cierre",
  "Cierre de marca de 4 s sin solapes ni cortes de frase",
  "Originales intactos en carpeta de origen (solo lectura)",
];

export function StudioShowcase() {
  const [activeId, setActiveId] = React.useState<string>(STORYBOARD_BEATS[0]!.id);
  const activeBeat =
    STORYBOARD_BEATS.find((beat) => beat.id === activeId) ?? STORYBOARD_BEATS[0]!;

  return (
    <div className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-panel shadow-panel">
      {/* Studio chrome header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-canvas/85 px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-border bg-panel text-accent">
            <Film className="h-3.5 w-3.5" />
          </span>
          <span className="text-sm font-semibold text-ink">Content Studio</span>
          <span className="text-ink-subtle" aria-hidden="true">
            /
          </span>
          <span className="text-sm text-ink-muted truncate">Pizzeria Fuoco Lento</span>
          <Badge variant="warn">Ejemplo</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-mono text-xs text-ink-subtle">
            cnt_01M9HVSFDJ…
          </span>
          <Badge variant="ok">Final listo · v2</Badge>
        </div>
      </div>

      {/* Main Studio workspace */}
      <div className="grid lg:grid-cols-12">
        {/* Left: faithful 9:16 keyframe preview */}
        <div className="flex flex-col items-center justify-between gap-4 border-b border-border bg-muted/35 p-5 sm:p-6 lg:col-span-4 lg:border-b-0 lg:border-r">
          <div className="w-full max-w-[232px]">
            <div className="overflow-hidden rounded-[var(--radius-lg)] border border-border-strong/70 bg-code p-1.5 shadow-panel">
              <div className="relative aspect-[9/16] w-full overflow-hidden rounded-[10px] bg-code">
                <img
                  src={activeBeat.src}
                  alt={activeBeat.alt}
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/65 to-transparent px-2.5 pb-4 pt-2">
                  <span className="font-mono text-[10px] text-white/95 tabular-nums">
                    {activeBeat.timecode}
                  </span>
                  <span className="font-mono text-[10px] text-white/80">
                    v2
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="w-full rounded-[var(--radius-md)] border border-border bg-panel p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-ink">{activeBeat.label}</p>
              <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                {activeBeat.timecode}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-ink-muted">{activeBeat.note}</p>
            <p className="pt-0.5 font-mono text-[11px] text-ok">{activeBeat.ruleTag}</p>
          </div>
        </div>

        {/* Right: interactive storyboard timeline + QA panel */}
        <div className="flex flex-col justify-between p-5 sm:p-6 lg:col-span-8">
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="font-display text-xl font-semibold text-ink">
                  Dal banco al forno
                </h3>
                <p className="mt-0.5 text-sm text-ink-muted">
                  Selecciona un plano del guion visual para inspeccionar el corte real en v2.
                </p>
              </div>
              <span className="font-mono text-xs text-ink-subtle tabular-nums">
                1080×1920 · 30 fps · 34,1 s
              </span>
            </div>

            {/* Interactive storyboard rows */}
            <div
              role="tablist"
              aria-label="Planos del guion visual"
              className="divide-y divide-border overflow-hidden rounded-[var(--radius-md)] border border-border bg-canvas/55"
            >
              {STORYBOARD_BEATS.map((beat) => {
                const selected = beat.id === activeBeat.id;
                return (
                  <button
                    key={beat.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveId(beat.id)}
                    className={cn(
                      "flex w-full items-center gap-3.5 px-3.5 py-2.5 text-left transition-colors cursor-pointer",
                      selected
                        ? "bg-panel text-ink"
                        : "bg-transparent text-ink-muted hover:bg-panel/65 hover:text-ink"
                    )}
                  >
                    <img
                      src={beat.src}
                      alt=""
                      aria-hidden="true"
                      className={cn(
                        "h-12 w-8 shrink-0 rounded-[4px] border object-cover",
                        selected ? "border-accent" : "border-border"
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-ink truncate">
                          {beat.label}
                        </span>
                        <span className="font-mono text-[11px] text-ink-subtle tabular-nums shrink-0">
                          {beat.timecode}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-ink-muted">{beat.note}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* QA checklist footer */}
          <div className="mt-6 border-t border-border pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                <ShieldCheck className="h-4 w-4 text-ok" />
                <span>Control de calidad verificado en v2</span>
              </div>
              <span className="font-mono text-[11px] text-ink-subtle">
                6 reglas activas aplicadas
              </span>
            </div>

            <ul className="grid gap-2 sm:grid-cols-2">
              {QA_CHECKS.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-xs leading-relaxed text-ink-muted"
                >
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ok" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
