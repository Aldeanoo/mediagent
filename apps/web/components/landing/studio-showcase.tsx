"use client";

import * as React from "react";
import { Check, Film, ShieldCheck } from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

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
    note: "Último fotograma congelado durante 4 s con cartela limpia sin solapar subtítulos.",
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
  const tabRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const activeBeat =
    STORYBOARD_BEATS.find((beat) => beat.id === activeId) ?? STORYBOARD_BEATS[0]!;

  const handleKeyDown = (event: React.KeyboardEvent, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      nextIndex = (index + 1) % STORYBOARD_BEATS.length;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      nextIndex = (index - 1 + STORYBOARD_BEATS.length) % STORYBOARD_BEATS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = STORYBOARD_BEATS.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      const target = STORYBOARD_BEATS[nextIndex]!;
      setActiveId(target.id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <Card className="gap-0 overflow-hidden py-0">
      {/* Studio chrome header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background/85 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <span className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-card text-primary">
            <Film aria-hidden="true" className="size-3.5" />
          </span>
          <span translate="no" className="text-sm font-semibold text-foreground">
            Content Studio
          </span>
          <span className="text-muted-foreground" aria-hidden="true">
            /
          </span>
          <span translate="no" className="truncate text-sm text-muted-foreground">
            Pizzeria Fuoco Lento
          </span>
          <Badge variant="warning">Ejemplo</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span translate="no" className="font-mono text-xs text-muted-foreground tabular-nums">
            cnt_01M9HVSFDJ…
          </span>
          <Badge variant="success">Final listo · v2</Badge>
        </div>
      </div>

      {/* Main Studio workspace */}
      <div className="grid min-w-0 lg:grid-cols-12">
        {/* Left: faithful 9:16 keyframe preview */}
        <div
          role="tabpanel"
          id="studio-showcase-panel"
          aria-labelledby={`studio-showcase-tab-${activeBeat.id}`}
          className="flex min-w-0 flex-col items-center justify-between gap-5 border-b border-border bg-muted/40 p-5 sm:p-6 lg:col-span-4 lg:border-b-0 lg:border-r"
        >
          <div className="w-full max-w-[232px]">
            <div className="overflow-hidden rounded-xl border border-border-strong/70 bg-code p-1.5">
              <div className="relative aspect-[9/16] w-full overflow-hidden rounded-[8px] bg-code">
                <img
                  src={activeBeat.src}
                  alt={activeBeat.alt}
                  width={540}
                  height={960}
                  loading="lazy"
                  className="size-full object-cover"
                />
                <div className="absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/65 to-transparent px-2.5 pb-4 pt-2">
                  <span className="font-mono text-xs text-primary-foreground tabular-nums">
                    {activeBeat.timecode}
                  </span>
                  <span className="font-mono text-xs text-primary-foreground/85">
                    v2
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex w-full flex-col gap-2 border-t border-border pt-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-foreground">{activeBeat.label}</p>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {activeBeat.timecode}
              </span>
            </div>
            <p className="text-[13px] leading-relaxed text-muted-foreground">{activeBeat.note}</p>
            <p translate="no" className="font-mono text-xs font-medium text-success">
              {activeBeat.ruleTag}
            </p>
          </div>
        </div>

        {/* Right: interactive storyboard timeline + QA panel */}
        <div className="flex min-w-0 flex-col justify-between gap-6 p-5 sm:p-6 lg:col-span-8">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="type-heading text-foreground">
                  <span translate="no">Dal banco al forno</span>
                </h3>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  1080×1920 · 30 fps · 34,1&nbsp;s
                </span>
              </div>
              <p className="text-sm text-muted-foreground">
                Selecciona un plano del guion visual para inspeccionar el corte real en v2.
              </p>
            </div>

            {/* Interactive storyboard rows */}
            <div
              role="tablist"
              aria-label="Planos del guion visual"
              className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-background/60"
            >
              {STORYBOARD_BEATS.map((beat, index) => {
                const selected = beat.id === activeBeat.id;
                return (
                  <button
                    key={beat.id}
                    ref={(el) => {
                      tabRefs.current[index] = el;
                    }}
                    id={`studio-showcase-tab-${beat.id}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-controls="studio-showcase-panel"
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setActiveId(beat.id)}
                    onKeyDown={(e) => handleKeyDown(e, index)}
                    className={cn(
                      "flex w-full min-w-0 cursor-pointer items-center gap-3.5 px-3.5 py-2.5 text-left transition-[background-color,color] duration-150 ease-[var(--ease-out)] outline-none focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      selected
                        ? "bg-card text-foreground"
                        : "bg-transparent text-muted-foreground hover:bg-card/70 hover:text-foreground"
                    )}
                  >
                    <img
                      src={beat.src}
                      alt=""
                      width={32}
                      height={48}
                      loading="lazy"
                      aria-hidden="true"
                      className={cn(
                        "h-12 w-8 shrink-0 rounded-[4px] border object-cover",
                        selected ? "border-primary" : "border-border"
                      )}
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {beat.label}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 font-mono text-xs tabular-nums",
                            selected ? "font-medium text-primary" : "text-muted-foreground"
                          )}
                        >
                          {beat.timecode}
                        </span>
                      </div>
                      <p className="truncate text-[13px] text-muted-foreground">{beat.note}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* QA checklist footer */}
          <div className="flex flex-col gap-3">
            <Separator />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                <ShieldCheck aria-hidden="true" className="size-4 text-success" />
                <span>Control de calidad verificado en v2</span>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                6 reglas activas aplicadas
              </span>
            </div>

            <ul className="grid gap-2 sm:grid-cols-2">
              {QA_CHECKS.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-[13px] leading-relaxed text-muted-foreground"
                >
                  <Check aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-success" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </Card>
  );
}
