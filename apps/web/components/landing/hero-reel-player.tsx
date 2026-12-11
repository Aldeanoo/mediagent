"use client";

import * as React from "react";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { Badge } from "@/components/ui/badge";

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

export function HeroReelPlayer() {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const [withAudio, setWithAudio] = React.useState(false);
  const [playing, setPlaying] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [duration, setDuration] = React.useState(DURATION_FALLBACK);
  const [reducedMotion, setReducedMotion] = React.useState(false);

  React.useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const prefersReduced = mq.matches;
    setReducedMotion(prefersReduced);

    const video = videoRef.current;
    if (!video || prefersReduced) return;

    video.muted = true;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false));
    }
  }, []);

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
    <div className="mx-auto w-full max-w-[336px] lg:ml-auto lg:mr-0">
      <div className="rounded-[var(--radius-frame)] border border-border-strong/70 bg-code p-2 shadow-frame">
        <div className="relative aspect-[9/16] w-full overflow-hidden rounded-[15px] bg-code">
          <video
            ref={videoRef}
            src={MUTED_SRC}
            poster={POSTER_SRC}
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
            className="h-full w-full object-cover"
          />

          {/* Top subtle status bar inside frame */}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/65 via-black/25 to-transparent px-3.5 pb-6 pt-3">
            <span className="font-mono text-[11px] font-medium text-white/95 tabular-nums">
              rev 2 · final_ready
            </span>
            <span className="rounded-full bg-black/55 px-2 py-0.5 font-mono text-[10px] text-white/90 backdrop-blur-xs">
              9:16 · IT
            </span>
          </div>

          {/* Center play prompt when paused or reduced motion */}
          {!playing ? (
            <button
              type="button"
              onClick={togglePlay}
              aria-label="Reproducir reel de ejemplo"
              className="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors hover:bg-black/35 cursor-pointer"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/30 bg-code/85 text-white backdrop-blur-xs">
                <Play className="h-5 w-5 translate-x-0.5 fill-current" />
              </span>
            </button>
          ) : null}

          {/* Bottom interactive playback bar */}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-3 pb-3 pt-8">
            <div className="mb-2.5 h-[2px] w-full overflow-hidden rounded-full bg-white/25">
              <div
                className="h-full bg-white transition-[width] duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={playing ? "Pausar reel" : "Reproducir reel"}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-white/20 bg-black/55 text-white transition-colors hover:bg-black/75 cursor-pointer"
                >
                  {playing ? (
                    <Pause className="h-3.5 w-3.5" />
                  ) : (
                    <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={toggleAudio}
                  aria-pressed={withAudio}
                  aria-label={withAudio ? "Silenciar reel" : "Activar sonido italiano"}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-white/20 bg-black/55 px-2.5 text-xs font-medium text-white transition-colors hover:bg-black/75 cursor-pointer"
                >
                  {withAudio ? (
                    <>
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>Sonido</span>
                    </>
                  ) : (
                    <>
                      <VolumeX className="h-3.5 w-3.5" />
                      <span>Activar audio</span>
                    </>
                  )}
                </button>
              </div>

              <span className="font-mono text-[11px] text-white/90 tabular-nums">
                {formatClock(currentTime)} / {formatClock(duration)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Editorial caption strip */}
      <div className="mt-3 flex items-center justify-between gap-3 px-1">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">
            Pizzeria Fuoco Lento{" "}
            <span className="font-normal text-ink-muted">· Dal banco al forno</span>
          </p>
          <p className="font-mono text-[11px] text-ink-subtle tabular-nums">
            {reducedMotion
              ? "Reproducción en pausa (movimiento reducido)"
              : "Reel real aprobado · Subtítulos karaoke IT"}
          </p>
        </div>
        <Badge variant="warn" className="shrink-0">
          Ejemplo
        </Badge>
      </div>
    </div>
  );
}
