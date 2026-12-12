/* eslint-disable @next/next/no-img-element -- The landing serves pre-encoded WebP assets. */
import { Play, ScanLine } from "lucide-react";
import { getDictionary, type Locale } from "@/lib/i18n";

export function ReelPlayer({ locale = "es" }: { locale?: Locale }) {
  const dict = getDictionary(locale);
  return (
    <div className="lp-reel">
      <video
        playsInline
        preload="none"
        data-src="/demo/landing/fuoco-lento-reel-audio.mp4"
        aria-label={dict.landing.reelVideoAriaLabel}
        tabIndex={-1}
      />
      <picture className="lp-reel-poster">
        <source media="(max-width: 640px)" srcSet="/landing/reel-poster-small.webp" />
        <img src="/landing/reel-poster.webp" alt="" width={416} height={740} decoding="async" />
      </picture>
      <a
        className="lp-reel-play"
        href="/demo/landing/fuoco-lento-reel-audio.mp4"
        aria-label={dict.landing.reelPlayAriaLabel}
      >
        <Play size={22} fill="currentColor" aria-hidden="true" />
      </a>
    </div>
  );
}

export function OvenReveal({ locale = "es" }: { locale?: Locale }) {
  const dict = getDictionary(locale);
  return (
    <div className="lp-oven-viewport" data-revealed="false">
      <img src="/landing/oven.webp" width={720} height={480} alt="" loading="lazy" decoding="async" />
      <video data-src="/landing/oven.mp4" preload="none" muted playsInline aria-hidden="true" />
      <picture>
        <source media="(max-width: 640px)" srcSet="/landing/oven-glyphs-small.webp" />
        <img
          className="lp-oven-glyphs"
          src="/landing/oven-glyphs.webp"
          width={960}
          height={640}
          alt=""
          loading="lazy"
          decoding="async"
        />
      </picture>
      <button className="lp-oven-button" type="button" aria-pressed="false">
        <ScanLine size={17} aria-hidden="true" />
        {dict.landing.ovenButtonLabel}
      </button>
    </div>
  );
}
