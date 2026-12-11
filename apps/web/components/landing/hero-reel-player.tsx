"use client";

import * as React from "react";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CONTENT_STATUS_LABELS } from "@/lib/utils";

const MUTED_SRC = "/demo/landing/fuoco-lento-reel-muted.mp4";
const AUDIO_SRC = "/demo/landing/fuoco-lento-reel-audio.mp4";
const POSTER_SRC = "/demo/landing/poster.webp";
const DURATION_FALLBACK = 34.1;

function formatClock(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function subscribeReducedMotion(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getReducedMotionSnapshot() {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function HeroReelPlayer() {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const [withAudio, setWithAudio] = React.useState(false);
  const [playing, setPlaying] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [duration, setDuration] = React.useState(DURATION_FALLBACK);
  const reducedMotion = React.useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false
  );

  React.useEffect(() => {
    const video = videoRef.current;
    if (!video || reducedMotion) return;

    video.muted = true;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false));
    }
  }, [reducedMotion]);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;

    if (video.paused) {
      void video.play().then(() => setPlaying(true)).catch(() => {});
    } else {
      video.pause();
      setPlaying(false);
    }
  };

  const toggleAudio = () => {
    const video = videoRef.current;
    if (!video) return;

    const resumeAt = video.currentTime;
    const nextAudio = !withAudio;
    setWithAudio(nextAudio);

    const targetSrc = nextAudio ? AUDIO_SRC : MUTED_SRC;
    const onLoaded = () => {
      try {
        video.currentTime = Math.min(resumeAt, video.duration || resumeAt);
      } catch {
        // Ignore seek failures if metadata is still settling.
      }
      video.muted = !nextAudio;
      void video.play().then(() => setPlaying(true)).catch(() => {});
      video.removeEventListener("loadedmetadata", onLoaded);
    };

    video.addEventListener("loadedmetadata", onLoaded);
    video.src = targetSrc;
    video.load();
  };

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="mx-auto flex w-full max-w-[336px] flex-col gap-3 lg:ml-auto lg:mr-0">
      <div className="rounded-[var(--radius-frame)] border border-border-strong/80 bg-code p-2 shadow-frame">
        <div className="relative aspect-[9/16] w-full overflow-hidden rounded-[15px] bg-code">
          <video
            ref={videoRef}
            src={MUTED_SRC}
            poster={POSTER_SRC}
            width={720}
            height={1280}
            loop
            muted={!withAudio}
            playsInline
            preload="metadata"
            aria-label="Reel real aprobado de ejemplo: Dal banco al forno, Pizzeria Fuoco Lento"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onLoadedMetadata={(e) => {
              const nextDuration = e.currentTarget.duration;
              if (Number.isFinite(nextDuration) && nextDuration > 0) {
                setDuration(nextDuration);
              }
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            className="size-full object-cover"
          />

          {/* Top subtle technical bar inside frame */}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/65 via-black/25 to-transparent px-3.5 pb-6 pt-3">
            <span className="font-mono text-xs font-medium text-primary-foreground tabular-nums">
              {`Versión 2 · ${CONTENT_STATUS_LABELS.final_ready}`}
            </span>
            <span className="rounded-full bg-black/55 px-2 py-0.5 font-mono text-xs text-primary-foreground/90 tabular-nums">
              9:16 · IT
            </span>
          </div>

          {/* Center play prompt when paused or reduced motion */}
          {!playing ? (
            <button
              type="button"
              onClick={togglePlay}
              aria-label="Reproducir reel de ejemplo"
              className="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/25 transition-colors duration-150 ease-[var(--ease-out)] hover:bg-black/35"
            >
              <span className="flex size-14 items-center justify-center rounded-full border border-white/30 bg-code/85 text-primary-foreground transition-transform duration-150 ease-[var(--ease-out)] active:scale-95">
                <Play aria-hidden="true" className="size-5 translate-x-0.5 fill-current" />
              </span>
            </button>
          ) : null}

          {/* Bottom interactive playback bar */}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-3 pb-3 pt-8">
            <div
              role="progressbar"
              aria-label="Progreso de reproducción"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(currentTime)}
              className="mb-2.5 h-[2px] w-full overflow-hidden rounded-full bg-white/25"
            >
              <div
                className="h-full bg-primary-foreground transition-[width] duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      onClick={togglePlay}
                      aria-label={playing ? "Pausar reel" : "Reproducir reel"}
                      className="border border-white/20 bg-black/55 text-primary-foreground hover:bg-black/75 hover:text-primary-foreground"
                    >
                      {playing ? (
                        <Pause aria-hidden="true" />
                      ) : (
                        <Play aria-hidden="true" className="translate-x-[0.5px]" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {playing ? "Pausar vídeo" : "Reproducir vídeo"}
                  </TooltipContent>
                </Tooltip>

                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={toggleAudio}
                  aria-pressed={withAudio}
                  className="border border-white/20 bg-black/55 px-2.5 text-xs text-primary-foreground hover:bg-black/75 hover:text-primary-foreground"
                >
                  {withAudio ? (
                    <>
                      <Volume2 data-icon="inline-start" aria-hidden="true" />
                      <span>Sonido</span>
                      <span className="sr-only"> activo, silenciar reel</span>
                    </>
                  ) : (
                    <>
                      <VolumeX data-icon="inline-start" aria-hidden="true" />
                      <span>Activar audio</span>
                      <span className="sr-only"> en italiano</span>
                    </>
                  )}
                </Button>
              </div>

              <span className="font-mono text-xs text-primary-foreground/90 tabular-nums">
                {formatClock(currentTime)} / {formatClock(duration)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Concise metadata strip */}
      <div className="flex flex-col gap-1 px-1">
        <div className="flex items-center justify-between gap-2">
          <p translate="no" className="truncate text-sm font-semibold text-foreground">
            Pizzeria Fuoco Lento
          </p>
          <Badge variant="warning" className="shrink-0">
            Ejemplo
          </Badge>
        </div>
        <p className="truncate font-mono text-xs text-muted-foreground tabular-nums">
          {reducedMotion
            ? "Dal banco al forno · En pausa"
            : "Dal banco al forno · Subtítulos karaoke IT"}
        </p>
      </div>
    </div>
  );
}
