"use client";

import * as React from "react";
import { ExternalLink } from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type {
  FieldConfidence,
  FieldSuggestion,
  OnboardingProgressEvent,
  ResearchCandidate,
  ResearchSource,
} from "./research-types";

function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

const CONFIDENCE_META: Record<FieldConfidence, { label: string; variant: "success" | "warning" | "neutral" }> = {
  high: { label: "Confianza alta", variant: "success" },
  medium: { label: "Confianza media", variant: "warning" },
  low: { label: "Confianza baja", variant: "neutral" },
};

/** Where a suggestion came from: a link to the source (only http/https) and how sure the AI is. */
export function ProvenanceTag({ suggestion }: { suggestion: FieldSuggestion<unknown> }) {
  const conf = suggestion.confidence ? CONFIDENCE_META[suggestion.confidence] : null;
  const label = suggestion.sourceLabel || "Fuente pública";
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {isSafeHttpUrl(suggestion.sourceUrl) ? (
        <a
          href={suggestion.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex max-w-56 items-center gap-1 rounded-full border border-border bg-secondary/70 px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:border-border-strong hover:bg-accent"
        >
          <span className="truncate">{label}</span>
          <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
        </a>
      ) : (
        <span className="inline-flex items-center rounded-full border border-border bg-secondary/70 px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {label}
        </span>
      )}
      {conf ? <Badge variant={conf.variant}>{conf.label}</Badge> : null}
    </div>
  );
}

export function ResearchProgress({
  progress,
  sources,
  onCancel,
}: {
  progress: OnboardingProgressEvent | null;
  sources: readonly ResearchSource[];
  onCancel: () => void;
}) {
  const percent = Math.round(progress?.progress ?? 10);
  return (
    <div className="flex flex-col gap-4">
      <div role="status" aria-live="polite" className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="font-medium text-foreground">{progress?.label ?? "Analizando información…"}</span>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">{percent}%</span>
        </div>
        <Progress value={percent} aria-label={`Progreso de la investigación: ${percent}%`} />
        {progress?.detail ? <p className="text-xs text-muted-foreground">{progress.detail}</p> : null}
        <p className="text-xs text-muted-foreground">
          Consultamos solo fuentes públicas. Nada se guarda hasta que termines.
        </p>
      </div>
      {sources.length > 0 ? (
        <ul className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/40 p-3 text-xs">
          {sources.map((source, index) => (
            <li key={`${source.url}-${index}`} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-muted-foreground">{source.title || source.url}</span>
              <Badge variant={source.status === "ok" ? "success" : source.status === "blocked_robots" ? "warning" : "neutral"}>
                {source.status === "ok"
                  ? `${source.extractedFields.length} campos`
                  : source.status === "blocked_robots"
                    ? "robots.txt"
                    : source.status === "timeout"
                      ? "Tiempo agotado"
                      : "No accesible"}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
      <div>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

/** Homonyms: the owner picks which business is theirs before any data is read. */
export function CandidatePicker({
  candidates,
  onPick,
  onNone,
  onBack,
}: {
  candidates: readonly ResearchCandidate[];
  onPick: (candidate: ResearchCandidate) => void;
  onNone: () => void;
  onBack: () => void;
}) {
  const [selectedId, setSelectedId] = React.useState(candidates[0]?.id ?? "");
  const chosen = candidates.find((candidate) => candidate.id === selectedId) ?? candidates[0];
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="text-base font-semibold text-foreground">Encontramos varios negocios parecidos</h3>
        <p className="text-sm text-muted-foreground">Elige cuál es el tuyo, o sigue sin usar ninguno.</p>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">Selecciona tu negocio entre los candidatos encontrados</legend>
        {candidates.map((candidate) => {
          const selected = candidate.id === selectedId;
          return (
            <label
              key={candidate.id}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
                selected ? "border-primary bg-primary-soft/45" : "border-border bg-card hover:border-border-strong hover:bg-muted/40",
              )}
            >
              <input
                type="radio"
                name="research-candidate"
                value={candidate.id}
                checked={selected}
                onChange={() => setSelectedId(candidate.id)}
                className="mt-1 size-4 accent-[var(--primary)]"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">{candidate.name}</span>
                  {candidate.sector ? <Badge variant="secondary">{candidate.sector}</Badge> : null}
                  {candidate.city ? <Badge variant="outline">{candidate.city}</Badge> : null}
                </div>
                {candidate.address ? <p className="text-xs text-muted-foreground">{candidate.address}</p> : null}
                {candidate.snippet ? <p className="text-xs leading-relaxed text-muted-foreground">{candidate.snippet}</p> : null}
              </div>
            </label>
          );
        })}
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onBack}>
            Cambiar búsqueda
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onNone}>
            Ninguno es el mío
          </Button>
        </div>
        <Button type="button" disabled={!chosen} onClick={() => chosen && onPick(chosen)}>
          Investigar este negocio
        </Button>
      </div>
    </div>
  );
}
