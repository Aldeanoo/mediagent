"use client";

import * as React from "react";
import {
  OnboardingResearchError,
  streamOnboardingResearch,
  type OnboardingProgressEvent,
  type OnboardingResearchRequest,
  type OnboardingResearchResult,
  type ResearchSource,
} from "./research-types";

export type ResearchPhase = "idle" | "researching" | "disambiguation" | "done" | "failed";

export interface ResearchFailure {
  code: string;
  message: string;
}

export interface ResearchState {
  phase: ResearchPhase;
  progress: OnboardingProgressEvent | null;
  sources: ResearchSource[];
  error: ResearchFailure | null;
  result: OnboardingResearchResult | null;
}

const IDLE: ResearchState = { phase: "idle", progress: null, sources: [], error: null, result: null };

/**
 * The only way the web calls `POST /v1/onboarding/research`: streams the progress, and
 * ends in `done`, `disambiguation` (several homonyms) or `failed` with the reason. A
 * failure is never swallowed and never moves the flow on by itself.
 */
export function useOnboardingResearch() {
  const [state, setState] = React.useState<ResearchState>(IDLE);
  const abortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => () => abortRef.current?.abort(), []);

  const run = React.useCallback(async (request: OnboardingResearchRequest) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState({
      phase: "researching",
      progress: {
        step: "extracting_intent",
        label: request.demo ? "Cargando ejemplo ficticio…" : "Investigando tu negocio…",
        progress: 8,
      },
      sources: [],
      error: null,
      result: null,
    });

    try {
      const result = await streamOnboardingResearch(request, {
        signal: controller.signal,
        onProgress: (progress) => setState((prev) => ({ ...prev, progress })),
        onSource: (source) => setState((prev) => ({ ...prev, sources: [...prev.sources, source] })),
      });
      if (controller.signal.aborted) return;
      if (result.status === "needs_disambiguation" && result.candidates.length >= 2) {
        setState((prev) => ({ ...prev, phase: "disambiguation", result }));
        return;
      }
      if (result.status === "not_found") {
        setState((prev) => ({
          ...prev,
          phase: "failed",
          result,
          error: {
            code: "not_found",
            message: "No encontramos información pública de este negocio. Puedes reintentar con su web o escribirlo a mano.",
          },
        }));
        return;
      }
      setState((prev) => ({ ...prev, phase: "done", result, error: null }));
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setState((prev) => (prev.phase === "researching" ? { ...IDLE } : prev));
        return;
      }
      const error: ResearchFailure = err instanceof OnboardingResearchError
        ? { code: err.code, message: err.message }
        : { code: "unknown", message: "No se pudo completar la investigación. Inténtalo de nuevo o escribe los datos a mano." };
      setState((prev) => ({ ...prev, phase: "failed", error }));
    }
  }, []);

  const cancel = React.useCallback(() => {
    abortRef.current?.abort();
    setState({ ...IDLE });
  }, []);

  const reset = React.useCallback(() => {
    abortRef.current?.abort();
    setState({ ...IDLE });
  }, []);

  return { state, run, cancel, reset };
}
