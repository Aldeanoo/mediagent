"use client";

import * as React from "react";
import type { SignedUrlResult } from "@/lib/api";
import { isExpired } from "@/lib/signed-media";

type MediaState =
  | { status: "loading" }
  | { status: "ready"; media: SignedUrlResult }
  | { status: "error"; message: string };

export function useSignedMedia(load: (() => Promise<SignedUrlResult>) | null) {
  const [attempt, retry] = React.useReducer((count: number) => count + 1, 0);
  const [result, setResult] = React.useState<{ load: typeof load; attempt: number; state: MediaState }>();
  const state = result?.load === load && result.attempt === attempt
    ? result.state
    : { status: "loading" } as const;

  React.useEffect(() => {
    if (!load) return;
    let active = true;
    const publish = (next: MediaState) => {
      if (active) setResult({ load, attempt, state: next });
    };
    void load().then((media) => {
      if (media.location === "remote" && isExpired(media.expiresAt)) {
        publish({ status: "error", message: "El enlace ha caducado. Solicita uno nuevo." });
      } else {
        publish({ status: "ready", media });
      }
    }).catch(() => publish({ status: "error", message: "No se pudo obtener el enlace firmado." }));
    return () => { active = false; };
  }, [attempt, load]);

  const reportMediaError = () => {
    if (state.status === "ready") {
      setResult({ load, attempt, state: { status: "error", message: "No se pudo abrir el archivo. Solicita un enlace nuevo." } });
    }
  };

  return { state, retry, reportMediaError };
}
